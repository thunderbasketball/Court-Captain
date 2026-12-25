// Spring rosters, step 2: offers (Earl, Dec 22; roster_offers, 280). A Director of Programs puts a Spring tryout player
// on a team (the roster board, or a team's Add players): that's an offer to the family, open 4 days, with the team's
// level fee. Every parent on the player is emailed. A parent on the player accepts or declines in 👪 My family; the
// first answer counts, and changing it needs a Director. A player can hold several offers and accept up to two teams
// (then any other open offer closes). Accepted: on the team as "payment due" until they pay (step 3 puts them on the
// roster). No answer in 4 days: expired, and they're free again. Every check runs here, on the server.
import type { Pool, PoolClient } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { hasArea } from "./org-admin";
import { withTx, type Queryable } from "./sql";
import { TEAM_LEVEL_SQL } from "./team-levels";

type Deps = { pool: Pool; now: () => Date; send?: (m: Mail) => Promise<void>; appUrl?: string };
type Q = Pick<Queryable, "query">;
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

export const OFFER_DAYS = 4;
export const MAX_TEAMS = 2;
export type OfferStatus = "offered" | "accepted" | "declined" | "expired" | "withdrawn" | "closed" | "unpaid";
export const PAY_DAYS = 4; // to make the 1st payment after accepting (Earl, Dec 22)

const isTryout = (v: unknown): v is string => typeof v === "string" && /^tryout-\d{1,18}$/.test(v);
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const byOf = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const DIRECTORS = { ok: false as const, message: "Only a Director of Programs can offer a spot on a team." };

// An offer's status as it stands now (an open one past its 4 days is expired).
// `at`: the query parameter holding the time now (the app's clock, so tests can move it).
export const STATUS_SQL = (o: string, at: string) =>
  `(case when ${o}.status = 'offered' and ${o}.expires_at <= ${at} then 'expired'
         when ${o}.status = 'accepted' and not ${PAID_OR_DUE(o, at)} then 'unpaid' else ${o}.status end)`;
// An accepted offer still holds its spot: paid (any payment made), or its 4 days to pay haven't passed.
const PAID_OR_DUE = (o: string, at: string) =>
  `(${o}.pay_by is null or ${o}.pay_by > ${at} or exists (select 1 from player_payments pp where pp.offer_id = ${o}.id and pp.status = 'paid'))`;
// An accepted offer that holds its spot (Earl, Dec 22: unpaid 4 days after accepting, it doesn't).
export const ACCEPTED_SQL = (o: string, at: string) => `(${o}.status = 'accepted' and ${PAID_OR_DUE(o, at)})`;

// Open offers past their 4 days become expired (seen on the next offer or answer for that player).
async function expire(q: Q, registrantId: string, now: Date) {
  await q.query("update roster_offers set status = 'expired' where registrant_id = $1 and status = 'offered' and expires_at <= $2", [
    registrantId,
    now,
  ]);
  // Accepted, and nothing paid in the 4 days after: unpaid, and the spot goes back to the Director.
  await q.query(
    `update roster_offers o set status = 'unpaid' where o.registrant_id = $1 and o.status = 'accepted' and not ${PAID_OR_DUE("o", "$2")}`,
    [registrantId, now],
  );
}

export const lockPlayer = (q: Q, id: string) => q.query("select pg_advisory_xact_lock(hashtext('player:' || $1))", [id]);

// Teams the player has taken: accepted offers and rosters (up to two).
async function teamsTaken(q: Q, registrantId: string, now: Date): Promise<number> {
  const r = await q.query<{ n: number }>(
    `select (select count(*) from roster_offers o where o.registrant_id = $1 and ${ACCEPTED_SQL("o", "$2")})
          + (select count(*) from team_players p where p.registrant_id = $1
              and not exists (select 1 from roster_offers o where o.registrant_id = $1 and o.team_id = p.team_id and o.status = 'accepted')) as n`,
    [registrantId, now],
  );
  return Number(r.rows[0]?.n ?? 0);
}

type Made = { offerId: string; player: string; team: string; level: string; fee: string | null; expires: Date; to: string[]; org: string };

// A Director of Programs offers a Spring tryout player a spot on a team. In the caller's transaction (`q`).
async function offerIn(q: PoolClient, deps: Deps, viewer: SessionUser, registrantId: string, teamId: string): Promise<Made | string> {
  await lockPlayer(q, registrantId);
  await expire(q, registrantId, deps.now());
  const t = (
    await q.query<{ name: string; season: string | null; level: string; fee_name: string | null; fee_cents: number | null; payments: number | null }>(
      `select t.name, t.program_id::text as season, ${TEAM_LEVEL_SQL} as level, l.name as fee_name, l.fee_cents, l.payments
         from teams t left join program_fee_levels l on l.id = t.fee_level_id where t.id = $1`,
      [teamId],
    )
  ).rows[0];
  if (!t) return "That team no longer exists.";
  const p = (
    await q.query<{ first_name: string; last_name: string; signup: string; emails: string[] }>(
      `select g.first_name, g.last_name, s.id::text as signup, ${EMAILS_SQL} as emails
         from season_players g join tryout_signups s on 'tryout-' || s.id = g.registrant_id
        where g.registrant_id = $1 and g.program_id::text is not distinct from $2 and not g.withdrawn`,
      [registrantId, t.season],
    )
  ).rows[0];
  if (!p) return "Only players signed up for this team's Season's tryouts can be offered a spot on it.";
  const player = `${p.first_name} ${p.last_name}`;
  const live = await q.query<{ status: string }>(
    "select status from roster_offers where team_id = $1 and registrant_id = $2 and status in ('offered', 'accepted')",
    [teamId, registrantId],
  );
  if (live.rows[0]) return live.rows[0].status === "accepted" ? `${player} already accepted ${t.name}.` : `${player} already has an offer from ${t.name}.`;
  if ((await q.query("select 1 from team_players where team_id = $1 and registrant_id = $2", [teamId, registrantId])).rows[0])
    return `${player} is already on ${t.name}.`;
  if ((await teamsTaken(q, registrantId, deps.now())) >= MAX_TEAMS) return `${player} already accepted two teams.`;
  const now = deps.now();
  const expires = new Date(now.getTime() + OFFER_DAYS * 24 * 60 * 60 * 1000);
  const r = await q.query<{ id: string }>(
    `insert into roster_offers (team_id, registrant_id, signup_id, fee_name, fee_cents, payments, offered_by, offered_at, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id::text`,
    [teamId, registrantId, p.signup, t.fee_name, t.fee_cents, t.payments ?? 1, byOf(viewer), now, expires],
  );
  const to = mailList(p.emails);
  return { offerId: r.rows[0].id, player, team: t.name, level: t.level, fee: money(t.fee_cents), expires, to, org: "Thunder Basketball" };
}

// Every parent's email on a tryout sign-up (s): both on the form, and the family account's guardians.
export const EMAILS_SQL = `array_remove(array[s.parent_email, s.parent2_email] || coalesce((select array_agg(coalesce(u.verified_email, u.email))
                 from family_guardians fg join users u on u.cell = fg.cell where fg.player_id = s.family_player_id), '{}'), null)`;
// Good addresses, each once.
export function mailList(emails: string[]): string[] {
  const seen = new Set<string>();
  return emails.map((e) => e.trim()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !seen.has(e.toLowerCase()) && seen.add(e.toLowerCase()));
}

export const money = (c: number | null) => (c === null ? null : `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`);
const day = (d: Date) =>
  d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// The family's email, after the offer is saved (a failed email never undoes it).
async function tell(deps: Deps, m: Made) {
  if (!deps.send || !m.to.length) return;
  const url = (deps.appUrl || "http://localhost:3000").replace(/\/+$/, "");
  try {
    await deps.send({
      to: m.to[0],
      cc: m.to.slice(1),
      subject: `${m.player}: a spot on ${m.team}`,
      text: [
        `${m.player} has been offered a spot on ${m.team} (${m.level}${m.fee ? `, ${m.fee}` : ""}).`,
        "",
        `Log in to accept or decline it in 👪 My family by ${day(m.expires)}. After that the offer expires.`,
        `${url}/`,
        "",
        "Once you accept, you'll pay the fee to finish joining the team.",
        "",
        m.org,
      ].join("\n"),
    });
  } catch (e) {
    console.error("Offer email failed:", e);
  }
}

// A Director of Programs: offer a Spring tryout player a spot on a team.
export async function makeOffer(deps: Deps, viewer: SessionUser, registrantId: unknown, teamId: unknown): Promise<Result<{ offerId: string }>> {
  if (!hasArea(viewer, "teams")) return DIRECTORS;
  if (!isTryout(registrantId)) return { ok: false, message: "Only Spring tryout players get offers." };
  if (!isId(teamId)) return { ok: false, message: "That team no longer exists." };
  const m = await withTx(deps.pool, (q) => offerIn(q, deps, viewer, registrantId, teamId));
  if (typeof m === "string") return { ok: false, message: m };
  await tell(deps, m);
  return { ok: true, offerId: m.offerId };
}

// Several at once (a team's Add players), one transaction; returns how many were offered.
export async function makeOffers(deps: Deps, viewer: SessionUser, teamId: string, ids: string[]): Promise<Result<{ added: number }>> {
  if (!hasArea(viewer, "teams")) return DIRECTORS;
  if (!isId(teamId) || !ids.every(isTryout)) return { ok: false, message: "Only Spring tryout players get offers." };
  const made = await withTx(deps.pool, async (q) => {
    const out: Made[] = [];
    for (const id of [...ids].sort()) {
      const m = await offerIn(q, deps, viewer, id, teamId);
      if (typeof m === "string") throw new OfferError(m);
      out.push(m);
    }
    return out;
  }).catch((e) => (e instanceof OfferError ? e.message : Promise.reject(e)));
  if (typeof made === "string") return { ok: false, message: made };
  for (const m of made) await tell(deps, m);
  return { ok: true, added: made.length };
}
class OfferError extends Error {}

// A Director of Programs: withdraw a player's offer (open or accepted) from a team. In the caller's transaction when `q`.
export async function withdrawOffer(deps: Deps, viewer: SessionUser, registrantId: unknown, teamId: unknown, q?: Q): Promise<Result> {
  if (!hasArea(viewer, "teams")) return DIRECTORS;
  if (!isTryout(registrantId) || !isId(teamId)) return { ok: false, message: "That offer no longer exists." };
  const go = async (c: Q) => {
    await lockPlayer(c, registrantId);
    const r = await c.query(
      `update roster_offers set status = 'withdrawn', answered_by = $3, answered_at = $4
        where team_id = $1 and registrant_id = $2 and status in ('offered', 'accepted')`,
      [teamId, registrantId, byOf(viewer), deps.now()],
    );
    return r.rowCount ? { ok: true as const } : { ok: false as const, message: "That offer no longer exists." };
  };
  return q ? go(q) : withTx(deps.pool, go);
}

// Whether the viewer (by their own login's cell) is a parent on this tryout sign-up.
export const PARENT_SQL = `(s.parent_cell = $2 or s.parent2_cell = $2
   or exists (select 1 from family_guardians fg where fg.player_id = s.family_player_id and fg.cell = $2))`;

export async function cellOf(q: Q, viewer: SessionUser): Promise<string | null> {
  return (await q.query<{ cell: string | null }>("select cell from users where coach_id = $1", [viewer.coachId])).rows[0]?.cell ?? null;
}

// A parent on the player: accept or decline an open offer. The first answer counts.
export async function answerOffer(deps: Deps, viewer: SessionUser, offerId: unknown, accept: unknown): Promise<Result<{ status: OfferStatus }>> {
  if (!isId(offerId) || typeof accept !== "boolean") return { ok: false, message: "That offer no longer exists." };
  return withTx(deps.pool, async (q) => {
    const cell = await cellOf(q, viewer);
    const o = (
      await q.query<{ registrant_id: string; team: string; status: OfferStatus }>(
        `select o.registrant_id, t.name as team, ${STATUS_SQL("o", "$3")} as status
           from roster_offers o join tryout_signups s on s.id = o.signup_id join teams t on t.id = o.team_id
          where o.id = $1 and ${PARENT_SQL}`,
        [offerId, cell ?? "", deps.now()],
      )
    ).rows[0];
    if (!o || !cell) return { ok: false as const, message: "That offer no longer exists." };
    await lockPlayer(q, o.registrant_id);
    await expire(q, o.registrant_id, deps.now());
    const now = (await q.query<{ status: OfferStatus }>("select status from roster_offers where id = $1", [offerId])).rows[0].status;
    if (now === "expired") return { ok: false as const, message: `The offer from ${o.team} expired. Ask the Director if the spot is still open.` };
    if (now !== "offered") return { ok: false as const, message: `This offer was already answered (${now}). To change it, ask the Director.` };
    if (accept && (await teamsTaken(q, o.registrant_id, deps.now())) >= MAX_TEAMS)
      return { ok: false as const, message: "Your player already accepted two teams, the most a player can be on." };
    const who = `${viewer.firstName} ${viewer.lastName}`;
    // Accepted: 4 days to make the 1st payment (Earl, Dec 22).
    await q.query("update roster_offers set status = $2, answered_by = $3, answered_at = $4, pay_by = $5 where id = $1", [
      offerId,
      accept ? "accepted" : "declined",
      who,
      deps.now(),
      accept ? new Date(deps.now().getTime() + PAY_DAYS * 24 * 60 * 60 * 1000) : null,
    ]);
    // Two teams taken: any other open offer closes.
    if (accept && (await teamsTaken(q, o.registrant_id, deps.now())) >= MAX_TEAMS)
      await q.query(
        "update roster_offers set status = 'closed', answered_by = $2, answered_at = $3 where registrant_id = $1 and status = 'offered'",
        [o.registrant_id, who, deps.now()],
      );
    return { ok: true as const, status: (accept ? "accepted" : "declined") as OfferStatus };
  });
}

export type FamilyOffer = {
  id: string;
  player: string;
  team: string;
  level: string;
  fee: string | null; // "$350"
  headCoach: string | null;
  gyms: string[];
  status: OfferStatus;
  offeredAt: string;
  expiresAt: string;
  answeredBy: string | null;
  answeredAt: string | null;
  // Paying (Earl, Dec 22): the fee in cents, its number of payments (a plan; 1 = in full only), when the 1st is due,
  // and what's paid so far (in full, or n of a plan; waived).
  feeCents: number | null;
  payments: number;
  payBy: string | null;
  paid: {
    count: number;
    of: number;
    cents: number;
    waived: boolean;
    nextDue: string | null;
    // Part 2 (Earl, Dec 22): the next payment to come (to delay it once, up to 7 days), any declined one (Pay now), and
    // what's left in all (Pay the balance).
    next: { id: string; cents: number; cardFee: number; dueOn: string; delayed: boolean } | null;
    failed: { cents: number; cardFee: number; number: number; tries: number; nextTry: string | null } | null;
    leftCents: number;
    // Change card (Earl, Dec 24): the card the payments left are charged to, its last good day, and the plan's last
    // payment date (a warning when the card expires first).
    card: string | null;
    cardExpires: string | null;
    lastDue: string | null;
  } | null;
};

// 👪 My family: offers for the parent's players (by their own login's cell): open ones first, then the newest.
export async function familyOffers(q: Q, viewer: SessionUser, now: Date): Promise<FamilyOffer[]> {
  const cell = await cellOf(q, viewer);
  if (!cell) return [];
  const r = await q.query<FamilyOffer>(
    `select o.id::text, s.first_name || ' ' || s.last_name as player, t.name as team, ${TEAM_LEVEL_SQL} as level,
            (select u.first_name || ' ' || u.last_name from team_staff ts join users u on u.coach_id = ts.coach_id
              where ts.team_id = t.id and ts.role = 'HeadCoach' limit 1) as "headCoach",
            t.practice_locations as gyms, ${STATUS_SQL("o", "$2")} as status, o.offered_at as "offeredAt", o.expires_at as "expiresAt",
            o.answered_by as "answeredBy", o.answered_at as "answeredAt", o.fee_cents as "feeCents", coalesce(o.payments, 1) as payments,
            o.pay_by as "payBy",
            (select json_build_object('count', count(*) filter (where pp.status = 'paid'),
                                      'of', coalesce(max(pp.of_payments), 1),
                                      'cents', coalesce(sum(pp.cents) filter (where pp.status = 'paid'), 0),
                                      'waived', bool_or(pp.method = 'waived' and pp.status = 'paid'),
                                      'nextDue', min(pp.due_on) filter (where pp.status in ('scheduled', 'failed')),
                                      'leftCents', coalesce(sum(pp.cents) filter (where pp.status in ('scheduled', 'failed')), 0),
                                      'card', (array_agg(pp.card order by pp.number) filter (where pp.status in ('scheduled', 'failed') and pp.card is not null))[1],
                                      'cardExpires', to_char(min(pp.card_expires) filter (where pp.status in ('scheduled', 'failed')), 'YYYY-MM-DD'),
                                      'lastDue', to_char(max(pp.due_on) filter (where pp.status in ('scheduled', 'failed')), 'YYYY-MM-DD'),
                                      'next', (select json_build_object('id', n.id::text, 'cents', n.cents, 'cardFee', n.card_fee_cents,
                                                                        'dueOn', to_char(n.due_on, 'YYYY-MM-DD'), 'delayed', n.delayed_from is not null)
                                                 from player_payments n where n.offer_id = o.id and n.status = 'scheduled' order by n.due_on, n.number limit 1),
                                      'failed', (select json_build_object('cents', f.cents, 'cardFee', f.card_fee_cents, 'number', f.number, 'tries', f.tries,
                                                                          'nextTry', to_char(f.next_try_on, 'YYYY-MM-DD'))
                                                   from player_payments f where f.offer_id = o.id and f.status = 'failed' order by f.number limit 1))
               from player_payments pp where pp.offer_id = o.id having count(*) filter (where pp.status = 'paid') > 0) as paid
       from roster_offers o join tryout_signups s on s.id = o.signup_id join teams t on t.id = o.team_id
      where $1::text is not null and ${PARENT_SQL.replace(/\$2/g, "$1")}
        and o.status not in ('withdrawn')
      order by ${STATUS_SQL("o", "$2")} = 'offered' desc, o.offered_at desc, o.id desc`,
    [cell, now],
  );
  return r.rows.map((x) => {
    const o = x as FamilyOffer;
    return {
      ...o,
      fee: money(o.feeCents),
      payBy: o.payBy ? new Date(o.payBy).toISOString() : null,
      paid: o.paid
        ? { ...o.paid, count: Number(o.paid.count), cents: Number(o.paid.cents), waived: !!o.paid.waived, leftCents: Number(o.paid.leftCents ?? 0) }
        : null,
      offeredAt: new Date(o.offeredAt).toISOString(),
      expiresAt: new Date(o.expiresAt).toISOString(),
      answeredAt: o.answeredAt ? new Date(o.answeredAt).toISOString() : null,
    };
  });
}

export type TeamOffer = {
  id: string;
  registrantId: string;
  first: string;
  last: string;
  status: "offered" | "accepted";
  offeredAt: string;
  expiresAt: string;
  payBy: string | null; // accepted: the 1st payment is due by then
};

// A team's open and accepted offers (its staff and Directors of Programs see them, apart from its roster).
export async function teamOffers(q: Q, teamId: string, now: Date): Promise<TeamOffer[]> {
  if (!isId(teamId)) return [];
  const r = await q.query<TeamOffer>(
    `select o.id::text, o.registrant_id as "registrantId", s.first_name as first, s.last_name as last, o.status, o.offered_at as "offeredAt",
            o.expires_at as "expiresAt", o.pay_by as "payBy"
       from roster_offers o join tryout_signups s on s.id = o.signup_id
      where o.team_id = $1 and (${ACCEPTED_SQL("o", "$2")} or (o.status = 'offered' and o.expires_at > $2))
        and not exists (select 1 from team_players p where p.team_id = o.team_id and p.registrant_id = o.registrant_id)
      order by o.status = 'accepted' desc, lower(s.last_name), lower(s.first_name)`,
    [teamId, now],
  );
  return r.rows.map((o) => ({
    ...o,
    offeredAt: new Date(o.offeredAt).toISOString(),
    expiresAt: new Date(o.expiresAt).toISOString(),
    payBy: o.payBy ? new Date(o.payBy).toISOString() : null,
  }));
}

export type PlayerOffer = { teamId: string; team: string; status: OfferStatus; at: string; expiresAt: string };

// The roster board: each player's offers (newest first; withdrawn ones left out).
export async function offersByPlayer(q: Q, ids: string[], now: Date): Promise<Map<string, PlayerOffer[]>> {
  const list = ids.filter(isTryout);
  const out = new Map<string, PlayerOffer[]>();
  if (!list.length) return out;
  const r = await q.query<PlayerOffer & { registrantId: string }>(
    `select o.registrant_id as "registrantId", o.team_id::text as "teamId", t.name as team, ${STATUS_SQL("o", "$2")} as status,
            coalesce(o.answered_at, o.offered_at) as at, o.expires_at as "expiresAt"
       from roster_offers o join teams t on t.id = o.team_id
      where o.registrant_id = any($1) and o.status <> 'withdrawn'
      order by coalesce(o.answered_at, o.offered_at) desc, o.id desc`,
    [list, now],
  );
  for (const { registrantId, ...o } of r.rows) {
    const x = { ...o, at: new Date(o.at).toISOString(), expiresAt: new Date(o.expiresAt).toISOString() };
    out.set(registrantId, [...(out.get(registrantId) ?? []), x]);
  }
  return out;
}
