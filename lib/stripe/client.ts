import "server-only";
import Stripe from "stripe";
import type { StripeApi } from "./connect";
import { suffixOf } from "./statement";

// CourtCaptain's Stripe platform (Connect), from STRIPE_SECRET_KEY in .env.local (and the host's settings). Test keys
// (sk_test_) while building: no real money. Null when it isn't set: Payments says online paying isn't set up.
// Connected accounts use Stripe's Accounts v2 (Stripe no longer lets new platforms make v1 accounts): each organization
// gets the full Stripe dashboard, collects card payments itself, and pays Stripe's fees and handles disputes (like a
// Standard account).
let client: Stripe | null = null;
export function stripeApi(): StripeApi | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  const s = (client ??= new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000 }));
  return {
    live: key.startsWith("sk_live_") || key.startsWith("rk_live_"),
    createAccount: async ({ name, email, org }) =>
      (
        await s.v2.core.accounts.create({
          display_name: name,
          ...(email ? { contact_email: email } : {}),
          dashboard: "full",
          identity: { country: "us" },
          configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
          defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
          metadata: { courtcaptain_org: org },
        })
      ).id,
    isReady: async (account) =>
      (await s.v2.core.accounts.retrieve(account, { include: ["configuration.merchant"] })).configuration?.merchant?.capabilities
        ?.card_payments?.status === "active",
    onboardingLink: async ({ account, refreshUrl, returnUrl }) =>
      (
        await s.v2.core.accountLinks.create({
          account,
          use_case: { type: "account_onboarding", account_onboarding: { refresh_url: refreshUrl, return_url: returnUrl } },
        })
      ).url,
    createCheckout: async ({ account, lines, successUrl, cancelUrl, ref, embedded, player, uniform }) => {
      const key = uniform ? "courtcaptain_uniform_payment" : player ? "courtcaptain_player_payment" : "courtcaptain_payment";
      const c = await s.checkout.sessions.create(
        {
          mode: "payment",
          // In the page (Stripe's form opens right under the summary): back to successUrl when paid, no cancel page.
          ...(embedded ? { ui_mode: "embedded_page" as const, return_url: successUrl } : { success_url: successUrl, cancel_url: cancelUrl }),
          // Cards only, which on Checkout brings Apple Pay and Google Pay (when on in CourtCaptain's Stripe → Settings →
          // Connect → Payment methods); no buy-now-pay-later, bank or other methods. Link rides along with cards (and
          // brings its own bank and Klarna options), so it's turned off here.
          allowed_payment_method_types: ["card"],
          wallet_options: { link: { display: "never" } },
          line_items: lines.map((l) => ({
            quantity: 1,
            price_data: { currency: "usd", unit_amount: l.cents, product_data: { name: l.name.slice(0, 250) } },
          })),
          client_reference_id: ref,
          metadata: { [key]: ref },
          payment_intent_data: {
            metadata: { [key]: ref },
            // A payment plan: keep the card on the organization's account for the later payments (Stripe shows the
            // parent that it's saved for them).
            ...(player?.saveCard ? { setup_future_usage: "off_session" as const } : {}),
            // The level on the card statement (Earl, Dec 24): THUNDER* REGIONAL.
            ...(suffixOf(player?.statementSuffix) ? { statement_descriptor_suffix: suffixOf(player?.statementSuffix)! } : {}),
          },
          ...(player?.saveCard ? { customer_creation: "always" as const } : {}),
          ...(player?.email ? { customer_email: player.email } : {}),
        },
        { stripeAccount: account, idempotencyKey: `${uniform ? "cc-up" : player ? "cc-pp" : "cc-reg"}-${ref}${embedded ? "-in-page" : ""}` },
      );
      return { id: c.id, url: c.url ?? "", clientSecret: c.client_secret ?? undefined };
    },
    checkoutPaid: async ({ account, id }) =>
      (await s.checkout.sessions.retrieve(id, {}, { stripeAccount: account })).payment_status === "paid",
    paymentDetails: async ({ account, id }) => {
      const c = await s.checkout.sessions.retrieve(id, { expand: ["payment_intent.latest_charge"] }, { stripeAccount: account });
      const pi = c.payment_intent;
      const customer = typeof c.customer === "string" ? c.customer : (c.customer?.id ?? null);
      if (!pi || typeof pi === "string") return { payment: typeof pi === "string" ? pi : null, card: null, customer };
      const paymentMethod = typeof pi.payment_method === "string" ? pi.payment_method : (pi.payment_method?.id ?? null);
      const charge = pi.latest_charge;
      const card = charge && typeof charge !== "string" ? charge.payment_method_details?.card : null;
      const title = (t: string) => t.replace(/_/g, " ").replace(/\b\w/g, (x) => x.toUpperCase());
      return {
        payment: pi.id,
        card: card ? `${title(card.brand ?? "card")} ending ${card.last4}${card.wallet ? ` · ${title(card.wallet.type)}` : ""}` : null,
        customer,
        paymentMethod,
        expires: expiryOf(card),
      };
    },
    createCardSetup: async ({ account, customer, successUrl, ref }) => {
      const c = await s.checkout.sessions.create(
        {
          mode: "setup",
          ui_mode: "embedded_page",
          return_url: successUrl,
          customer,
          currency: "usd",
          allowed_payment_method_types: ["card"],
          client_reference_id: ref,
          metadata: { courtcaptain_card_change: ref },
          setup_intent_data: { metadata: { courtcaptain_card_change: ref } },
        },
        { stripeAccount: account, idempotencyKey: `cc-card-${ref}` },
      );
      return { id: c.id, clientSecret: c.client_secret ?? undefined };
    },
    setupDetails: async ({ account, id }) => {
      const c = await s.checkout.sessions.retrieve(id, { expand: ["setup_intent.payment_method"] }, { stripeAccount: account });
      const si = c.setup_intent;
      const customer = typeof c.customer === "string" ? c.customer : (c.customer?.id ?? null);
      if (!si || typeof si === "string" || si.status !== "succeeded") return { done: false, customer, paymentMethod: null, card: null, expires: null };
      const pm = si.payment_method;
      if (!pm || typeof pm === "string") return { done: true, customer, paymentMethod: typeof pm === "string" ? pm : null, card: null, expires: null };
      const card = pm.card;
      const title = (t: string) => t.replace(/_/g, " ").replace(/\b\w/g, (x) => x.toUpperCase());
      return {
        done: true,
        customer,
        paymentMethod: pm.id,
        card: card ? `${title(card.brand ?? "card")} ending ${card.last4}` : null,
        expires: expiryOf(card),
      };
    },
    chargeSaved: async ({ account, customer, paymentMethod, cents, ref, description, key, statementSuffix }) => {
      const title = (t: string) => t.replace(/_/g, " ").replace(/\b\w/g, (x) => x.toUpperCase());
      try {
        const pi = await s.paymentIntents.create(
          {
            amount: cents,
            currency: "usd",
            customer,
            payment_method: paymentMethod,
            off_session: true,
            confirm: true,
            description: description.slice(0, 250),
            ...(suffixOf(statementSuffix) ? { statement_descriptor_suffix: suffixOf(statementSuffix)! } : {}),
            metadata: { courtcaptain_player_payment: ref },
            expand: ["latest_charge"],
          },
          { stripeAccount: account, idempotencyKey: key },
        );
        if (pi.status !== "succeeded") return { ok: false, message: "The card needs the cardholder to approve it." };
        const charge = pi.latest_charge;
        const card = charge && typeof charge !== "string" ? charge.payment_method_details?.card : null;
        return { ok: true, payment: pi.id, card: card ? `${title(card.brand ?? "card")} ending ${card.last4}` : null, expires: expiryOf(card) };
      } catch (e) {
        // Declined, expired, or the bank wants the cardholder (authentication_required): Stripe's reason, in words.
        if (e instanceof Stripe.errors.StripeCardError) return { ok: false, message: (e.message || "The card was declined.").slice(0, 200) };
        throw e;
      }
    },
    refund: async ({ account, sessionId, cents, key }) => {
      const session = await s.checkout.sessions.retrieve(sessionId, {}, { stripeAccount: account });
      const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
      if (!pi) throw new Error("That payment has no charge to refund.");
      return (await s.refunds.create({ payment_intent: pi, amount: cents }, { stripeAccount: account, idempotencyKey: key })).id;
    },
    refundIntent: async ({ account, paymentIntent, cents, key }) =>
      (await s.refunds.create({ payment_intent: paymentIntent, amount: cents }, { stripeAccount: account, idempotencyKey: key })).id,
  };
}

// A card's expiry month, "2027-01" (Stripe gives month and year; a card Stripe's updater renewed has its new date).
function expiryOf(card: { exp_month?: number | null; exp_year?: number | null } | null | undefined): string | null {
  if (!card?.exp_month || !card.exp_year) return null;
  return `${card.exp_year}-${String(card.exp_month).padStart(2, "0")}`;
}

// A notice from Stripe (app/stripe/webhook), checked as really from Stripe with STRIPE_WEBHOOK_SECRET (from the Stripe
// CLI's `stripe listen` locally, or the webhook endpoint in Stripe's dashboard on a host). Null when it isn't, or no
// secret is set.
export function verifiedEvent(body: string, signature: string | null): Stripe.Event | null {
  const key = process.env.STRIPE_SECRET_KEY;
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!key || !secret || !signature) return null;
  const s = (client ??= new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000 }));
  try {
    return s.webhooks.constructEvent(body, signature, secret);
  } catch {
    return null;
  }
}
