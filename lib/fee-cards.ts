// Payment plans: Change card (Earl, Dec 24). A parent on the player opens Stripe's form in 👪 My family and saves a new
// card on Thunder's Stripe account, for the same Stripe customer; nothing is charged. Back from Stripe (or Stripe's
// notice), Stripe is asked what it saved, and the plan's payments still to come (and a declined one's next try) are
// charged to it. Every check runs here, on the server; Stripe is asked, never trusted.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { expiresOn } from "./fee-split";
import { PARENT_SQL, cellOf } from "./roster-offers";
import { withTx } from "./sql";
import type { StripeApi } from "./stripe/connect";

type Deps = { pool: Pool; stripe: StripeApi | null; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const isSession = (v: unknown): v is string => typeof v === "string" && /^cs_[A-Za-z0-9_]{1,250}$/.test(v);

// Open Stripe's form to save a new card. `base`: this site's address, for Stripe to come back to.
export async function startCardChange(deps: Deps, viewer: SessionUser, offerId: unknown, base: string): Promise<Result<{ clientSecret: string; account: string }>> {
  if (!isId(offerId)) return { ok: false, message: "That offer no longer exists." };
  if (!deps.stripe?.createCardSetup) return { ok: false, message: "Paying by card isn't set up yet. Ask the Director." };
  const stripe = deps.stripe;
  const started = await withTx(deps.pool, async (q) => {
    const cell = await cellOf(q, viewer);
    const o = (
      await q.query<{ id: string }>(`select o.id::text from roster_offers o join tryout_signups s on s.id = o.signup_id where o.id = $1 and ${PARENT_SQL}`, [
        offerId,
        cell ?? "",
      ])
    ).rows[0];
    if (!o || !cell) return "That offer no longer exists.";
    // The card the plan's payments left are charged to (one Stripe customer on the organization's account).
    const saved = (
      await q.query<{ customer: string; account_id: string }>(
        `select customer, account_id from player_payments
          where offer_id = $1 and status in ('scheduled', 'failed') and livemode = $2 and customer is not null and account_id is not null
          order by number limit 1`,
        [o.id, stripe.live],
      )
    ).rows[0];
    if (!saved) return "There are no payments left to charge to a card.";
    const id = (
      await q.query<{ id: string }>(
        "insert into card_changes (offer_id, livemode, account_id, started_by, started_at) values ($1, $2, $3, $4, $5) returning id::text",
        [o.id, stripe.live, saved.account_id, `${viewer.firstName} ${viewer.lastName}`, deps.now()],
      )
    ).rows[0].id;
    return { id, ...saved };
  });
  if (typeof started === "string") return { ok: false, message: started };
  const url = base.replace(/\/+$/, "");
  const c = await stripe.createCardSetup!({
    account: started.account_id,
    customer: started.customer,
    successUrl: `${url}/family/card?cc=${started.id}&session_id={CHECKOUT_SESSION_ID}`,
    ref: started.id,
  });
  await deps.pool.query("update card_changes set session_id = $2 where id = $1", [started.id, c.id]);
  if (!c.clientSecret) return { ok: false, message: "Stripe didn't open its card form. Try again." };
  return { ok: true, clientSecret: c.clientSecret, account: started.account_id };
}

// Back from Stripe's form (or its notice): asks Stripe what card it saved; the plan's payments left are charged to it.
export async function confirmCardChange(deps: Deps, changeId: unknown, sessionId: unknown): Promise<Result<{ done: boolean; card?: string | null }>> {
  if (!isId(changeId) || !isSession(sessionId) || !deps.stripe?.setupDetails) return { ok: false, message: "That card change wasn't found." };
  const stripe = deps.stripe;
  const c = (
    await deps.pool.query<{ offer_id: string; account_id: string; session_id: string | null; done_at: Date | null; card: string | null; livemode: boolean }>(
      "select offer_id::text, account_id, session_id, done_at, card, livemode from card_changes where id = $1",
      [changeId],
    )
  ).rows[0];
  if (!c || c.session_id !== sessionId || c.livemode !== stripe.live) return { ok: false, message: "That card change wasn't found." };
  if (c.done_at) return { ok: true, done: true, card: c.card };
  const s = await stripe.setupDetails!({ account: c.account_id, id: sessionId });
  if (!s.done || !s.paymentMethod) return { ok: true, done: false };
  return withTx(deps.pool, async (q) => {
    const row = (await q.query<{ done_at: Date | null }>("select done_at from card_changes where id = $1 for update", [changeId])).rows[0];
    if (row.done_at) return { ok: true as const, done: true, card: s.card };
    // Only the payments on this Stripe customer (the one the form was opened for).
    await q.query(
      `update player_payments set payment_method = $3, card = $4, card_expires = $5
        where offer_id = $1 and status in ('scheduled', 'failed') and livemode = $6 and customer = $2`,
      [c.offer_id, s.customer, s.paymentMethod, s.card, expiresOn(s.expires), stripe.live],
    );
    await q.query("update card_changes set done_at = $2, card = $3 where id = $1", [changeId, deps.now(), s.card]);
    return { ok: true as const, done: true, card: s.card };
  });
}
