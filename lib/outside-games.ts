// Other league games, the CourtGames feature (SPEC.md section 14; Earl, Dec 6): an organization with CourtGames that an
// officials group accepted in CourtSync
// (Fort Oglethorpe Recreation, whose other teams play in another league; an organization made just for this) enters
// those games one at a time, for that group's officials. They show on the group's Games to officiate board with the
// League's games (officiated_games, key 'x<id>'), tagged with the league's name: accept, Can't, availability, conflicts.
// At one of its gyms (and court), never on top of a League game there, or a place typed in. Who: the organization's
// Owners and Admins, and its Directors of Teams, Facilities, Registration or Scheduling. Checked here, on the server.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { orgHasArea } from "./org-admin";
import { NO_FEATURE, hasFeature } from "./features";
import { askOfficialsGroup, groupsToAsk, type GroupAsk } from "./officiating";
import { withTx, type Queryable } from "./sql";
import { TZ, zonedTime } from "./time";

type Q = Pick<Queryable, "query">;
type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

export const mayEnter = (q: Q, viewer: SessionUser, org: string) => orgHasArea(q, viewer.coachId, org, "teams", "facilities", "programs", "scheduling");

// The officials groups that accepted this organization in CourtSync.
export async function officialsGroupsFor(q: Q, org: string): Promise<{ slug: string; name: string }[]> {
  const r = await q.query<{ slug: string; name: string }>(
    `select o.slug, o.name from officiating_partnerships p join organizations o on o.slug = p.officials_org
      where p.for_org = $1 and p.status = 'approved' order by o.name`,
    [org],
  );
  return r.rows;
}

// "REC game", as the board names these games ("5th Grade COMP" for games entered with a grade, before 260).
const ORD = (g: number) => (g === -1 ? "Pre-K" : g === 0 ? "K" : g === 1 ? "1st" : g === 2 ? "2nd" : g === 3 ? "3rd" : `${g}th`);
export const gameName = (grade: number | null, level: string | null) => (grade != null && level ? `${ORD(grade)} Grade ${level}` : level ? `${level} game` : "Game");
export const GAME_MINUTES = 55; // as the League's games, so courts line up

export type OutsideGame = {
  id: string;
  name: string; // "5th Grade COMP"
  start: string; // ISO
  place: string; // "Gym · Court"
  refs: number;
  minutes: number; // its length
  group: string;
  officials: { position: number; name: string; answer: "yes" | "no" | null }[];
  addedBy: string;
  started: boolean;
};
export type OutsideCard = {
  canEdit: boolean;
  groups: { slug: string; name: string }[];
  asks: GroupAsk[]; // every officials group, and where things stand with each (ask one here)
  gyms: { id: string; name: string; courts: { id: string; name: string }[] }[];
  games: OutsideGame[]; // the past 7 days and coming, soonest first
};

// The card: null for anyone who can't see it, or an organization without CourtGames.
export async function outsideCard(deps: Deps, viewer: SessionUser, org: string): Promise<OutsideCard | null> {
  if (!(await hasFeature(deps.pool, org, "games")) || !(await mayEnter(deps.pool, viewer, org))) return null;
  const now = deps.now();
  const [groups, asks, gyms, games] = await Promise.all([
    officialsGroupsFor(deps.pool, org),
    groupsToAsk(deps.pool, org),
    deps.pool.query<{ id: string; name: string; courts: { id: string; name: string }[] }>(
      `select g.id::text, g.name, coalesce((select json_agg(json_build_object('id', c.id::text, 'name', c.name) order by c.name)
                                              from courts c where c.gym_id = g.id and c.name !~* '^goal'), '[]') as courts
         from gyms g where g.org = $1 and g.active order by lower(g.name)`,
      [org],
    ),
    deps.pool.query<{
      id: string; grade: number | null; officials_n: number; level: string | null; minutes: number; starts_at: Date; place: string; group: string; added_by: string;
      officials: { position: number; name: string; answer: "yes" | "no" | null }[];
    }>(
      `select x.id::text, x.grade, x.officials as officials_n, x.level, x.minutes, x.starts_at, o.name as group, x.added_by, g.name || coalesce(' · ' || c.name, '') as place,
              coalesce((select json_agg(json_build_object('position', go.position, 'name', u.first_name || ' ' || u.last_name, 'answer', go.response) order by go.position)
                          from game_officials go join users u on u.coach_id = go.coach_id where go.outside_game_id = x.id), '[]') as officials
         from outside_games x join organizations o on o.slug = x.officials_org
         join gyms g on g.id = x.gym_id left join courts c on c.id = x.court_id
        where x.org = $1 and x.starts_at > $2::timestamptz - interval '7 days'
        order by x.starts_at, x.id`,
      [org, now],
    ),
  ]);
  return {
    canEdit: !viewer.actingBy,
    groups,
    asks,
    gyms: gyms.rows,
    games: games.rows.map((x) => ({
      id: x.id,
      name: gameName(x.grade, x.level),
      start: x.starts_at.toISOString(),
      place: x.place,
      refs: x.officials_n,
      minutes: x.minutes,
      group: x.group,
      officials: x.officials,
      addedBy: x.added_by,
      started: x.starts_at.getTime() <= now.getTime(),
    })),
  };
}

export type OutsideInput = {
  officialsOrg: unknown;
  courtKey: unknown; // "<gym id>-<court id>", or "<gym id>-gym" for a gym with no courts set
  date: unknown; // YYYY-MM-DD
  time: unknown; // HH:MM, Eastern
  officials: unknown; // how many officials it takes: 1 to 3 (Earl, Dec 6: instead of its grade; Dec 9: up to 3)
  level?: unknown; // REC or COMP, or none (Earl, Dec 6: not needed)
  minutes?: unknown; // the game's length (30–120; default 55)
};

export async function addOutsideGame(deps: Deps, viewer: SessionUser, org: unknown, input: OutsideInput): Promise<Result<{ id: string }>> {
  const r = await addOutsideGames(deps, viewer, org, { ...input, games: [{ time: input.time, officials: input.officials, level: input.level, minutes: input.minutes }] });
  return r.ok ? { ok: true, id: r.ids[0] } : r;
}

// Bulk add (Earl, Dec 6): one court and date, many games (each its own start, grade and level), all saved or none.
// Each is checked as one game is, and against the others in the list (a court holds one game at a time).
export const MAX_BULK = 30;
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export type BulkInput = { officialsOrg: unknown; courtKey: unknown; date: unknown; games: unknown };
export async function addOutsideGames(deps: Deps, viewer: SessionUser, org: unknown, input: BulkInput): Promise<Result<{ ids: string[] }>> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (typeof org !== "string" || !(await mayEnter(deps.pool, viewer, org))) return { ok: false, message: "Only this organization's Owners, Admins and Directors can add games." };
  if (!(await hasFeature(deps.pool, org, "games"))) return { ok: false, message: NO_FEATURE };
  const officialsOrg = String(input.officialsOrg ?? "");
  if (!(await officialsGroupsFor(deps.pool, org)).some((g) => g.slug === officialsOrg))
    return { ok: false, message: "Pick an officials group that accepted your organization in CourtSync." };
  const ck = /^(\d{1,18})-(\d{1,18}|gym)$/.exec(String(input.courtKey ?? ""));
  if (!ck) return { ok: false, message: "Pick a court." };
  const [gymId, courtId] = [ck[1], ck[2] === "gym" ? null : ck[2]];
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(input.date ?? ""));
  if (!d) return { ok: false, message: "Pick the date." };
  if (!Array.isArray(input.games) || !input.games.length) return { ok: false, message: "Add at least one game." };
  if (input.games.length > MAX_BULK) return { ok: false, message: `Up to ${MAX_BULK} games at a time.` };
  const games: { starts: Date; minutes: number; officials: 1 | 2 | 3; level: "REC" | "COMP" | null; label: string }[] = [];
  for (const [i, raw] of input.games.entries()) {
    const x = (raw ?? {}) as { time?: unknown; minutes?: unknown; officials?: unknown; level?: unknown };
    // Named by its start in a list ("The 10:00 AM game: …"), as the lines make games the person didn't number.
    const n = input.games.length > 1 ? `The ${/^\d{1,2}:\d{2}$/.test(String(x.time)) ? clock(String(x.time)) : `#${i + 1}`} game: ` : "";
    const t = /^(\d{1,2}):(\d{2})$/.exec(String(x.time ?? ""));
    if (!t || Number(t[1]) > 23 || Number(t[2]) > 59) return { ok: false, message: `${n}Pick the${n ? "" : " date and"} start time.` };
    const starts = zonedTime(Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]), Number(t[2]), TZ);
    if (Number.isNaN(starts.getTime())) return { ok: false, message: "Pick the date and start time." };
    if (starts.getTime() <= deps.now().getTime()) return { ok: false, message: `${n}That time has passed.` };
    const officials = Number(x.officials);
    if (officials !== 1 && officials !== 2 && officials !== 3) return { ok: false, message: `${n}Pick 1 to 3 officials.` };
    const level = x.level == null || x.level === "" ? null : x.level;
    if (level !== null && level !== "REC" && level !== "COMP") return { ok: false, message: `${n}Pick REC or COMP.` };
    const minutes = x.minutes == null || x.minutes === "" ? GAME_MINUTES : Number(x.minutes);
    if (!Number.isInteger(minutes) || minutes < 30 || minutes > 120) return { ok: false, message: `${n}Pick a game length of 30 to 120 minutes.` };
    games.push({ starts, minutes, officials, level, label: n });
  }
  return withTx(deps.pool, async (q) => {
    const g = await q.query<{ courts: number }>(
      "select (select count(*)::int from courts c where c.gym_id = g.id and c.name !~* '^goal') as courts from gyms g where g.id = $1 and g.org = $2 and g.active",
      [gymId, org],
    );
    if (!g.rows[0]) return { ok: false as const, message: "Pick a court in one of your gyms." };
    if (courtId ? !(await q.query("select 1 from courts where id = $1 and gym_id = $2", [courtId, gymId])).rowCount : g.rows[0].courts > 0)
      return { ok: false as const, message: "Pick a court in one of your gyms." };
    // The gym's courts are shared with the League: one game at a time on a court.
    await q.query("select pg_advisory_xact_lock(hashtext('outside-gym:' || $1))", [gymId]);
    const ids: string[] = [];
    for (const x of games) {
      // Checked after the earlier ones in the list are in, so two in the list can't overlap either.
      const clash = await gymClash(q, gymId, courtId, x.starts, x.minutes);
      if (clash) throw new Bulk(`${x.label}That court is taken then: ${clash}. Nothing was saved.`);
      const r = await q.query<{ id: string }>(
        `insert into outside_games (org, officials_org, officials, level, starts_at, minutes, gym_id, court_id, added_by, added_by_id, added_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id::text`,
        [org, officialsOrg, x.officials, x.level, x.starts, x.minutes, gymId, courtId, `${viewer.firstName} ${viewer.lastName}`, viewer.coachId, deps.now()],
      );
      ids.push(r.rows[0].id);
    }
    return { ok: true as const, ids };
  }).catch((e) => {
    if (e instanceof Bulk) return { ok: false as const, message: games.length > 1 ? e.message : e.message.replace(" Nothing was saved.", "") };
    throw e;
  });
}
// Undoes the whole list (the transaction rolls back) when one of its games can't go in.
class Bulk extends Error {}

// A League game or another other-league game on the same court (or anywhere in the gym, for the whole gym) that overlaps.
export async function gymClash(q: Q, gymId: string, courtId: string | null, starts: Date, minutes: number, except: string | null = null): Promise<string | null> {
  const ends = new Date(starts.getTime() + minutes * 60_000);
  const league = await q.query<{ label: string }>(
    `select to_char((m.day + m.starts), 'FMHH12:MI AM') || ' ' || coalesce(ta.name, 'TBD') || ' vs ' || coalesce(tb.name, 'TBD') || ' (Scenic City League)' as label
       from scenic_matchups m join scenic_programs p on p.id = m.program_id left join game_days gd on gd.day = m.day
       left join scenic_teams ta on ta.id = m.team_a left join scenic_teams tb on tb.id = m.team_b
      where m.court_key like 'o' || $1 || '-%' and m.starts is not null
        and ($2::text is null or split_part(substr(m.court_key, 2), '-', 2) in ($2, 'gym'))
        and (m.day + m.starts) at time zone 'America/New_York' < $4
        and $3 < (m.day + m.starts) at time zone 'America/New_York' + make_interval(mins => coalesce(gd.minutes_override, p.game_minutes, 55))
      order by m.starts limit 1`,
    [gymId, courtId, starts, ends],
  );
  if (league.rows[0]) return league.rows[0].label;
  const other = await q.query<{ label: string }>(
    `select to_char(x.starts_at at time zone 'America/New_York', 'FMHH12:MI AM') || ' another game you entered' as label
       from outside_games x
      where x.gym_id = $1 and ($2::bigint is null or x.court_id is null or x.court_id = $2::bigint)
        and x.starts_at < $4 and $3 < x.starts_at + make_interval(mins => x.minutes) and ($5::bigint is null or x.id <> $5::bigint)
      order by x.starts_at limit 1`,
    [gymId, courtId, starts, ends, except],
  );
  return other.rows[0]?.label ?? null;
}

// Take one off (its officials come off with it). Not once it has started.
export async function removeOutsideGame(deps: Deps, viewer: SessionUser, id: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(id)) return { ok: false, message: "That game wasn't found." };
  return withTx(deps.pool, async (q) => {
    const g = (await q.query<{ org: string; starts_at: Date }>("select org, starts_at from outside_games where id = $1 for update", [id])).rows[0];
    if (!g || !(await mayEnter(q, viewer, g.org))) return { ok: false as const, message: "That game wasn't found." };
    if (g.starts_at.getTime() <= deps.now().getTime()) return { ok: false as const, message: "That game has started; it stays." };
    await q.query("delete from outside_games where id = $1", [id]);
    return { ok: true as const };
  });
}

// Ask an officials group to officiate the organization's other league games (it accepts in its CourtSync card).
export async function askGroup(deps: Deps, viewer: SessionUser, org: unknown, officialsOrg: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (typeof org !== "string" || !(await mayEnter(deps.pool, viewer, org))) return { ok: false, message: "Only this organization's Owners, Admins and Directors can ask." };
  if (!(await hasFeature(deps.pool, org, "games"))) return { ok: false, message: NO_FEATURE };
  return askOfficialsGroup(deps, viewer, org, officialsOrg);
}
