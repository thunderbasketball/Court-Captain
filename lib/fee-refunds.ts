// Spring rosters, step 3 part 3 (Earl, Dec 24): refunds of team fee payments. Thunder's Owners refund a payment, by card
// through Stripe (a Checkout's payment or a monthly charge to the saved card) or recorded as given back in cash or check,
// up to what's left after the kept fees: the card fee and a 10% admin fee of the fees collected (each payment's own
// fee; uniform and swag fees too, once a payment holds any). Refund can also take the player off the team and cancel
// the payments left, in the same step. The parents get an email. Every check runs here, on the server.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { hasArea, isOrgOwner } from "./org-admin";
import { offerEmails } from "./player-fees";
import { money } from "./roster-offers";
import { withTx, type Queryable } from "./sql";
import type { StripeApi } from "./stripe/connect";

type Deps = { pool: Pool; stripe: StripeApi | null; now: () => Date; send?: (m: Mail) => Promise<void>; appUrl?: string };
type Q = Pick<Queryable, "query">;
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const ORG = "thunder";
export const ADMIN_PERCENT = 10;
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const byOf = (v: SessionUser) => `${v.firstName} ${v.lastName}`;

// What a payment keeps when refunded, and the most that can go back: its fee less the admin fee, less what's already
// refunded. The card fee is never refunded.
export const adminFee = (cents: number) => Math.round((cents * ADMIN_PERCENT) / 100);
export const refundLeft = (cents: number, refunded: number) => Math.max(0, cents - adminFee(cents) - refunded);

export type PaidPayment = {
  id: string;
  offerId: string;
  player: string;
  team: string;
  teamId: string;
  registrantId: string;
  number: number;
  of: number;
  cents: number;
  cardFee: number;
  method: "card" | "cash" | "check";
  card: string | null;
  by: string;
  paidAt: string; // ISO
  refunds: { cents: number; method: string; by: string; at: string }[];
  refundedCents: number;
  adminCents: number;
  leftCents: number; // the most that can still be refunded
  onTeam: boolean; // the offer still holds the spot (Also take off the team)
};

const PAID_SQL = `
  select p.id::text, p.offer_id::text as "offerId", s.first_name || ' ' || s.last_name as player, t.name as team, t.id::text as "teamId",
         o.registrant_id as "registrantId", p.number, p.of_payments as of, p.cents, p.card_fee_cents as "cardFee", p.method, p.card,
         coalesce(p.recorded_by, p.started_by) as by, p.paid_at as "paidAt", o.status = 'accepted' as "onTeam",
         coalesce((select json_agg(json_build_object('cents', r.cents, 'method', r.method, 'by', r.refunded_by, 'at', r.refunded_at)
                                   order by r.refunded_at, r.id)
                     from player_refunds r where r.payment_id = p.id), '[]'::json) as refunds
    from player_payments p join roster_offers o on o.id = p.offer_id join tryout_signups s on s.id = o.signup_id join teams t on t.id = o.team_id
   where p.status = 'paid' and p.method in ('card', 'cash', 'check')`;

function shaped(rows: Omit<PaidPayment, "refundedCents" | "adminCents" | "leftCents">[]): PaidPayment[] {
  return rows.map((x) => {
    const refunded = x.refunds.reduce((t, r) => t + Number(r.cents), 0);
    return {
      ...x,
      paidAt: new Date(x.paidAt).toISOString(),
      refunds: x.refunds.map((r) => ({ ...r, cents: Number(r.cents), at: new Date(r.at).toISOString() })),
      refundedCents: refunded,
      adminCents: adminFee(x.cents),
      leftCents: refundLeft(x.cents, refunded),
    };
  });
}

// 💳 Fee payments → Paid (Directors of Programs and Owners): every payment made on a Spring team fee, newest first;
// `teamId`: one team's (its Roster card). Null: not theirs to see.
export async function paidPayments(q: Q, viewer: SessionUser, teamId?: string): Promise<PaidPayment[] | null> {
  if (!hasArea(viewer, "teams") && !(await isOrgOwner(q, viewer.coachId, ORG))) return null;
  if (teamId !== undefined && !isId(teamId)) return [];
  const r = await q.query<Omit<PaidPayment, "refundedCents" | "adminCents" | "leftCents">>(
    `${PAID_SQL} ${teamId ? "and o.team_id = $1" : ""} order by p.paid_at desc, p.id desc limit 300`,
    teamId ? [teamId] : [],
  );
  return shaped(r.rows);
}

// A player's fee payments on one team (one offer), for the Paid list: Refund covers them together (Earl, Dec 24).
export type PaidGroup = {
  offerId: string;
  player: string;
  team: string;
  registrantId: string;
  onTeam: boolean;
  payments: PaidPayment[]; // newest first
  paidCents: number; // the fees paid (before card fees)
  cardFee: number;
  adminCents: number;
  refundedCents: number;
  leftCents: number;
  methods: PaidPayment["method"][];
  lastAt: string;
};
export function groupPaid(list: PaidPayment[]): PaidGroup[] {
  const by = new Map<string, PaidPayment[]>();
  for (const p of list) by.set(p.offerId, [...(by.get(p.offerId) ?? []), p]);
  return [...by.values()]
    .map((ps) => ({
      offerId: ps[0].offerId,
      player: ps[0].player,
      team: ps[0].team,
      registrantId: ps[0].registrantId,
      onTeam: ps[0].onTeam,
      payments: ps,
      paidCents: ps.reduce((t, p) => t + p.cents, 0),
      cardFee: ps.reduce((t, p) => t + p.cardFee, 0),
      adminCents: ps.reduce((t, p) => t + p.adminCents, 0),
      refundedCents: ps.reduce((t, p) => t + p.refundedCents, 0),
      leftCents: ps.reduce((t, p) => t + p.leftCents, 0),
      methods: [...new Set(ps.map((p) => p.method))],
      lastAt: ps[0].paidAt,
    }))
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt) || a.player.localeCompare(b.player));
}

type PayRow = {
  id: string;
  method: "card" | "cash" | "check";
  cents: number;
  card: string | null;
  livemode: boolean | null;
  account_id: string | null;
  payment_intent: string | null;
  refunded: number;
};

// Refund (Thunder's Owners): `cents` of a player's fee on a team (one offer), up to what's left after the kept fees on
// all its payments together; spread over its payments, newest first, each up to its own limit. A card payment goes back
// to its card through Stripe (the same refund is never made twice); cash or check is recorded as given back that way.
// `remove`: also take the player off the team, withdraw the offer and cancel the payments left.
export async function refundFee(
  deps: Deps,
  viewer: SessionUser,
  offerId: unknown,
  cents: unknown,
  remove?: unknown,
): Promise<Result<{ left: number; removed: boolean }>> {
  if (!isId(offerId)) return { ok: false, message: "That player's fee wasn't found." };
  if (typeof cents !== "number" || !Number.isInteger(cents) || cents <= 0) return { ok: false, message: "Enter an amount to refund." };
  if (viewer.actingBy || !(await isOrgOwner(deps.pool, viewer.coachId, ORG))) return { ok: false, message: "Only Thunder's Owners can refund." };
  const done = await withTx(deps.pool, async (q) => {
    const o = (
      await q.query<{ team_id: string; registrant_id: string; status: string; player: string; team: string }>(
        `select o.team_id::text, o.registrant_id, o.status, s.first_name || ' ' || s.last_name as player, t.name as team
           from roster_offers o join tryout_signups s on s.id = o.signup_id join teams t on t.id = o.team_id where o.id = $1 for update of o`,
        [offerId],
      )
    ).rows[0];
    if (!o) return "That player's fee wasn't found.";
    const pays = (
      await q.query<PayRow>(
        `select p.id::text, p.method, p.cents, p.card, p.livemode, p.account_id, p.payment_intent,
                coalesce((select sum(r.cents) from player_refunds r where r.payment_id = p.id), 0)::int as refunded
           from player_payments p where p.offer_id = $1 and p.status = 'paid' and p.method in ('card', 'cash', 'check')
          order by p.paid_at desc, p.id desc for update of p`,
        [offerId],
      )
    ).rows;
    const room = (p: PayRow) => refundLeft(p.cents, Number(p.refunded));
    const left = pays.reduce((t, p) => t + room(p), 0);
    const admin = pays.reduce((t, p) => t + adminFee(p.cents), 0);
    if (left <= 0) return "Nothing is left to refund (the card fee and 10% admin fee are kept).";
    if (cents > left) return `At most ${money(left)} can be refunded (the card fee and ${money(admin)} admin fee are kept).`;
    const now = deps.now();
    const parts: { method: string; card: string | null; cents: number }[] = [];
    let rest = cents;
    for (const p of pays) {
      const take = Math.min(rest, room(p));
      if (take <= 0) continue;
      let refundId: string | null = null;
      if (p.method === "card") {
        const stripe = deps.stripe;
        if (!stripe?.refundIntent || !p.payment_intent || !p.account_id || p.livemode !== stripe.live)
          return "A card payment here can't be refunded in the app. Refund it in Stripe.";
        refundId = await stripe.refundIntent({
          account: p.account_id,
          paymentIntent: p.payment_intent,
          cents: take,
          key: `cc-pp-refund-${p.id}-${p.refunded}-${take}`,
        });
      }
      await q.query(
        `insert into player_refunds (payment_id, cents, method, refund_id, refunded_by, refunded_at) values ($1, $2, $3, $4, $5, $6)
         on conflict (refund_id) do nothing`,
        [p.id, take, p.method, refundId, byOf(viewer), now],
      );
      parts.push({ method: p.method, card: p.card, cents: take });
      rest -= take;
      if (rest <= 0) break;
    }
    const removed = remove === true && o.status === "accepted";
    if (removed) {
      await q.query("delete from team_players where team_id = $1 and registrant_id = $2", [o.team_id, o.registrant_id]);
      await q.query("update player_payments set status = 'canceled' where offer_id = $1 and status in ('pending', 'scheduled', 'failed')", [offerId]);
      await q.query("update roster_offers set status = 'withdrawn', answered_by = $2, answered_at = $3 where id = $1", [offerId, byOf(viewer), now]);
    }
    return { left: left - cents, removed, to: await offerEmails(q, offerId), player: o.player, team: o.team, parts, admin };
  });
  if (typeof done === "string") return { ok: false, message: done };
  await refundEmail(deps, done.to, { player: done.player, team: done.team, parts: done.parts, refund: cents, admin: done.admin, removed: done.removed });
  return { ok: true, left: done.left, removed: done.removed };
}

async function refundEmail(
  deps: Deps,
  to: string[],
  r: { player: string; team: string; parts: { method: string; card: string | null; cents: number }[]; refund: number; admin: number; removed: boolean },
) {
  if (!deps.send || !to.length) return;
  // How it went back: to each card (summed per card), or by cash or check.
  const ways = new Map<string, number>();
  for (const x of r.parts) {
    const k = x.method === "card" ? `to your ${x.card ?? "card"}` : `by ${x.method}`;
    ways.set(k, (ways.get(k) ?? 0) + x.cents);
  }
  const how = [...ways].map(([k, c]) => (ways.size > 1 ? `${money(c)} ${k}` : k)).join(" and ");
  try {
    await deps.send({
      to: to[0],
      cc: to.slice(1),
      subject: `Refund: ${r.player}, ${r.team}`,
      text: [
        `${money(r.refund)} was refunded ${ways.size > 1 ? `(${how})` : how} for ${r.player}'s ${r.team} fee.`,
        ...(r.parts.some((x) => x.method === "card") ? ["Card refunds take 5 to 10 days to show on your statement."] : []),
        `Kept: the card fee and a ${ADMIN_PERCENT}% admin fee (${money(r.admin)}).`,
        ...(r.removed ? ["", `${r.player} is no longer on ${r.team}, and no more payments will be charged.`] : []),
        "",
        "Thunder Basketball",
      ].join("\n"),
    });
  } catch (e) {
    console.error("Refund email failed:", e);
  }
}
