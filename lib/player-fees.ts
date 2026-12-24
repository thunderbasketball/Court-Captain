// Spring rosters, step 3 part 1: paying the fee (Earl, Dec 22; player_payments, 281). After accepting a team's offer, a
// parent on the player pays its level fee by card in 👪 My family, in full or in parts (the fee's number of payments
// from the Season's Fees card: Spring Local 3, Regional 4, National 5), on the organization's own Stripe account. The
// 1st payment is due within 4 days of accepting; once it's made, the player is on the roster. A payment plan saves the
// card, and the later payments are due monthly from the 1st (part 2 charges them). A Director of Programs can record a
// cash or check payment, or waive what's left. Every check runs here, on the server; Stripe is asked, never trusted.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { hasArea } from "./org-admin";
import { ACCEPTED_SQL, EMAILS_SQL, PARENT_SQL, cellOf, lockPlayer, mailList, money } from "./roster-offers";
import { withTx, type Queryable } from "./sql";
import type { StripeApi } from "./stripe/connect";
import { cardFee } from "./stripe/card-fee";
import { easternDate } from "./time";
import { addMonths, expiresOn, expiryWords, splitCents } from "./fee-split";
export { addMonths, payChoice, splitCents } from "./fee-split";

type Deps = { pool: Pool; stripe: StripeApi | null; now: () => Date; send?: (m: Mail) => Promise<void>; appUrl?: string };
type Q = Pick<Queryable, "query">;
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const ORG = "thunder"; // Spring team offers are Thunder's (the organization with tryouts and family accounts)
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const isSession = (v: unknown): v is string => typeof v === "string" && /^cs_[A-Za-z0-9_]{1,250}$/.test(v);
const byOf = (v: SessionUser) => `${v.firstName} ${v.lastName}`;

// The organization's Stripe account, when it can take payments, and who pays the card fee.
async function payee(q: Q, stripe: StripeApi | null) {
  if (!stripe) return null;
  const r = await q.query<{ account_id: string; fee_payer: "org" | "team" }>(
    "select account_id, fee_payer from org_stripe where org = $1 and livemode = $2 and charges_enabled",
    [ORG, stripe.live],
  );
  return r.rows[0] ?? null;
}

type OfferRow = {
  id: string;
  registrant_id: string;
  team_id: string;
  team: string;
  player: string;
  fee_cents: number | null;
  fee_name: string | null; // the team's level fee: Local, Regional, National (Earl, Dec 24: on receipts and statements)
  payments: number;
  status: string;
  live: boolean;
  offered_by: string;
};
const OFFER_SQL = (where: string) => `
  select o.id::text, o.registrant_id, o.team_id::text, t.name as team, s.first_name || ' ' || s.last_name as player, o.fee_cents, o.fee_name,
         coalesce(o.payments, 1) as payments, o.status, ${ACCEPTED_SQL("o", "$3")} as live, o.offered_by
    from roster_offers o join tryout_signups s on s.id = o.signup_id join teams t on t.id = o.team_id
   where ${where}`;

const paidCount = async (q: Q, offerId: string) =>
  Number((await q.query<{ n: number }>("select count(*) as n from player_payments where offer_id = $1 and status = 'paid'", [offerId])).rows[0].n);

// What a parent pays with Stripe's form: the fee in full, the 1st of its payments, a declined payment (Pay now), or the
// whole balance left (Pay the balance, any time).
export type PayPlan = "full" | "parts" | "due" | "balance";
const PLANS = new Set<unknown>(["full", "parts", "due", "balance"]);

type Started = { id: string; account: string; name: string; cents: number; card: number; saveCard: boolean; email: string | null; level: string | null };

// A parent on the player: open Stripe's card form. Returns the form's clientSecret (Stripe's form in the page).
// `base`: this site's address, for Stripe to come back to.
export async function startOfferPayment(
  deps: Deps,
  viewer: SessionUser,
  offerId: unknown,
  plan: unknown,
  base: string,
): Promise<Result<{ clientSecret: string; account: string }>> {
  if (!isId(offerId) || !PLANS.has(plan)) return { ok: false, message: "That offer no longer exists." };
  if (!deps.stripe) return { ok: false, message: "Paying by card isn't set up yet. Ask the Director." };
  const stripe = deps.stripe;
  const started = await withTx(deps.pool, async (q): Promise<Started | string> => {
    const cell = await cellOf(q, viewer);
    const o = (await q.query<OfferRow>(OFFER_SQL(`o.id = $1 and ${PARENT_SQL}`), [offerId, cell ?? "", deps.now()])).rows[0];
    if (!o || !cell) return "That offer no longer exists.";
    await lockPlayer(q, o.registrant_id);
    const to = await payee(q, stripe);
    const email =
      (await q.query<{ email: string | null }>("select coalesce(verified_email, email) as email from users where coach_id = $1", [viewer.coachId])).rows[0]
        ?.email ?? null;
    const label = (what: string) => `${o.team}${o.fee_name ? ` · ${o.fee_name}` : ""} · ${o.player} · ${what}`;
    const pending = async (number: number, of: number, cents: number, card: number, kind: string) => {
      await q.query("update player_payments set status = 'canceled' where offer_id = $1 and status = 'pending'", [o.id]);
      return (
        await q.query<{ id: string }>(
          `insert into player_payments (offer_id, number, of_payments, cents, card_fee_cents, method, status, livemode, account_id, started_by, started_at, kind)
           values ($1, $2, $3, $4, $5, 'card', 'pending', $6, $7, $8, $9, $10) returning id::text`,
          [o.id, number, of, cents, card, stripe.live, to!.account_id, byOf(viewer), deps.now(), kind],
        )
      ).rows[0].id;
    };
    if (plan === "full" || plan === "parts") {
      if (o.status !== "accepted") return "Accept the offer first; then pay the fee.";
      if (!o.live) return "The 4 days to pay have passed, so the spot went back to the Director. Ask the Director about it.";
      if (o.fee_cents === null || o.fee_cents <= 0) return "This team's fee isn't set yet. Ask the Director.";
      if ((await paidCount(q, o.id)) > 0) return "The first payment is already made.";
      if (!to) return "Paying by card isn't set up yet. Ask the Director.";
      const n = plan === "full" ? 1 : o.payments;
      if (plan === "parts" && n < 2) return "This fee is paid in full only.";
      const cents = splitCents(o.fee_cents, n)[0];
      const card = to.fee_payer === "team" ? cardFee(cents) : 0;
      const id = await pending(1, n, cents, card, "first");
      return { id, account: to.account_id, name: label(n === 1 ? "fee, paid in full" : `fee, payment 1 of ${n}`), cents, card, saveCard: n > 1, email, level: o.fee_name };
    }
    // Pay now (a declined payment) or Pay the balance: after the 1st payment.
    if (o.status !== "accepted" || (await paidCount(q, o.id)) === 0) return "Nothing is due on this offer.";
    if (!to) return "Paying by card isn't set up yet. Ask the Director.";
    const left = (
      await q.query<{ number: number; of_payments: number; cents: number; card_fee_cents: number; status: string }>(
        "select number, of_payments, cents, card_fee_cents, status from player_payments where offer_id = $1 and status in ('scheduled', 'failed') order by number",
        [o.id],
      )
    ).rows;
    if (plan === "due") {
      const f = left.find((x) => x.status === "failed");
      if (!f) return "No payment is past due.";
      const id = await pending(f.number, f.of_payments, f.cents, f.card_fee_cents, "due");
      // A new card here is saved for the payments after it.
      return { id, account: to.account_id, name: label(`fee, payment ${f.number} of ${f.of_payments}`), cents: f.cents, card: f.card_fee_cents, saveCard: true, email, level: o.fee_name };
    }
    if (!left.length) return "The fee is already paid.";
    const cents = left.reduce((t, x) => t + x.cents, 0);
    const card = to.fee_payer === "team" ? cardFee(cents) : 0;
    const id = await pending(left[0].number, left[0].of_payments, cents, card, "balance");
    return { id, account: to.account_id, name: label("fee, the balance"), cents, card, saveCard: false, email, level: o.fee_name };
  });
  if (typeof started === "string") return { ok: false, message: started };
  const { id, account, name, cents, card, saveCard, email, level } = started;
  const url = base.replace(/\/+$/, "");
  const c = await stripe.createCheckout({
    account,
    lines: [{ name, cents }, ...(card ? [{ name: "Card fee", cents: card }] : [])],
    successUrl: `${url}/family/paid?pp=${id}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${url}/`,
    ref: id,
    embedded: true,
    player: { saveCard, email, statementSuffix: level },
  });
  await deps.pool.query("update player_payments set session_id = $2 where id = $1", [id, c.id]);
  if (!c.clientSecret) return { ok: false, message: "Stripe didn't open its card form. Try again." };
  return { ok: true, clientSecret: c.clientSecret, account };
}

// Paid: the player joins the team's roster (Rostered by: the Director who made the offer), unless already on it.
async function roster(q: Q, o: OfferRow, now: Date) {
  await q.query(
    `insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at)
     select $1, registrant_id, first_name, last_name, gender, grade, grade_sort, $3, $4 from season_players where registrant_id = $2
     on conflict do nothing`,
    [o.team_id, o.registrant_id, o.offered_by, now],
  );
}

export type Receipt = {
  to: string[];
  player: string;
  team: string;
  what: string;
  cents: number;
  card: number;
  card_text: string | null;
  next: string | null;
  level?: string | null; // the team's level fee (Local, Regional, National)
  warn?: string | null; // the saved card expires before the plan's last payment (expiryWarning)
};

// Change card and the expiring-card warning (Earl, Dec 24): when the card saved for a plan's payments left expires before
// the last of them, what to tell the parent; else null. (Stripe's updater often renews a card by itself; a card it
// renewed has its new date the next time it's charged.)
export async function expiryWarning(q: Q, offerId: string): Promise<string | null> {
  const r = await q.query<{ card: string | null; expires: string | null; last: string | null }>(
    `select (array_agg(card order by number) filter (where card is not null))[1] as card, to_char(min(card_expires), 'YYYY-MM-DD') as expires,
            to_char(max(due_on), 'YYYY-MM-DD') as last
       from player_payments where offer_id = $1 and status in ('scheduled', 'failed')`,
    [offerId],
  );
  const x = r.rows[0];
  if (!x?.expires || !x.last || x.expires >= x.last) return null;
  return `Your ${x.card ?? "saved card"} expires ${expiryWords(x.expires)}, before your last payment on ${dayWords(x.last)}. Tap Change card in 👪 My family to update it.`;
}

// The parents' emails on an offer.
export async function offerEmails(q: Q, offerId: string): Promise<string[]> {
  const r = await q.query<{ emails: string[] }>(
    `select ${EMAILS_SQL} as emails from roster_offers o join tryout_signups s on s.id = o.signup_id where o.id = $1`,
    [offerId],
  );
  return mailList(r.rows[0]?.emails ?? []);
}
// A plan's next payment still to be charged (its date), if any.
export async function nextDue(q: Q, offerId: string): Promise<string | null> {
  const r = await q.query<{ d: string | null }>(
    "select to_char(min(due_on), 'YYYY-MM-DD') as d from player_payments where offer_id = $1 and status = 'scheduled'",
    [offerId],
  );
  return r.rows[0]?.d ?? null;
}
export const payWhat = (number: number, of: number) => (of === 1 ? "Fee, paid in full" : `Payment ${number} of ${of}`);

// Back from Stripe (or Stripe's notice): asks Stripe whether this payment's Checkout is paid; if so, records it, puts the
// player on the roster and emails the receipt. The 1st payment lists the plan's later payments (monthly from today); a
// declined payment paid now replaces it (and a new card is used for the rest); the balance ends the plan.
export async function confirmPlayerPayment(deps: Deps, paymentId: unknown, sessionId: unknown): Promise<Result<{ paid: boolean }>> {
  if (!isId(paymentId) || !isSession(sessionId) || !deps.stripe) return { ok: false, message: "That payment wasn't found." };
  const stripe = deps.stripe;
  const p = (
    await deps.pool.query<{ account_id: string; session_id: string | null; status: string }>(
      "select account_id, session_id, status from player_payments where id = $1",
      [paymentId],
    )
  ).rows[0];
  if (!p || p.session_id !== sessionId) return { ok: false, message: "That payment wasn't found." };
  if (p.status === "paid") return { ok: true, paid: true };
  if (!(await stripe.checkoutPaid({ account: p.account_id, id: sessionId }))) return { ok: true, paid: false };
  const details = (await stripe.paymentDetails?.({ account: p.account_id, id: sessionId })) ?? { payment: null, card: null };
  const expires = expiresOn(details.expires);
  const receipt = await withTx(deps.pool, async (q): Promise<Receipt | null> => {
    const pay = (
      await q.query<{ offer_id: string; status: string; number: number; of_payments: number; cents: number; card_fee_cents: number; kind: string | null }>(
        "select offer_id::text, status, number, of_payments, cents, card_fee_cents, kind from player_payments where id = $1 for update",
        [paymentId],
      )
    ).rows[0];
    if (!pay || pay.status === "paid") return null; // the other of (return page, Stripe's notice) got here first
    const now = deps.now();
    const o = (await q.query<OfferRow>(OFFER_SQL("o.id = $1 and $2::text is not null"), [pay.offer_id, "", now])).rows[0];
    await lockPlayer(q, o.registrant_id);
    if (pay.kind === "due") await q.query("update player_payments set status = 'canceled' where offer_id = $1 and number = $2 and status = 'failed'", [o.id, pay.number]);
    if (pay.kind === "balance") await q.query("update player_payments set status = 'canceled' where offer_id = $1 and status in ('scheduled', 'failed')", [o.id]);
    await q.query(
      `update player_payments set status = 'paid', paid_at = $2, payment_intent = $3, card = $4, customer = $5, payment_method = $6, card_expires = $7
        where id = $1`,
      [paymentId, now, details.payment, details.card, details.customer ?? null, details.paymentMethod ?? null, expires],
    );
    // A new card from Pay now: the payments after it are charged to it.
    if (pay.kind === "due" && details.customer && details.paymentMethod)
      await q.query(
        "update player_payments set customer = $2, payment_method = $3, card = $4, card_expires = $5 where offer_id = $1 and status in ('scheduled', 'failed')",
        [o.id, details.customer, details.paymentMethod, details.card, expires],
      );
    // Paid within its 4 days (or after, the money's in: the spot is theirs again).
    await q.query("update roster_offers set status = 'accepted' where id = $1 and status = 'unpaid'", [o.id]);
    if (pay.kind === "first" || pay.kind === null) {
      const split = splitCents(o.fee_cents ?? pay.cents, pay.of_payments);
      const today = easternDate(now);
      for (let k = 2; k <= pay.of_payments; k++)
        await q.query(
          `insert into player_payments (offer_id, number, of_payments, cents, card_fee_cents, method, status, due_on, livemode, account_id,
                                        customer, payment_method, card, card_expires, started_by, started_at)
           select offer_id, $2, of_payments, $3, $4, 'card', 'scheduled', $5, livemode, account_id, customer, payment_method, card, card_expires,
                  started_by, $6
             from player_payments where id = $1
           on conflict do nothing`,
          [paymentId, k, split[k - 1], pay.card_fee_cents ? cardFee(split[k - 1]) : 0, addMonths(today, k - 1), now],
        );
    }
    await roster(q, o, now);
    return {
      to: await offerEmails(q, o.id),
      player: o.player,
      team: o.team,
      what: pay.kind === "balance" ? "The balance of the fee" : payWhat(pay.number, pay.of_payments),
      cents: pay.cents,
      card: pay.card_fee_cents,
      card_text: details.card,
      next: await nextDue(q, o.id),
      level: o.fee_name,
      warn: await expiryWarning(q, o.id),
    };
  });
  if (receipt) await sendReceipt(deps, receipt);
  return { ok: true, paid: true };
}

export const dayWords = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
};

export async function sendReceipt(deps: Pick<Deps, "send" | "appUrl">, r: Receipt) {
  if (!deps.send || !r.to.length) return;
  const url = (deps.appUrl || "http://localhost:3000").replace(/\/+$/, "");
  try {
    await deps.send({
      to: r.to[0],
      cc: r.to.slice(1),
      subject: `Receipt: ${r.player}, ${r.team}`,
      text: [
        `Thank you! ${r.player} is on ${r.team}.`,
        "",
        ...(r.level ? [`Level: ${r.level}`] : []),
        `${r.what}: ${money(r.cents)}`,
        ...(r.card ? [`Card fee: ${money(r.card)}`, `Total: ${money(r.cents + r.card)}`] : []),
        ...(r.card_text ? [`Paid with ${r.card_text}`] : []),
        ...(r.next ? ["", `Your next payment is charged to the same card on ${dayWords(r.next)}, then monthly until it's paid.`] : []),
        ...(r.warn ? ["", r.warn] : []),
        "",
        `See it in 👪 My family: ${url}/`,
        "",
        "Thunder Basketball",
      ].join("\n"),
    });
  } catch (e) {
    console.error("Receipt email failed:", e);
  }
}

// A Director of Programs: record a cash or check payment of what's left of the fee, or waive it (a scholarship). Any
// later payments still to be charged are canceled; the player is on the roster.
export async function recordPayment(
  deps: Deps,
  viewer: SessionUser,
  offerId: unknown,
  method: unknown,
  note: unknown,
): Promise<Result<{ cents: number }>> {
  if (!hasArea(viewer, "teams")) return { ok: false, message: "Only a Director of Programs can record a payment." };
  if (!isId(offerId) || (method !== "cash" && method !== "check" && method !== "waived")) return { ok: false, message: "That offer no longer exists." };
  const text = typeof note === "string" ? note.trim().slice(0, 200) : "";
  return withTx(deps.pool, async (q) => {
    const now = deps.now();
    const o = (await q.query<OfferRow>(OFFER_SQL("o.id = $1 and $2::text is not null"), [offerId, "", now])).rows[0];
    if (!o) return { ok: false as const, message: "That offer no longer exists." };
    await lockPlayer(q, o.registrant_id);
    if (o.status !== "accepted" && o.status !== "unpaid") return { ok: false as const, message: `${o.player} hasn't accepted ${o.team}.` };
    const sums = (
      await q.query<{ paid: number; last: number; of: number | null }>(
        `select coalesce(sum(cents) filter (where status = 'paid'), 0)::int as paid, coalesce(max(number) filter (where status = 'paid'), 0) as last,
                max(of_payments) as of
           from player_payments where offer_id = $1`,
        [o.id],
      )
    ).rows[0];
    const left = Math.max(0, (o.fee_cents ?? 0) - Number(sums.paid));
    if (left === 0 && Number(sums.last) > 0) return { ok: false as const, message: `${o.player}'s fee is already paid.` };
    await q.query("update player_payments set status = 'canceled' where offer_id = $1 and status in ('pending', 'scheduled', 'failed')", [o.id]);
    await q.query(
      `insert into player_payments (offer_id, number, of_payments, cents, card_fee_cents, method, status, note, paid_at, recorded_by, started_by, started_at)
       values ($1, $2, $3, $4, 0, $5, 'paid', $6, $7, $8, $8, $7)`,
      [o.id, Number(sums.last) + 1, Math.max(Number(sums.of ?? 1), Number(sums.last) + 1), left, method, text || null, now, byOf(viewer)],
    );
    await q.query("update roster_offers set status = 'accepted' where id = $1 and status = 'unpaid'", [o.id]);
    await roster(q, o, now);
    return { ok: true as const, cents: left };
  });
}

// Payments for a team's accepted offers (its Roster card): what's paid, what's next.
export type OfferPay = { paidCents: number; count: number; of: number; waived: boolean; nextDue: string | null };
export async function payByOffer(q: Q, offerIds: string[]): Promise<Map<string, OfferPay>> {
  if (!offerIds.length) return new Map();
  const r = await q.query<{ id: string; paid: number; count: number; of: number; waived: boolean; next: string | null }>(
    `select offer_id::text as id, coalesce(sum(cents) filter (where status = 'paid'), 0)::int as paid,
            count(*) filter (where status = 'paid')::int as count, coalesce(max(of_payments), 1) as of,
            coalesce(bool_or(method = 'waived' and status = 'paid'), false) as waived,
            to_char(min(due_on) filter (where status in ('scheduled', 'failed')), 'YYYY-MM-DD') as next
       from player_payments where offer_id = any($1::bigint[]) group by offer_id`,
    [offerIds],
  );
  return new Map(r.rows.map((x) => [x.id, { paidCents: x.paid, count: x.count, of: x.of, waived: x.waived, nextDue: x.next }]));
}

// Who pays the card fee on the organization's Stripe account (the family, unless the organization takes it on).
export async function familyPaysCardFee(q: Q, stripe: StripeApi | null): Promise<boolean | null> {
  const to = await payee(q, stripe);
  return to ? to.fee_payer === "team" : null; // null: paying by card isn't set up
}
