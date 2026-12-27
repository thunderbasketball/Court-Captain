// Stripe's own notices (webhook; SPEC.md section 14, Payments). Stripe tells the app when a Checkout on an
// organization's account is paid, so a team is registered even if its manager closed the page before Stripe sent them
// back. The notice is checked as really from Stripe (its signature, in app/stripe/webhook) before it gets here, and
// confirmPayment asks Stripe again and matches our own record, so nothing in it is trusted on its own.
import type { Pool } from "pg";
import type { StripeApi } from "./connect";
import { confirmPlayerPayment } from "../player-fees";
import { confirmCardChange } from "../fee-cards";
import { confirmUniformPayment } from "../uniform-payments";
import type { Mail } from "../email";
import { confirmPayment } from "./registration";

type Deps = { pool: Pool; stripe: StripeApi | null; now: () => Date; send?: (m: Mail) => Promise<void>; appUrl?: string };

// Just what's read from a Stripe event.
export type StripeEvent = {
  type: string;
  account?: string | null; // the organization's Stripe account it happened on
  data: { object: { id?: string; object?: string; metadata?: Record<string, string> | null } };
};

const PAID = new Set(["checkout.session.completed", "checkout.session.async_payment_succeeded"]);

// What the app did with it (for the log; Stripe only needs a 200 back).
// `onPaid`: called when a payment went through on this notice (its invoice is emailed).
export async function handleStripeEvent(
  deps: Deps,
  e: StripeEvent,
  onPaid?: (paid: { programId: string; org: string }) => void,
): Promise<string> {
  if (!PAID.has(e.type)) return "ignored";
  const s = e.data.object;
  // A player's fee (Spring team offers): paid puts the player on the roster.
  const player = s.metadata?.courtcaptain_player_payment;
  if (s.object === "checkout.session" && s.id && player) {
    const r = await confirmPlayerPayment(deps, player, s.id);
    return r.ok ? (r.paid ? "player fee paid" : "not paid yet") : `player fee: ${r.message}`;
  }
  // A Uniform fee (CourtUniforms): paid puts the uniform on the next vendor order.
  const uniform = s.metadata?.courtcaptain_uniform_payment;
  if (s.object === "checkout.session" && s.id && uniform) {
    const r = await confirmUniformPayment(deps, uniform, s.id);
    return r.ok ? (r.paid ? "uniform fee paid" : "not paid yet") : `uniform fee: ${r.message}`;
  }
  // Change card on a payment plan (nothing charged): the payments left go to the new card.
  const change = s.metadata?.courtcaptain_card_change;
  if (s.object === "checkout.session" && s.id && change) {
    const r = await confirmCardChange(deps, change, s.id);
    return r.ok ? (r.done ? "card changed" : "card not saved yet") : `card change: ${r.message}`;
  }
  const ref = s.metadata?.courtcaptain_payment;
  if (s.object !== "checkout.session" || !s.id || !ref) return "not ours";
  const r = await confirmPayment(deps, ref, s.id);
  if (r.ok && r.paidNow) for (const p of [r.paidNow, ...(r.paidAlso ?? [])]) onPaid?.(p);
  return r.ok ? (r.registered ? "registered" : "not paid yet") : `not registered: ${r.message}`;
}
