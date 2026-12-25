// Uniforms (team page → Uniforms tab). For each rostered player the team's staff set a number, unique on the team,
// and a size for players who need a uniform: their family ordered one at registration, or the team's staff ticked
// "Needs a uniform". Those ticked show on Home for the Director of Programs to add to the TeamSnap order (Added, or
// the sheet showing the order, takes them off). The parent's requested size and number show as a hint only. Anything
// missing makes the Uniforms tab flash red.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { canSeeRoster } from "./rosters";
import { withTx } from "./sql";
import { SIZES, type UniformRow } from "./uniform-fields";
import { EVER_ORDER, SENT_HERE } from "./uniform-order";
import { uniformSettings } from "./uniform-settings";
import { hasArea, isOrgOwner, isThunderAdmin } from "./org-admin";
import { hasFeature } from "./features";
import { easternDate } from "./time";

export { SIZES, duplicateNumbers, isMissing, jerseyName, type UniformRow } from "./uniform-fields";

type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const isRegistrant = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,40}$/.test(v);

// The newest vendor order (not cancelled) this player is on with the number and size they have now, for a query with
// team_players p and team_uniforms u (an order for a team they've left counts too). A player changed after an order isn't on it any more (they go in the next one).
const ORDER_OF = `select o.order_no, o.sent_at from uniform_vendor_sent s join uniform_vendor_sends o on o.id = s.send_id
  where ${SENT_HERE} and o.cancelled_at is null
    and s.number = u.number and s.size = u.size and (u.reorder_at is null or o.sent_at > u.reorder_at)
  order by o.sent_at desc, o.id desc limit 1`;

// The newest vendor order (not cancelled) this player went in at all, as lo: Needs a uniform then means a new one.
const LAST_ORDER = `select o.order_no, o.sent_at from uniform_vendor_sent s join uniform_vendor_sends o on o.id = s.send_id
  where ${SENT_HERE} and o.cancelled_at is null
  order by o.sent_at desc, o.id desc limit 1`;

// Locked: they have their uniform (on a vendor order, or a number with no new uniform ordered), unless unlocked since
// (an unlock lasts until Lock, or for an ordered player until their next order). Needs p, g, u and o (ORDER_OF).
const LOCKED = `((o.order_no is not null
    or (not (coalesce(g.uniform_needed, false) or u.needs_uniform_at is not null) and u.number is not null))
  and not (u.unlocked_at is not null and (o.sent_at is null or u.unlocked_at > o.sent_at)))`;

const LOCKED_MESSAGE = "Locked: they have their uniform. A team coach, Admin, Director of Programs or Owner can unlock it.";

async function lockState(q: Pick<Pool, "query">, teamId: string, registrantId: string) {
  const r = await q.query<{
    registered: boolean;
    added: string | null;
    locked: boolean;
    order_no: string | null;
    last_order_no: string | null;
    reorder_pending: boolean;
  }>(
    `select coalesce(g.uniform_needed, false) as registered, u.order_added_by as added, ${LOCKED} as locked, o.order_no,
            lo.order_no as last_order_no, coalesce(u.reorder_at > lo.sent_at, false) as reorder_pending
     from team_players p
     left join registrations g on g.registrant_id = p.registrant_id
     left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
     left join lateral (${ORDER_OF}) o on true
     left join lateral (${LAST_ORDER}) lo on true
     where p.team_id = $1 and p.registrant_id = $2`,
    [teamId, registrantId],
  );
  return r.rows[0] ?? null;
}

// Who can unlock a player's uniform info: the team's Head or Assistant Coach, a Thunder Admin, a Director of Programs
// or an Owner.
export async function canUnlockUniforms(q: Pick<Pool, "query">, viewer: SessionUser, teamId: string): Promise<boolean> {
  if (hasArea(viewer, "uniforms") || isThunderAdmin(viewer)) return true;
  if (!isId(teamId)) return false;
  const r = await q.query(
    "select 1 from team_staff where team_id = $1 and coach_id = $2 and role in ('HeadCoach', 'AsstCoach')",
    [teamId, viewer.coachId],
  );
  return r.rows.length > 0 || (await isOrgOwner(q, viewer.coachId, "thunder"));
}

// Unlock (unlock: true) a player's uniform info so it can be changed, or Lock it again. Who did it recorded.
export async function setUniformLock(
  deps: Deps,
  viewer: SessionUser,
  teamId: unknown,
  registrantId: unknown,
  unlock: unknown,
): Promise<Result<{ by: string; locked: boolean }>> {
  if (!isId(teamId) || !isRegistrant(registrantId)) return { ok: false, message: "That player isn't on this team." };
  return withTx(deps.pool, async (q) => {
    if (!(await canSeeRoster(q, viewer, teamId)))
      return { ok: false as const, message: "Only this team's staff can set uniforms." };
    if (unlock === true && !(await canUnlockUniforms(q, viewer, teamId)))
      return { ok: false as const, message: "Only a team coach, Admin, Director of Programs or Owner can unlock it." };
    await q.query("select pg_advisory_xact_lock(hashtext('uniform:' || $1))", [teamId]);
    if (!(await lockState(q, teamId, registrantId))) return { ok: false as const, message: "That player isn't on this team." };
    const by = `${viewer.firstName} ${viewer.lastName}`;
    await q.query(
      `insert into team_uniforms (team_id, registrant_id, updated_by, updated_at, unlocked_by, unlocked_at)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (team_id, registrant_id) do update set unlocked_by = excluded.unlocked_by, unlocked_at = excluded.unlocked_at`,
      [teamId, registrantId, by, deps.now(), unlock === true ? by : null, unlock === true ? deps.now() : null],
    );
    return { ok: true as const, by, locked: !!(await lockState(q, teamId, registrantId))?.locked };
  });
}

// The team's rostered players, by last name. Null when the viewer can't see this team.
export async function listUniforms(deps: Deps, viewer: SessionUser, teamId: string): Promise<UniformRow[] | null> {
  if (!isId(teamId) || !(await canSeeRoster(deps.pool, viewer, teamId))) return null;
  const r = await deps.pool.query<UniformRow>(
    `select p.registrant_id as "registrantId", p.first_name as "firstName", p.last_name as "lastName", p.grade,
            (coalesce(g.uniform_needed, false) or u.needs_uniform_at is not null) as ordered,
            (u.needs_uniform_at is not null
             or (coalesce(g.uniform_needed, false) and upper(trim(coalesce(g.raw->>'Uniform Needed?', ''))) = 'NO')) as late,
            coalesce(g.uniform_needed, false) as registered, u.needs_uniform_by as "neededBy", u.order_added_by as "addedBy",
            coalesce(case when u.parent_answer = 'yes' then u.parent_size end, g.uniform_size) as "askedSize", coalesce(case when u.parent_answer = 'yes' then
              case when exists (select 1 from team_uniforms x join team_players xp on xp.team_id = x.team_id and xp.registrant_id = x.registrant_id
                                 where x.team_id = p.team_id and x.registrant_id <> p.registrant_id and x.number = u.parent_number)
                   then u.parent_alt else u.parent_number end end, g.uniform_number) as "askedNumber",
            u.parent_number as "parentNumber", u.parent_alt as "parentAlt",
            u.parent_answer as "parentAnswer", u.parent_size as "parentSize", u.parent_by as "parentBy", u.parent_at as "parentAt",
            u.number, u.size, u.updated_by as "updatedBy", u.updated_at as "updatedAt", o.order_no as "orderNo",
            coalesce(${LOCKED}, false) as locked, u.unlocked_by as "unlockedBy",
            lo.order_no as "lastOrderNo", case when u.reorder_at > lo.sent_at then u.reorder_by end as "reorderBy",
            eo.order_no as "everOrderNo", to_char((eo.sent_at at time zone 'America/New_York')::date, 'YYYY-MM-DD') as "everOrderedOn",
            eo.number as "everNumber", eo.size as "everSize",
            (us.design_date is not null and (eo.sent_at is null or (eo.sent_at at time zone 'America/New_York')::date < us.design_date)) as "newDesign"
     from team_players p
     left join registrations g on g.registrant_id = p.registrant_id
     left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
     left join lateral (${ORDER_OF}) o on true
     left join lateral (${LAST_ORDER}) lo on true
     left join lateral (${EVER_ORDER}) eo on true
     left join uniform_settings us on us.org = 'thunder'
     where p.team_id = $1
     order by lower(p.last_name), lower(p.first_name)`,
    [teamId],
  );
  return r.rows;
}

// How many rostered players still need a number or size (for the flashing tab).
export async function uniformsMissing(deps: Deps, teamId: string): Promise<number> {
  const r = await deps.pool.query<{ n: number }>(
    `select count(*)::int as n from team_players p
     left join registrations g on g.registrant_id = p.registrant_id
     left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
     where p.team_id = $1 and (u.number is null or ((coalesce(g.uniform_needed, false) or u.needs_uniform_at is not null) and u.size is null))`,
    [teamId],
  );
  return r.rows[0].n;
}

// Sets one player's number and/or size (only the fields given; null clears). Any of the team's staff or a Director.
// Returns the team's duplicate numbers so the page can warn; a duplicate is allowed but flagged.
export async function saveUniform(
  deps: Deps,
  viewer: SessionUser,
  teamId: unknown,
  registrantId: unknown,
  changes: { number?: unknown; size?: unknown },
): Promise<Result<{ updatedBy: string; updatedAt: Date; duplicates: string[] }>> {
  if (!isId(teamId) || !isRegistrant(registrantId)) return { ok: false, message: "That player isn't on this team." };
  const patch: { number?: string | null; size?: string | null } = {};
  if ("number" in changes) {
    const n = typeof changes.number === "string" ? changes.number.trim() : changes.number;
    if (n !== null && n !== "" && !(typeof n === "string" && /^\d{1,2}$/.test(n)))
      return { ok: false, message: "A uniform number is 0 to 99." };
    // "07" is the same jersey as "7"; "0" and "00" are different jerseys.
    patch.number = n ? (n === "00" ? n : String(Number(n))) : null;
  }
  if ("size" in changes) {
    const s = changes.size;
    if (s !== null && s !== "" && !(typeof s === "string" && (SIZES as readonly string[]).includes(s)))
      return { ok: false, message: "Pick a size from the list." };
    // Only the sizes the organization offers (gear → Feature Settings → CourtUniforms).
    if (typeof s === "string" && s && !(await uniformSettings(deps.pool, "thunder")).sizes.includes(s))
      return { ok: false, message: `${s} isn't one of the sizes offered. Pick another, or add it in the gear → Feature Settings → CourtUniforms.` };
    patch.size = s ? (s as string) : null;
  }
  if (!("number" in patch) && !("size" in patch)) return { ok: false, message: "Nothing to save." };

  return withTx(deps.pool, async (q) => {
    if (!(await canSeeRoster(q, viewer, teamId)))
      return { ok: false as const, message: "Only this team's staff can set uniforms." };
    await q.query("select pg_advisory_xact_lock(hashtext('uniform:' || $1))", [teamId]);
    const on = await lockState(q, teamId, registrantId);
    if (!on) return { ok: false as const, message: "That player isn't on this team." };
    if (on.locked) return { ok: false as const, message: LOCKED_MESSAGE };
    const by = `${viewer.firstName} ${viewer.lastName}`;
    const at = deps.now();
    await q.query(
      `insert into team_uniforms (team_id, registrant_id, number, size, updated_by, updated_at) values ($1, $2, $3, $4, $5, $6)
       on conflict (team_id, registrant_id) do update set
         number = case when $7 then excluded.number else team_uniforms.number end,
         size = case when $8 then excluded.size else team_uniforms.size end,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [teamId, registrantId, patch.number ?? null, patch.size ?? null, by, at, "number" in patch, "size" in patch],
    );
    const d = await q.query<{ number: string }>(
      `select u.number from team_uniforms u join team_players p on p.team_id = u.team_id and p.registrant_id = u.registrant_id
       where u.team_id = $1 and u.number is not null group by u.number having count(*) > 1 order by u.number`,
      [teamId],
    );
    return { ok: true as const, updatedBy: by, updatedAt: at, duplicates: d.rows.map((x) => x.number) };
  });
}

export type UniformOrder = {
  teamId: string;
  team: string;
  registrantId: string;
  lastName: string;
  number: string | null;
  size: string | null;
  late: boolean; // ✱ added after registration (see UniformRow)
};

// Director only: every rostered player who needs a uniform (ordered, or ticked by their coach), by team (same order as the Teams page), then last name.
export async function listUniformOrders(deps: Deps, viewer: SessionUser): Promise<UniformOrder[]> {
  if (!hasArea(viewer, "uniforms")) throw new Error("Director only");
  const r = await deps.pool.query<UniformOrder>(
    `select t.id::text as "teamId", t.name as team, p.registrant_id as "registrantId", p.last_name as "lastName", u.number, u.size,
            (u.needs_uniform_at is not null
             or (coalesce(g.uniform_needed, false) and upper(trim(coalesce(g.raw->>'Uniform Needed?', ''))) = 'NO')) as late
     from team_players p
     join teams t on t.id = p.team_id
     left join registrations g on g.registrant_id = p.registrant_id
     left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
     where coalesce(g.uniform_needed, false) or u.needs_uniform_at is not null
     order by t.level = 'COMP' desc, t.gender, t.grade_sort, lower(t.name), lower(p.last_name), lower(p.first_name)`,
  );
  return r.rows;
}

// The team's staff (or a Director of Programs): tick "Needs a uniform" for a player whose family didn't order one at
// registration, or untick it. Once it's on the TeamSnap order only a Director of Programs can untick it.
export async function setNeedsUniform(
  deps: Deps,
  viewer: SessionUser,
  teamId: unknown,
  registrantId: unknown,
  on: unknown,
): Promise<Result<{ by: string }>> {
  if (!isId(teamId) || !isRegistrant(registrantId)) return { ok: false, message: "That player isn't on this team." };
  return withTx(deps.pool, async (q) => {
    if (!(await canSeeRoster(q, viewer, teamId)))
      return { ok: false as const, message: "Only this team's staff can set uniforms." };
    await q.query("select pg_advisory_xact_lock(hashtext('uniform:' || $1))", [teamId]);
    const p = { rows: [await lockState(q, teamId, registrantId)] };
    if (!p.rows[0]) return { ok: false as const, message: "That player isn't on this team." };
    // Already on a vendor order: Needs a uniform means a new one (outgrown, lost), in the next order. The size stays
    // as it was until changed; their number is the coach's.
    if (p.rows[0].last_order_no) {
      const by = `${viewer.firstName} ${viewer.lastName}`;
      await q.query(
        `insert into team_uniforms (team_id, registrant_id, updated_by, updated_at, reorder_by, reorder_at)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (team_id, registrant_id) do update set
           reorder_by = case when $7 then case when $8 then team_uniforms.reorder_by else excluded.reorder_by end end,
           reorder_at = case when $7 then case when $8 then team_uniforms.reorder_at else excluded.reorder_at end end,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        [teamId, registrantId, by, deps.now(), on === true ? by : null, on === true ? deps.now() : null, on === true, p.rows[0].reorder_pending],
      );
      return { ok: true as const, by };
    }
    if (p.rows[0].registered) return { ok: false as const, message: "Their family already ordered a uniform." };
    // Sent to the vendor: locked. A player who didn't order one can still be ticked (lost or outgrown) though their number is.
    if (p.rows[0].locked && p.rows[0].order_no) return { ok: false as const, message: LOCKED_MESSAGE };
    if (on !== true && p.rows[0].added && !hasArea(viewer, "uniforms"))
      return {
        ok: false as const,
        message: `It's already on the TeamSnap order (added by ${p.rows[0].added}). Ask the Director of Programs.`,
      };
    const by = `${viewer.firstName} ${viewer.lastName}`;
    const at = deps.now();
    if (on === true)
      await q.query(
        `insert into team_uniforms (team_id, registrant_id, updated_by, updated_at, needs_uniform_by, needs_uniform_at)
         values ($1, $2, $3, $4, $3, $4)
         on conflict (team_id, registrant_id) do update set
           needs_uniform_by = coalesce(team_uniforms.needs_uniform_by, excluded.needs_uniform_by),
           needs_uniform_at = coalesce(team_uniforms.needs_uniform_at, excluded.needs_uniform_at),
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        [teamId, registrantId, by, at],
      );
    else
      await q.query(
        `update team_uniforms set needs_uniform_by = null, needs_uniform_at = null, order_added_by = null, order_added_at = null,
                size = null, updated_by = $3, updated_at = $4
         where team_id = $1 and registrant_id = $2`,
        [teamId, registrantId, by, at],
      );
    return { ok: true as const, by };
  });
}

export type UniformRequest = {
  teamId: string;
  team: string;
  registrantId: string;
  firstName: string;
  lastName: string;
  number: string | null;
  size: string | null;
  neededBy: string;
  neededAt: Date;
};

// Directors of Programs (Home): players their coaches said need a uniform that aren't on the TeamSnap order yet, by team
// (Teams page order), then last name. Off the list once marked Added, or once the sheet shows them ordering one.
export async function uniformRequests(deps: Deps, viewer: SessionUser): Promise<UniformRequest[] | null> {
  if (!hasArea(viewer, "uniforms")) return null;
  const r = await deps.pool.query<UniformRequest>(
    `select t.id::text as "teamId", t.name as team, p.registrant_id as "registrantId", p.first_name as "firstName",
            p.last_name as "lastName", u.number, u.size, u.needs_uniform_by as "neededBy", u.needs_uniform_at as "neededAt"
     from team_uniforms u
     join team_players p on p.team_id = u.team_id and p.registrant_id = u.registrant_id
     join teams t on t.id = u.team_id
     left join registrations g on g.registrant_id = u.registrant_id
     where u.needs_uniform_at is not null and u.order_added_at is null and not coalesce(g.uniform_needed, false)
     order by t.level = 'COMP' desc, t.gender, t.grade_sort, lower(t.name), lower(p.last_name), lower(p.first_name)`,
  );
  return r.rows;
}

// Directors of Programs: this player's uniform is on the TeamSnap order now (they need a size first). Who did it is kept.
export async function markUniformAdded(deps: Deps, viewer: SessionUser, teamId: unknown, registrantId: unknown): Promise<Result> {
  if (!hasArea(viewer, "uniforms")) return { ok: false, message: "Only the Director of Programs can do this." };
  if (!isId(teamId) || !isRegistrant(registrantId)) return { ok: false, message: "That player isn't on this team." };
  return withTx(deps.pool, async (q) => {
    const u = await q.query<{ size: string | null }>(
      `select u.size from team_uniforms u join team_players p on p.team_id = u.team_id and p.registrant_id = u.registrant_id
       where u.team_id = $1 and u.registrant_id = $2 and u.needs_uniform_at is not null for update of u`,
      [teamId, registrantId],
    );
    if (!u.rows[0]) return { ok: false as const, message: "Their coach no longer says they need a uniform." };
    if (!u.rows[0].size)
      return { ok: false as const, message: "They need a size first (their coach sets it on the team's Uniforms tab)." };
    await q.query("update team_uniforms set order_added_by = $3, order_added_at = $4 where team_id = $1 and registrant_id = $2", [
      teamId,
      registrantId,
      `${viewer.firstName} ${viewer.lastName}`,
      deps.now(),
    ]);
    return { ok: true as const };
  });
}

// Players on a roster who haven't ordered since the New uniform design date (CourtUniforms, Dec 24), by team: their newest
// order in any Season is before it, or they never ordered. Not counted: a new uniform already on its way (ordered at
// registration, or Needs a uniform ticked). Null when no design date is set.
export async function newDesignByTeam(
  q: Pick<Pool, "query">,
): Promise<{ designDate: string; teams: { id: string; name: string; players: number }[] } | null> {
  const r = await q.query<{ design: string | null; id: string | null; name: string | null; players: number | null }>(
    `with s as (select to_char(design_date, 'YYYY-MM-DD') as design, design_date from uniform_settings where org = 'thunder' and design_date is not null)
     select s.design, x.id, x.name, x.players from s left join lateral (
       select t.id::text, t.name, t.grade_sort, count(*)::int as players
         from team_players p join teams t on t.id = p.team_id
         left join registrations g on g.registrant_id = p.registrant_id
         left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
         left join lateral (${EVER_ORDER}) eo on true
        where (eo.sent_at is null or (eo.sent_at at time zone 'America/New_York')::date < s.design_date)
          and not (coalesce(g.uniform_needed, false) and eo.sent_at is null)
          and not ((u.needs_uniform_at is not null or u.reorder_at is not null)
                   and (eo.sent_at is null or greatest(u.needs_uniform_at, u.reorder_at) > eo.sent_at))
        group by t.id, t.name, t.grade_sort
     ) x on true
     order by x.grade_sort, lower(x.name)`,
  );
  if (!r.rows.length) return null;
  return {
    designDate: r.rows[0].design!,
    teams: r.rows.flatMap((x) => (x.id ? [{ id: x.id, name: x.name!, players: x.players! }] : [])),
  };
}

// A parent's "Needs a uniform?" for their player on a team (CourtUniforms step 3, Earl, Dec 24), in My family: Yes with a
// size, or No. Only a parent on the player (their verified login's cell on the player's registration or tryout sign-up),
// while the team's Season hasn't ended. Yes asks for one the same way a coach's tick does (a new one after an order); No
// takes back only what this parent asked for (never a coach's tick, nor anything already on an order). Who and when are kept.
export async function answerUniform(
  deps: Deps,
  viewer: SessionUser,
  teamId: unknown,
  registrantId: unknown,
  needs: unknown,
  size: unknown,
  nums: { number?: unknown; alt?: unknown } = {},
): Promise<Result<{ by: string; number: string | null }>> {
  const NOT_YOURS = "That player isn't on this team.";
  if (!isId(teamId) || !isRegistrant(registrantId) || typeof needs !== "boolean") return { ok: false, message: NOT_YOURS };
  if (!(await hasFeatureUniforms(deps.pool))) return { ok: false, message: "Uniforms aren't set up for this organization." };
  let pick: string | null = null;
  if (needs) {
    if (typeof size !== "string" || !size) return { ok: false, message: "Pick a size." };
    if (!(await uniformSettings(deps.pool, "thunder")).sizes.includes(size)) return { ok: false, message: "Pick a size from the list." };
    pick = size;
  }
  // With Yes: the number they'd like, and an alternate in case it's taken on the team ("07" is 7; "0" and "00" differ).
  let want: string | null = null;
  let alt: string | null = null;
  if (needs) {
    const n = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const [a, b] = [n(nums.number), n(nums.alt)];
    if (!a || !b) return { ok: false, message: "Pick a number, and an alternate in case it's taken." };
    if (!/^\d{1,2}$/.test(a) || !/^\d{1,2}$/.test(b)) return { ok: false, message: "A uniform number is 0 to 99." };
    const norm = (x: string) => (x === "00" ? x : String(Number(x)));
    [want, alt] = [norm(a), norm(b)];
    if (want === alt) return { ok: false, message: "The alternate needs to be a different number." };
  }
  return withTx(deps.pool, async (q) => {
    const mine = await q.query(
      `select 1 from team_players p
         join season_players g on g.registrant_id = p.registrant_id
         join users u on u.coach_id = $3 and u.active and u.cell in (g.parent1_cell, g.parent2_cell)
              and u.email is not null and lower(trim(u.email)) = lower(trim(coalesce(u.verified_email, '')))
         join teams t on t.id = p.team_id
         left join player_programs pp on pp.id = t.program_id
        where p.team_id = $1 and p.registrant_id = $2 and (pp.ends_on is null or pp.ends_on >= $4::date)
        limit 1`,
      [teamId, registrantId, viewer.coachId, easternDate(deps.now())],
    );
    if (!mine.rows.length) return { ok: false as const, message: NOT_YOURS };
    await q.query("select pg_advisory_xact_lock(hashtext('uniform:' || $1))", [teamId]);
    const on = await lockState(q, teamId, registrantId);
    if (!on) return { ok: false as const, message: NOT_YOURS };
    if (on.registered && !on.last_order_no)
      return { ok: false as const, message: "You ordered a uniform at registration. To change it, ask your coach." };
    const by = `${viewer.firstName} ${viewer.lastName}`;
    const at = deps.now();
    const cur = (
      await q.query<{ needs_by: string | null; added: string | null; reorder_by: string | null }>(
        "select needs_uniform_by as needs_by, order_added_by as added, reorder_by from team_uniforms where team_id = $1 and registrant_id = $2",
        [teamId, registrantId],
      )
    ).rows[0];
    let got: string | null = null;
    if (needs) {
      // Their size goes on the uniform too while it can still change (not locked, not on an order yet).
      const setSize = !on.locked && !cur?.added;
      if (on.last_order_no)
        // Already ordered once: a new one, in the next order (unless one is already asked for).
        await q.query(
          `insert into team_uniforms (team_id, registrant_id, updated_by, updated_at, reorder_by, reorder_at, size)
           values ($1, $2, $3, $4, $3, $4, $5)
           on conflict (team_id, registrant_id) do update set
             reorder_by = case when $6 then team_uniforms.reorder_by else excluded.reorder_by end,
             reorder_at = case when $6 then team_uniforms.reorder_at else excluded.reorder_at end,
             size = case when $7 then excluded.size else team_uniforms.size end,
             updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
          [teamId, registrantId, by, at, pick, on.reorder_pending, setSize],
        );
      else
        await q.query(
          `insert into team_uniforms (team_id, registrant_id, updated_by, updated_at, needs_uniform_by, needs_uniform_at, size)
           values ($1, $2, $3, $4, $3, $4, $5)
           on conflict (team_id, registrant_id) do update set
             needs_uniform_by = coalesce(team_uniforms.needs_uniform_by, excluded.needs_uniform_by),
             needs_uniform_at = coalesce(team_uniforms.needs_uniform_at, excluded.needs_uniform_at),
             size = case when $6 then excluded.size else team_uniforms.size end,
             updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
          [teamId, registrantId, by, at, pick, setSize],
        );
      // No number yet on this team (and it can still change): the one they asked for, or the alternate if it's taken.
      if (setSize) {
        const taken = new Set(
          (
            await q.query<{ number: string }>(
              `select u.number from team_uniforms u join team_players p on p.team_id = u.team_id and p.registrant_id = u.registrant_id
                where u.team_id = $1 and u.registrant_id <> $2 and u.number is not null`,
              [teamId, registrantId],
            )
          ).rows.map((x) => x.number),
        );
        const free = [want!, alt!].find((x) => !taken.has(x));
        if (free)
          got = (
            await q.query<{ number: string | null }>(
              "update team_uniforms set number = coalesce(number, $3) where team_id = $1 and registrant_id = $2 returning number",
              [teamId, registrantId, free],
            )
          ).rows[0]?.number ?? null;
      }
    } else if (cur) {
      // No: take back only this parent's own ask that isn't on an order yet.
      if (cur.needs_by === by && !on.last_order_no) {
        if (cur.added) return { ok: false as const, message: `It's already on the order (added by ${cur.added}). Ask the Director of Programs.` };
        await q.query(
          `update team_uniforms set needs_uniform_by = null, needs_uniform_at = null, size = null, updated_by = $3, updated_at = $4
            where team_id = $1 and registrant_id = $2`,
          [teamId, registrantId, by, at],
        );
      } else if (cur.reorder_by === by && on.reorder_pending)
        await q.query(
          "update team_uniforms set reorder_by = null, reorder_at = null, updated_by = $3, updated_at = $4 where team_id = $1 and registrant_id = $2",
          [teamId, registrantId, by, at],
        );
    }
    await q.query(
      `insert into team_uniforms (team_id, registrant_id, updated_by, updated_at, parent_answer, parent_size, parent_by, parent_at, parent_number, parent_alt)
       values ($1, $2, $3, $4, $5, $6, $3, $4, $7, $8)
       on conflict (team_id, registrant_id) do update set
         parent_answer = excluded.parent_answer, parent_size = excluded.parent_size, parent_by = excluded.parent_by, parent_at = excluded.parent_at,
         parent_number = excluded.parent_number, parent_alt = excluded.parent_alt`,
      [teamId, registrantId, by, at, needs ? "yes" : "no", pick, want, alt],
    );
    return { ok: true as const, by, number: got };
  });
}

async function hasFeatureUniforms(q: Pick<Pool, "query">) {
  return hasFeature(q, "thunder", "uniforms");
}
