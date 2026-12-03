// Order for a player (Thunder's Uniforms card → Uniform vendor; Directors of Programs with Uniforms; SPEC.md section 15):
// any rostered player's new uniform added to the next vendor order, outside the team's own Uniforms tab. Find the player,
// check (or set) their number and size, Add to the next order. It uses the team's uniform record, so the vendor email,
// its counts and the team's Uniforms tab all see it:
// - already on a past vendor order: a re-order (as the coach's Needs a uniform does for them), in the next order;
// - never ordered: they need a uniform now (needs_uniform_at), in the next order.
// Take off the next order undoes it until it's sent. Who did it is recorded. A number another player on the team has
// is refused (the order would hold it back).
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { hasArea } from "./org-admin";
import { withTx, type Queryable } from "./sql";
import { SIZES } from "./uniform-fields";
import { SENT_HERE } from "./uniform-order";

type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const no = { ok: false as const, message: "Only a Director of Programs (Uniforms) can order a player's uniform." };
const may = (viewer: SessionUser) => hasArea(viewer, "uniforms") && !viewer.actingBy;
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const isRegistrant = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,40}$/.test(v);

export type PlayerUniform = {
  teamId: string;
  registrantId: string;
  name: string; // "Ava Rogers"
  team: string;
  number: string | null;
  size: string | null;
  lastOrderNo: string | null; // the last vendor order they were on
  waiting: boolean; // on the next order already (not sent yet)
  addedHere: boolean; // put on it here or by their coach (can be taken off); false for a family's order at registration
};

// The last vendor order this player (p) was on, and whether the next order has them (same rule as the vendor's list).
const STATE = `
  left join registrations g on g.registrant_id = p.registrant_id
  left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
  left join lateral (select o.order_no, o.sent_at from uniform_vendor_sent s join uniform_vendor_sends o on o.id = s.send_id
                      where ${SENT_HERE} and o.cancelled_at is null order by o.sent_at desc, o.id desc limit 1) lo on true
  left join lateral (select 1 as x from uniform_vendor_sent s join uniform_vendor_sends o on o.id = s.send_id
                      where ${SENT_HERE} and o.cancelled_at is null and s.number = u.number and s.size = u.size
                        and (u.reorder_at is null or o.sent_at > u.reorder_at) limit 1) cur on true`;
const COLS = `t.id::text as "teamId", p.registrant_id as "registrantId", p.first_name || ' ' || p.last_name as name, t.name as team,
  u.number, u.size, lo.order_no as "lastOrderNo",
  ((coalesce(g.uniform_needed, false) or u.needs_uniform_at is not null) and cur.x is null) as waiting,
  (u.reorder_at is not null and (lo.sent_at is null or u.reorder_at > lo.sent_at)) or (u.needs_uniform_at is not null and lo.order_no is null) as "addedHere"`;

// Rostered players whose first or last name starts with what's typed (2+ letters), by last name, at most 25.
export async function findPlayers(q: Pick<Queryable, "query">, viewer: SessionUser, text: unknown): Promise<Result<{ players: PlayerUniform[] }>> {
  if (!hasArea(viewer, "uniforms")) return no;
  const t = typeof text === "string" ? text.trim().replace(/[%_\\]/g, "") : "";
  if (t.length < 2) return { ok: true, players: [] };
  const words = t.toLowerCase().split(/\s+/).slice(0, 3);
  const r = await q.query<PlayerUniform>(
    `select ${COLS} from team_players p join teams t on t.id = p.team_id ${STATE}
      where (select bool_and(lower(p.first_name) like w || '%' or lower(p.last_name) like w || '%') from unnest($1::text[]) w)
      order by lower(p.last_name), lower(p.first_name), t.grade_sort, lower(t.name) limit 25`,
    [words],
  );
  return { ok: true, players: r.rows };
}

async function one(q: Pick<Queryable, "query">, teamId: string, registrantId: string): Promise<PlayerUniform | null> {
  const r = await q.query<PlayerUniform>(
    `select ${COLS} from team_players p join teams t on t.id = p.team_id ${STATE} where p.team_id = $1 and p.registrant_id = $2`,
    [teamId, registrantId],
  );
  return r.rows[0] ?? null;
}

const lock = async (q: Pick<Queryable, "query">, teamId: string) => {
  await q.query("select pg_advisory_xact_lock(hashtext('uniform-vendor:thunder'))");
  await q.query("select pg_advisory_xact_lock(hashtext('uniform:' || $1))", [teamId]);
};

// Add to the next order with this number and size.
export async function orderPlayerUniform(
  deps: Deps,
  viewer: SessionUser,
  input: { teamId?: unknown; registrantId?: unknown; number?: unknown; size?: unknown },
): Promise<Result<{ player: PlayerUniform }>> {
  if (!may(viewer)) return no;
  const { teamId, registrantId } = input;
  if (!isId(teamId) || !isRegistrant(registrantId)) return { ok: false, message: "That player isn't on that team." };
  const raw = typeof input.number === "string" ? input.number.trim() : "";
  if (!/^\d{1,2}$/.test(raw)) return { ok: false, message: "A uniform number is 0 to 99." };
  const number = raw === "00" ? raw : String(Number(raw)); // "07" is the same jersey as "7"
  const size = typeof input.size === "string" && (SIZES as readonly string[]).includes(input.size) ? input.size : null;
  if (!size) return { ok: false, message: "Pick a size from the list." };
  return withTx(deps.pool, async (q) => {
    await lock(q, teamId);
    const p = await one(q, teamId, registrantId);
    if (!p) return { ok: false as const, message: "That player isn't on that team any more." };
    const taken = await q.query<{ name: string }>(
      `select p.first_name || ' ' || p.last_name as name from team_uniforms u join team_players p on p.team_id = u.team_id and p.registrant_id = u.registrant_id
        where u.team_id = $1 and u.number = $2 and u.registrant_id <> $3 limit 1`,
      [teamId, number, registrantId],
    );
    if (taken.rows[0]) return { ok: false as const, message: `#${number} is ${taken.rows[0].name}'s on ${p.team}. Pick another number.` };
    const by = `${viewer.firstName} ${viewer.lastName}`;
    const at = deps.now();
    await q.query(
      `insert into team_uniforms (team_id, registrant_id, number, size, updated_by, updated_at) values ($1, $2, $3, $4, $5, $6)
       on conflict (team_id, registrant_id) do update set number = excluded.number, size = excluded.size,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [teamId, registrantId, number, size, by, at],
    );
    // On a past order: a re-order. Never ordered: they need one now.
    if (p.lastOrderNo)
      await q.query("update team_uniforms set reorder_by = $3, reorder_at = $4 where team_id = $1 and registrant_id = $2", [teamId, registrantId, by, at]);
    else
      await q.query(
        `update team_uniforms set needs_uniform_by = coalesce(needs_uniform_by, $3), needs_uniform_at = coalesce(needs_uniform_at, $4)
          where team_id = $1 and registrant_id = $2`,
        [teamId, registrantId, by, at],
      );
    return { ok: true as const, player: (await one(q, teamId, registrantId))! };
  });
}

// Take off the next order (not sent yet): a re-order, or a uniform added here or by their coach. A family's order from
// registration stays.
export async function takePlayerOffOrder(deps: Deps, viewer: SessionUser, teamId: unknown, registrantId: unknown): Promise<Result<{ player: PlayerUniform }>> {
  if (!may(viewer)) return no;
  if (!isId(teamId) || !isRegistrant(registrantId)) return { ok: false, message: "That player isn't on that team." };
  return withTx(deps.pool, async (q) => {
    await lock(q, teamId);
    const p = await one(q, teamId, registrantId);
    if (!p) return { ok: false as const, message: "That player isn't on that team any more." };
    if (!p.waiting || !p.addedHere) return { ok: false as const, message: "They aren't on the next order as an added uniform." };
    const by = `${viewer.firstName} ${viewer.lastName}`;
    if (p.lastOrderNo)
      await q.query("update team_uniforms set reorder_by = null, reorder_at = null, updated_by = $3, updated_at = $4 where team_id = $1 and registrant_id = $2", [
        teamId,
        registrantId,
        by,
        deps.now(),
      ]);
    else
      await q.query(
        `update team_uniforms set needs_uniform_by = null, needs_uniform_at = null, order_added_by = null, order_added_at = null,
                updated_by = $3, updated_at = $4 where team_id = $1 and registrant_id = $2`,
        [teamId, registrantId, by, deps.now()],
      );
    return { ok: true as const, player: (await one(q, teamId, registrantId))! };
  });
}
