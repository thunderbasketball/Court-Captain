// Coach check-in on Game Days (SPEC.md section 13; Earl, Nov 30): a team's Head or Assistant Coach taps Check in on
// their phone and gets a 4-digit code that lasts 60 seconds. Every gate (an organization's gate staff, at any of its
// gyms) sees every coach with an active code, so a coach may come early to watch other games, plus the coaches who play
// at its gyms today, in the order they arrived; they look at the code on the coach's phone and tap ✓ only when it
// matches (a different code: not that coach), then hand over an armband. ✓ checks the coach in for every game of theirs
// that day, at any gym, with who did it, when and which gate, and uses up the code. Gate staff: an organization's Admins
// (Owners too), its Gate Staff and Directors of Events; a Center's Gate Staff and Director at that Center's gym. Never while viewing as someone. Checked here, on the server.
import { randomInt } from "node:crypto";
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { withTx } from "./sql";
import { orgHasArea } from "./org-admin";
import { centerGymsFor } from "./centers";
import { isOrgSlug, type OrgSlug } from "./orgs";
import { gradeRange } from "./scenic-teams";
import { easternDate } from "./time";

type Deps = { pool: Pool; now: () => Date };
export const CODE_SECONDS = 60; // a code lasts a minute: then the coach taps Check in again for a new one
const live = (codeAt: Date | null, now: Date) => !!codeAt && now.getTime() - codeAt.getTime() < CODE_SECONDS * 1000;

// Every League team's coaches: its Head Coach and Assistant Coaches, wherever the team is kept (a League team, an
// organization's team or a Thunder team).
export const COACHES_SQL = `
  select st.id as team, st.coach_id as coach, 'HeadCoach' as role from scenic_teams st where st.coach_id is not null
  union select s.team_id, s.coach_id, 'AsstCoach' from scenic_team_staff s where s.coach_id is not null and s.role in ('AsstCoach', 'AsstCoach2')
  union select st.id, c.coach_id, c.role from scenic_teams st join org_team_coaches c on c.team_id = st.org_team_id where c.role in ('HeadCoach', 'AsstCoach')
  union select st.id, s.coach_id, s.role from scenic_teams st join team_staff s on s.team_id = st.thunder_team_id where s.role in ('HeadCoach', 'AsstCoach')`;

// Who confirms a League team's games (lib/game-confirm): its coaches and its Team Manager, wherever the team is kept.
export const CONFIRMERS_SQL = `${COACHES_SQL}
  union select s.team_id, s.coach_id, 'Manager' from scenic_team_staff s where s.coach_id is not null and s.role = 'Manager'
  union select st.id, c.coach_id, c.role from scenic_teams st join org_team_coaches c on c.team_id = st.org_team_id where c.role = 'Manager'
  union select st.id, s.coach_id, s.role from scenic_teams st join team_staff s on s.team_id = st.thunder_team_id where s.role = 'Manager'`;

// Where a game is played: its gym (key 'p<id>' a partner's, 'o<id>' an organization's), court and host.
const PLACE = `left join lateral (
    select 'p' || g.id as gym_key, g.name as gym, c.name as court, g.partner_id, null::text as host_org
      from partner_courts c join partner_gyms g on g.id = c.gym_id
     where m.court_key ~ '^[0-9]+$' and c.id = m.court_key::bigint
    union all
    select 'o' || g.id, g.name, coalesce(c.name, 'Main'), null, g.org
      from gyms g left join courts c on c.id::text = split_part(substr(m.court_key, 2), '-', 2)
     where m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)
  ) pl on true`;

export type CheckinGame = {
  matchupId: string;
  teamId: string;
  team: string;
  division: string; // "Boys 4th–5th"
  level: string; // REC or COMP
  grade: number; // the team's grade (0 = K)
  sortKey: string; // division (Boys, Girls, Coed; youngest first), level (COMP first), grade, team
  role: "HeadCoach" | "AsstCoach";
  starts: string; // "HH:MM" Eastern
  gymKey: string;
  gym: string;
  court: string | null;
  home: string;
  away: string;
  partnerId: string | null;
  hostOrg: string | null;
  checkedInAt: string | null;
  checkedInBy: string | null;
  checkedGate: string | null; // the organization whose gate checked them in
};

// A coach's games today (Eastern): published League games, placed, of the teams they're Head or Assistant Coach of.
export async function coachGamesToday(q: Pick<Pool, "query">, coachId: string, now: Date): Promise<CheckinGame[]> {
  return (await gamesToday(q, [coachId], now)).get(coachId) ?? [];
}

// The same for many coaches in one query (the gate's list, refreshed every 5 seconds on Game Days: one query, not one
// per coach; Dec 10). Coach id → their games.
async function gamesToday(q: Pick<Pool, "query">, coachIds: string[], now: Date): Promise<Map<string, CheckinGame[]>> {
  const out = new Map<string, CheckinGame[]>();
  if (!coachIds.length) return out;
  const r = await q.query<{
    coach_id: string;
    matchup_id: string; team_id: string; team: string; gender: string; low: number; high: number; level: string; grade: number; role: "HeadCoach" | "AsstCoach"; starts: string; gym_key: string; gym: string; court: string | null;
    home: string; away: string; partner_id: string | null; host_org: string | null; checked_in_at: Date | null; checked_in_by: string | null; gate_org: string | null;
  }>(
    `with k as (${COACHES_SQL})
     select distinct on (k.coach, m.id, k.team) k.coach as coach_id, m.id::text as matchup_id, k.team::text as team_id, st.name as team, d.gender, d.grade_low as low, d.grade_high as high, st.level, st.grade, k.role, to_char(m.starts, 'HH24:MI') as starts,
            pl.gym_key, pl.gym, pl.court, pl.partner_id::text, pl.host_org,
            case when coalesce(m.home_side, 'a') = 'a' then ta.name else coalesce(tb.name, 'TBD') end as home,
            case when coalesce(m.home_side, 'a') = 'a' then coalesce(tb.name, 'TBD') else ta.name end as away,
            ci.checked_in_at, ci.checked_in_by, ci.gate_org
       from scenic_matchups m
       join scenic_programs p on p.id = m.program_id and p.kind = 'League'
       join k on k.coach = any($1::text[]) and k.team in (m.team_a, m.team_b)
       join scenic_teams st on st.id = k.team
       join scenic_teams ta on ta.id = m.team_a left join scenic_teams tb on tb.id = m.team_b
       join scenic_divisions d on d.id = m.division_id
       ${PLACE}
       left join coach_checkins ci on ci.matchup_id = m.id and ci.coach_id = k.coach
      where m.day = $2::date and m.starts is not null and pl.gym_key is not null
        and scenic_game_published(m.program_id, m.day, m.team_a)
      order by k.coach, m.id, k.team, k.role = 'HeadCoach' desc`,
    [coachIds, easternDate(now)],
  );
  for (const x of r.rows) {
    const g: CheckinGame = {
      matchupId: x.matchup_id,
      teamId: x.team_id,
      team: x.team,
      division: `${x.gender} ${gradeRange(x.low, x.high)}`,
      level: x.level,
      grade: x.grade,
      sortKey: [["Boys", "Girls", "Coed"].indexOf(x.gender), String(x.low).padStart(2, "0"), x.level === "COMP" ? 0 : 1, String(x.grade).padStart(2, "0"), x.team.toLowerCase()].join("|"),
      role: x.role,
      starts: x.starts,
      gymKey: x.gym_key,
      gym: x.gym,
      court: x.court,
      home: x.home,
      away: x.away,
      partnerId: x.partner_id,
      hostOrg: x.host_org,
      checkedInAt: x.checked_in_at?.toISOString() ?? null,
      checkedInBy: x.checked_in_by,
      checkedGate: x.gate_org,
    };
    const list = out.get(x.coach_id);
    if (list) list.push(g);
    else out.set(x.coach_id, [g]);
  }
  for (const list of out.values()) list.sort((a, b) => a.starts.localeCompare(b.starts) || a.gym.localeCompare(b.gym));
  return out;
}

// `code`: null before Check in, once it has expired (60 seconds), and once the gate has confirmed it (used up; `used`
// then). `expiresAt`: when the code shown stops working.
export type MyCheckin = { code: string | null; requestedAt: string | null; expiresAt: string | null; used: boolean; games: CheckinGame[] };

// The coach's check-in today: their code once they've tapped Check in, and their games (each checked in by the gate or
// not). Null on a day they don't coach.
export async function myCheckin(q: Pick<Pool, "query">, viewer: SessionUser, now: Date): Promise<MyCheckin | null> {
  const games = await coachGamesToday(q, viewer.coachId, now);
  if (!games.length) return null;
  const a = (
    await q.query<{ code: string; requested_at: Date; used_at: Date | null; code_at: Date | null }>(
      "select code, requested_at, used_at, code_at from coach_arrivals where coach_id = $1 and day = $2::date",
      [viewer.coachId, easternDate(now)],
    )
  ).rows[0];
  const shown = !!a && !a.used_at && live(a.code_at, now);
  return {
    code: shown ? a.code : null,
    requestedAt: a?.requested_at.toISOString() ?? null,
    expiresAt: shown ? new Date(a.code_at!.getTime() + CODE_SECONDS * 1000).toISOString() : null,
    used: !!a?.used_at,
    games,
  };
}

type Result = { ok: true } | { ok: false; message: string };

// Check in: a 4-digit code that lasts 60 seconds (tapping again while it lasts shows the same one; after, a new one).
// Once the gate has used it, a new one only while a game of theirs today isn't checked in yet (another gym). The first
// tap of the day is when they arrived (the gate's order).
export async function requestCheckin(deps: Deps, viewer: SessionUser): Promise<({ ok: true } & MyCheckin) | { ok: false; message: string }> {
  if (viewer.actingBy) return { ok: false, message: "View only: only the coach checks themselves in." };
  const now = deps.now();
  const games = await coachGamesToday(deps.pool, viewer.coachId, now);
  if (!games.length) return { ok: false, message: "You don't coach a game today." };
  const code = String(randomInt(0, 10_000)).padStart(4, "0");
  await deps.pool.query(
    `insert into coach_arrivals (coach_id, day, code, requested_at, code_at) values ($1, $2::date, $3, $4, $4)
     on conflict (coach_id, day) do update set code = excluded.code, code_at = excluded.code_at, used_at = null
       where $5 and (coach_arrivals.used_at is not null or coach_arrivals.code_at is null or coach_arrivals.code_at <= $4 - make_interval(secs => $6))`,
    [viewer.coachId, easternDate(now), code, now, games.some((g) => !g.checkedInAt), CODE_SECONDS],
  );
  const mine = await myCheckin(deps.pool, viewer, now);
  return mine ? { ok: true, ...mine } : { ok: false, message: "You don't coach a game today." };
}

// Where this person checks coaches in for this organization: every gym ("all": its Gate Staff, Directors of Events,
// Admins), the gyms of their Center (a Center's Gate Staff or Director, ids), or nowhere (null).
export async function gateGyms(q: Pick<Pool, "query">, viewer: SessionUser, org: OrgSlug): Promise<"all" | string[] | null> {
  if (await orgHasArea(q, viewer.coachId, org, "gate", "facilities")) return "all";
  const gyms = await centerGymsFor(q, viewer.coachId, org, "gate");
  return gyms.length ? gyms : null;
}

export type GateCoach = {
  coachId: string;
  name: string;
  code: string | null; // null once the gate has used it, or expired (`expired`)
  expired: boolean; // their last code ran out: they tap Check in again
  arrivedAt: string;
  games: CheckinGame[]; // their games today at this organization's gyms
  checkedInAt: string | null; // the first of those games' check-in (null: not yet)
  checkedInBy: string | null;
};

// The gate's list: today's coaches who tapped Check in and have a game at this organization's gyms, in the order they
// arrived, each with their code. Null for anyone who isn't its gate staff.
export async function gateList(q: Pick<Pool, "query">, viewer: SessionUser, org: string, now: Date): Promise<GateCoach[] | null> {
  const where = !isOrgSlug(org) || viewer.actingBy ? null : await gateGyms(q, viewer, org);
  if (!where) return null;
  const a = await q.query<{ coach_id: string; name: string; code: string; requested_at: Date; used_at: Date | null; code_at: Date | null }>(
    `select a.coach_id, u.first_name || ' ' || u.last_name as name, a.code, a.requested_at, a.used_at, a.code_at
       from coach_arrivals a join users u on u.coach_id = a.coach_id
      where a.day = $1::date order by a.requested_at`,
    [easternDate(now)],
  );
  // Waiting: every coach with an active code, at every gate (a coach may come early to watch other games, at any gym).
  // An expired code is never shown: the coach drops off until they tap Check in again. Checked in: those who play at
  // its gyms today or were checked in at its gate.
  const out: GateCoach[] = [];
  const all = await gamesToday(q, [...new Set(a.rows.map((x) => x.coach_id))], now);
  for (const x of a.rows) {
    const games = all.get(x.coach_id) ?? [];
    const allIn = games.every((g) => g.checkedInAt);
    const active = !x.used_at && !allIn && live(x.code_at, now);
    const here = games.some((g) => (where === "all" ? g.hostOrg === org : where.includes(g.gymKey.slice(1)) && g.gymKey.startsWith("o")) || g.checkedGate === org);
    if (!games.length || (!active && !(allIn && here))) continue;
    const first = games.filter((g) => g.checkedInAt).sort((m, n) => m.checkedInAt!.localeCompare(n.checkedInAt!))[0];
    out.push({
      coachId: x.coach_id,
      name: x.name,
      code: active ? x.code : null, // used up, all in, or expired: never shown
      expired: !x.used_at && !allIn && !live(x.code_at, now),
      arrivedAt: x.requested_at.toISOString(),
      games,
      checkedInAt: allIn ? (first?.checkedInAt ?? null) : null,
      checkedInBy: first?.checkedInBy ?? null,
    });
  }
  return out;
}

// ✓ at the gate: the codes matched. Checks the coach in for every game of theirs today, at any gym (the first check-in
// of each kept), and uses up the code.
export async function confirmCheckin(deps: Deps, viewer: SessionUser, org: unknown, coachId: unknown): Promise<Result> {
  if (typeof org !== "string" || !isOrgSlug(org) || typeof coachId !== "string" || !/^\d{7}$/.test(coachId)) return { ok: false, message: "That coach wasn't found." };
  if (viewer.actingBy) return { ok: false, message: "View only: stop viewing as someone to check coaches in." };
  if (!(await gateGyms(deps.pool, viewer, org))) return { ok: false, message: "Only this organization's gate staff check coaches in." };
  const now = deps.now();
  return withTx(deps.pool, async (q) => {
    const arrived = await q.query<{ used_at: Date | null; code_at: Date | null }>("select used_at, code_at from coach_arrivals where coach_id = $1 and day = $2::date for update", [
      coachId,
      easternDate(now),
    ]);
    if (!arrived.rowCount) return { ok: false as const, message: "That coach hasn't tapped Check in today." };
    const games = await coachGamesToday(q, coachId, now);
    if (!games.length) return { ok: false as const, message: "That coach has no game today." };
    if (games.every((g) => g.checkedInAt)) return { ok: true as const }; // already in
    if (arrived.rows[0].used_at) return { ok: false as const, message: "That code was already used. Ask the coach to tap Check in again for a new one." };
    if (!live(arrived.rows[0].code_at, now)) return { ok: false as const, message: "That code expired. Ask the coach to tap Check in again for a new one." };
    for (const g of games)
      await q.query(
        `insert into coach_checkins (matchup_id, team_id, coach_id, role, checked_in_at, checked_in_by, checked_by_id, gate_org)
         values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (matchup_id, coach_id) do nothing`,
        [g.matchupId, g.teamId, coachId, g.role, now, `${viewer.firstName} ${viewer.lastName}`, viewer.coachId, org],
      );
    // The code is used up: never shown or accepted again.
    await q.query("update coach_arrivals set used_at = $3 where coach_id = $1 and day = $2::date", [coachId, easternDate(now), now]);
    return { ok: true as const };
  });
}

// How many published League games are placed at this organization's gyms today (the gate's card shows on those days);
// `gyms`: only those gyms (a Center's).
export async function gamesAtGymsToday(q: Pick<Pool, "query">, org: string, now: Date, gyms: string[] | null = null): Promise<number> {
  const r = await q.query<{ n: number }>(
    `select count(*)::int as n from scenic_matchups m join gyms g on m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)
      where g.org = $1 and m.day = $2::date and m.starts is not null and scenic_game_published(m.program_id, m.day, m.team_a)
        and ($3::text[] is null or g.id::text = any($3::text[]))`,
    [org, easternDate(now), gyms],
  );
  return r.rows[0].n;
}
