// CourtUniforms step 4 (Earl, Dec 24): a parent's uniform order is paid before it's ordered. In 👪 My family they pay the
// organization's Uniform fee (plus the card fee when the family pays it) by card, on its own Stripe account; once Stripe says
// it's paid, the uniform goes on the next vendor order and a receipt is emailed. A Director of Uniforms can record cash or
// check, or waive it. A team's coach asks the parent to order (an email, and a note in My family). Uniform fees aren't
// refunded with a team fee (lib/fee-refunds keeps them). Every check runs here, on the server; Stripe is asked, never trusted.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { hasArea } from "./org-admin";
import { canSeeRoster } from "./rosters";
import { mailList, money } from "./roster-offers";
import { withTx, type Queryable } from "./sql";
import type { StripeApi } from "./stripe/connect";
import { cardFee } from "./stripe/card-fee";
import { uniformSettings } from "./uniform-settings";
import { applyOrder, isParentOn, uniformState } from "./uniforms";

type Deps = { pool: Pool; stripe?: StripeApi | null; now: () => Date; send?: (m: Mail) => Promise<void>; appUrl?: string };
type Q = Pick<Queryable, "query">;
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const ORG = "thunder";
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const isRegistrant = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,40}$/.test(v);
const isSession = (v: unknown): v is string => typeof v === "string" && /^cs_[A-Za-z0-9_]{1,250}$/.test(v);
const byOf = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const lock = (q: Q, teamId: string) => q.query("select pg_advisory_xact_lock(hashtext('uniform:' || $1))", [teamId]);

// The player's parents' emails (registration or tryout sign-up), and their name and team.
async function family(q: Q, teamId: string, registrantId: string) {
  const r = await q.query<{ player: string; team: string; emails: string[] }>(
    `select g.first_name || ' ' || g.last_name as player, t.name as team, array_remove(array[g.parent1_email, g.parent2_email], null) as emails
       from season_players g join teams t on t.id = $1 where g.registrant_id = $2 limit 1`,
    [teamId, registrantId],
  );
  const x = r.rows[0];
  return x ? { ...x, emails: mailList(x.emails) } : null;
}

async function mail(deps: Deps, to: string[], subject: string, lines: string[]) {
  if (!deps.send || !to.length) return;
  try {
    await deps.send({ to: to[0], cc: to.slice(1), subject, text: [...lines, "", "Thunder Basketball"].join("\n") });
  } catch (e) {
    console.error("Uniform email failed:", e);
  }
}
const site = (deps: Deps) => (deps.appUrl || "http://localhost:3000").replace(/\/+$/, "");

// A team's coach (or anyone who can see its roster): ask the parent to order a uniform, or take the ask back. The parents
// get an email; My family shows "Your coach asked you to order a uniform" until they answer.
export async function askParentToOrder(deps: Deps, viewer: SessionUser, teamId: unknown, registrantId: unknown, on: unknown): Promise<Result<{ by: string }>> {
  if (!isId(teamId) || !isRegistrant(registrantId) || typeof on !== "boolean") return { ok: false, message: "That player isn't on this team." };
  const by = byOf(viewer);
  const done = await withTx(deps.pool, async (q) => {
    if (!(await canSeeRoster(q, viewer, teamId))) return "Only this team's staff can set uniforms.";
    await lock(q, teamId);
    const st = await uniformState(q, teamId, registrantId);
    if (!st) return "That player isn't on this team.";
    if (on && st.on_its_way) return "A new uniform is already on the next order.";
    await q.query(
      `insert into team_uniforms (team_id, registrant_id, updated_by, updated_at, ask_parent_by, ask_parent_at) values ($1, $2, $3, $4, $5, $6)
       on conflict (team_id, registrant_id) do update set ask_parent_by = excluded.ask_parent_by, ask_parent_at = excluded.ask_parent_at,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [teamId, registrantId, by, deps.now(), on ? by : null, on ? deps.now() : null],
    );
    return on ? await family(q, teamId, registrantId) : null;
  });
  if (typeof done === "string") return { ok: false, message: done };
  if (done)
    await mail(deps, done.emails, `Order a uniform for ${done.player}`, [
      `${by}, ${done.team}'s coach, asked you to order a uniform for ${done.player}.`,
      "",
      `Open 👪 My family, then 👕 Uniform on ${done.team}: pick the size, the number you'd like and an alternate, then tap Yes and pay.`,
      `${site(deps)}/`,
    ]);
  return { ok: true, by };
}

// The organization's Stripe account, when it can take payments, and who pays the card fee.
async function payee(q: Q, stripe: StripeApi) {
  const r = await q.query<{ account_id: string; fee_payer: "org" | "team" }>(
    "select account_id, fee_payer from org_stripe where org = $1 and livemode = $2 and charges_enabled",
    [ORG, stripe.live],
  );
  return r.rows[0] ?? null;
}

// A parent on the player: open Stripe's card form for their order waiting for payment (its clientSecret, in the page).
export async function startUniformPayment(
  deps: Deps,
  viewer: SessionUser,
  teamId: unknown,
  registrantId: unknown,
  base: string,
): Promise<Result<{ clientSecret: string; account: string }>> {
  if (!isId(teamId) || !isRegistrant(registrantId)) return { ok: false, message: "That player isn't on this team." };
  if (!deps.stripe) return { ok: false, message: "Paying by card isn't set up yet. Ask the Director." };
  const stripe = deps.stripe;
  const started = await withTx(deps.pool, async (q) => {
    if (!(await isParentOn(q, viewer, teamId, registrantId, deps.now()))) return "That player isn't on this team.";
    await lock(q, teamId);
    const st = await uniformState(q, teamId, registrantId);
    if (!st?.awaiting) return "Nothing is waiting for payment: answer Yes to order a uniform first.";
    const fee = (await uniformSettings(q, ORG)).feeCents;
    if (!fee) return "There's no Uniform fee to pay.";
    const to = await payee(q, stripe);
    if (!to) return "Paying by card isn't set up yet. Ask the Director.";
    const x = (
      await q.query<{ size: string | null; player: string; team: string; email: string | null }>(
        `select u.parent_size as size, p.first_name || ' ' || p.last_name as player, t.name as team,
                (select coalesce(verified_email, email) from users where coach_id = $3) as email
           from team_players p join teams t on t.id = p.team_id
           left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
          where p.team_id = $1 and p.registrant_id = $2`,
        [teamId, registrantId, viewer.coachId],
      )
    ).rows[0];
    const card = to.fee_payer === "team" ? cardFee(fee) : 0;
    await q.query("update uniform_payments set status = 'canceled' where team_id = $1 and registrant_id = $2 and status = 'pending'", [teamId, registrantId]);
    const id = (
      await q.query<{ id: string }>(
        `insert into uniform_payments (team_id, registrant_id, size, cents, card_fee_cents, method, status, livemode, account_id, started_by, started_at)
         values ($1, $2, $3, $4, $5, 'card', 'pending', $6, $7, $8, $9) returning id::text`,
        [teamId, registrantId, x.size, fee, card, stripe.live, to.account_id, byOf(viewer), deps.now()],
      )
    ).rows[0].id;
    return { id, account: to.account_id, name: `${x.team} · ${x.player} · uniform${x.size ? `, ${x.size}` : ""}`, cents: fee, card, email: x.email };
  });
  if (typeof started === "string") return { ok: false, message: started };
  const url = base.replace(/\/+$/, "");
  const c = await stripe.createCheckout({
    account: started.account,
    lines: [{ name: started.name, cents: started.cents }, ...(started.card ? [{ name: "Card fee", cents: started.card }] : [])],
    successUrl: `${url}/family/uniform-paid?up=${started.id}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${url}/`,
    ref: started.id,
    embedded: true,
    player: { saveCard: false, email: started.email, statementSuffix: "UNIFORM" },
    uniform: true,
  });
  await deps.pool.query("update uniform_payments set session_id = $2 where id = $1", [started.id, c.id]);
  if (!c.clientSecret) return { ok: false, message: "Stripe didn't open its card form. Try again." };
  return { ok: true, clientSecret: c.clientSecret, account: started.account };
}

// Back from Stripe (or Stripe's notice): asks Stripe whether it's paid; if so, records it, puts the uniform on the next
// vendor order and emails the receipt.
export async function confirmUniformPayment(deps: Deps, paymentId: unknown, sessionId: unknown): Promise<Result<{ paid: boolean }>> {
  if (!isId(paymentId) || !isSession(sessionId) || !deps.stripe) return { ok: false, message: "That payment wasn't found." };
  const stripe = deps.stripe;
  const p = (
    await deps.pool.query<{ account_id: string; session_id: string | null; status: string }>(
      "select account_id, session_id, status from uniform_payments where id = $1",
      [paymentId],
    )
  ).rows[0];
  if (!p || p.session_id !== sessionId) return { ok: false, message: "That payment wasn't found." };
  if (p.status === "paid") return { ok: true, paid: true };
  if (!(await stripe.checkoutPaid({ account: p.account_id, id: sessionId }))) return { ok: true, paid: false };
  const details = (await stripe.paymentDetails?.({ account: p.account_id, id: sessionId })) ?? { payment: null, card: null };
  const receipt = await withTx(deps.pool, async (q) => {
    const pay = (
      await q.query<{ team_id: string; registrant_id: string; size: string | null; cents: number; card_fee_cents: number; status: string; started_by: string }>(
        "select team_id::text, registrant_id, size, cents, card_fee_cents, status, started_by from uniform_payments where id = $1 for update",
        [paymentId],
      )
    ).rows[0];
    if (!pay || pay.status === "paid") return null; // the other of (return page, Stripe's notice) got here first
    await lock(q, pay.team_id);
    const now = deps.now();
    // Paid even if the parent changed their answer since: the money's in, so it's ordered.
    await q.query("update uniform_payments set status = 'paid', paid_at = $2, payment_intent = $3, card = $4 where id = $1", [
      paymentId,
      now,
      details.payment,
      details.card,
    ]);
    await applyOrder(q, pay.team_id, pay.registrant_id, pay.size, pay.started_by, now);
    const f = await family(q, pay.team_id, pay.registrant_id);
    return f && { ...f, size: pay.size, cents: pay.cents, card: pay.card_fee_cents, cardText: details.card };
  });
  if (receipt)
    await mail(deps, receipt.emails, `Receipt: ${receipt.player}'s uniform, ${receipt.team}`, [
      `Thank you! ${receipt.player}'s uniform${receipt.size ? ` (${receipt.size})` : ""} goes on the next order.`,
      "",
      `Uniform fee: ${money(receipt.cents)}`,
      ...(receipt.card ? [`Card fee: ${money(receipt.card)}`, `Total: ${money(receipt.cents + receipt.card)}`] : []),
      ...(receipt.cardText ? [`Paid with ${receipt.cardText}`] : []),
      "",
      "The coach assigns the uniform number.",
      `See it in 👪 My family: ${site(deps)}/`,
    ]);
  return { ok: true, paid: true };
}

// A Director of Uniforms: record a parent's order waiting for payment as paid in cash or check, or waive it. It goes on the
// next vendor order.
export async function recordUniformPayment(
  deps: Deps,
  viewer: SessionUser,
  teamId: unknown,
  registrantId: unknown,
  method: unknown,
): Promise<Result<{ cents: number }>> {
  if (!hasArea(viewer, "uniforms")) return { ok: false, message: "Only the Director of Uniforms can record a payment." };
  if (!isId(teamId) || !isRegistrant(registrantId) || (method !== "cash" && method !== "check" && method !== "waived"))
    return { ok: false, message: "That player isn't on this team." };
  return withTx(deps.pool, async (q) => {
    await lock(q, teamId);
    const st = await uniformState(q, teamId, registrantId);
    if (!st) return { ok: false as const, message: "That player isn't on this team." };
    if (!st.awaiting) return { ok: false as const, message: "Nothing is waiting for payment." };
    const size = (await q.query<{ size: string | null }>("select parent_size as size from team_uniforms where team_id = $1 and registrant_id = $2", [teamId, registrantId]))
      .rows[0]?.size ?? null;
    const cents = method === "waived" ? 0 : (await uniformSettings(q, ORG)).feeCents ?? 0;
    const now = deps.now();
    await q.query("update uniform_payments set status = 'canceled' where team_id = $1 and registrant_id = $2 and status = 'pending'", [teamId, registrantId]);
    await q.query(
      `insert into uniform_payments (team_id, registrant_id, size, cents, method, status, started_by, started_at, paid_at, recorded_by)
       values ($1, $2, $3, $4, $5, 'paid', $6, $7, $7, $6)`,
      [teamId, registrantId, size, cents, method, byOf(viewer), now],
    );
    await applyOrder(q, teamId, registrantId, size, byOf(viewer), now);
    return { ok: true as const, cents };
  });
}
