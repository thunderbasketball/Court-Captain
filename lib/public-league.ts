// Public League page (SPEC.md section 13): no login. Scenic City's Leagues with their Teams and the Schedule of each event
// (Game Day, or the Brackets) a Director of Events or a Scheduler has published, REC and COMP each on its own. A level not
// published says it will be soon. No contact information: team names, grades, levels, organizations' abbreviations,
// game dates, times, gyms and courts only. Simulated (DEV) teams and teams sitting out are left out.
import { programRules } from "./league-rules";
import { confirmedSides } from "./game-confirm-sides";
import { takeSnapshot } from "./schedule-snapshots";
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { clubAbbr } from "./scenic-club-teams";
import { PLACE_SQL } from "./scenic-games";
import { directionsUrl } from "./directions";
import { takeSnapshots } from "./roster-snapshot";
import { finalOf, type PublicFinal } from "./score-share";
import { PROGRAM_LOGO_SQL, isScheduler } from "./scenic-programs";
import { gradeLabel, gradeRange } from "./scenic-teams";
import { withTx, type Queryable } from "./sql";
import { easternDate } from "./time";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const NOT_DEV = "t.name not like '%(DEV)'";

export type PublicLeagueSummary = {
  id: string;
  kind: string; // League, Circuit or Tournament
  name: string;
  startsOn: string;
  endsOn: string;
  published: boolean; // some of its schedule
  org: string; // whose program it is
  logo: string | null;
  regCloses: string;
  registering: boolean; // registration still open (closes today or later)
  recLimited: boolean; // REC open only to the organizations Scenic City picked
};

// Programs (Leagues, Circuits, Tournaments) whose registration has opened and that ended no more than 30 days ago,
// soonest first: the login page's Programs list.
// `org`: only that organization's (its main page); left out: every organization's (the public League page).
export async function publicPrograms(q: Pick<Queryable, "query">, now: Date, org?: string): Promise<PublicLeagueSummary[]> {
  const r = await q.query<PublicLeagueSummary>(
    `select id::text, kind, name, starts_on::text as "startsOn", ends_on::text as "endsOn",
            exists (select 1 from scenic_published_schedules pd where pd.program_id = p.id) as published, p.org, ${PROGRAM_LOGO_SQL} as logo,
            reg_closes::text as "regCloses", reg_closes >= $1::date as registering,
            rec_limited_by is not null as "recLimited"
       from scenic_programs p
      where reg_opens <= $1::date and ends_on >= $1::date - 30 and ($2::text is null or p.org = $2)
      order by starts_on, lower(name)`,
    [easternDate(now), org ?? null],
  );
  return r.rows;
}

// Just the Leagues (the public League page).
export async function publicLeagues(q: Pick<Queryable, "query">, now: Date): Promise<PublicLeagueSummary[]> {
  return (await publicPrograms(q, now)).filter((p) => p.kind === "League");
}

// tag: an organization's or club's abbreviation, or "Solo"; pi, w, l: its Power Index and record in this program.
export type PublicTeam = { id: string; name: string; tag: string; pi: number; w: number; l: number };
// A grade at a level ("5th Boys COMP"), inside its division ("Boys 4th–5th"): the public page nests them Division → REC /
// COMP → Grade.
export type PublicGroup = { label: string; division: string; level: string; grade: string; teams: PublicTeam[] };
export type PublicGame = {
  starts: string | null; // "HH:MM" Eastern, once placed
  gym: string | null;
  court: string | null;
  map: string | null; // Directions to the gym
  note?: string[] | null; // the gym's note while it lasts (lib/gym-notes.ts)
  group: string;
  home: string; // "TBD" when there's no opponent yet
  away: string;
  homeId: string | null; // the teams' ids (a device follows teams by id)
  awayId: string | null;
  final: PublicFinal | null; // once its score is entered
  hype: string | null; // a published game with both teams and a time, not played yet: its Game Day picture (/game/<id>)
  details: string | null; // a published game with both teams: its id, to open its Game details
  // Not played yet: whether each team's coaches confirmed it (a green check; the public never sees who hasn't).
  confirmed?: { home: boolean; away: boolean };
};
export type PublicDay = { date: string; games: PublicGame[]; soon: string[] }; // soon: levels not published yet that day

export type PublicLeague = PublicLeagueSummary & { groups: PublicGroup[]; schedule: PublicDay[] | null; soon: string[] }; // null: not published; soon: levels with nothing coming published yet

const groupLabel = (grade: number, gender: string, level: string) => `${gradeLabel(grade, grade)} ${gender} ${level}`;

export async function publicLeague(q: Pick<Queryable, "query">, now: Date, id: unknown, org?: string): Promise<PublicLeague | null> {
  if (!isId(id)) return null;
  const league = (await publicPrograms(q, now, org)).find((l) => l.id === id);
  if (!league) return null;
  const teams = await q.query<{
    id: string;
    name: string;
    grade: number;
    gender: string;
    level: string;
    low: number;
    high: number;
    partner: string | null;
    abbr: string | null;
    solo: boolean | null;
    pi: number;
    w: number;
    l: number;
  }>(
    `select t.id::text, t.name, g.grade, d.gender, g.level, d.grade_low as low, d.grade_high as high,
            coalesce(x.pi, 500) as pi, coalesce(x.wins, 0) as w, coalesce(x.losses, 0) as l, p.name as partner, coalesce(og.abbr, p.abbr) as abbr, og.kind = 'Team' as solo
       from scenic_registrations r
       join scenic_teams t on t.id = r.team_id
       join scenic_pools po on po.id = r.pool_id
       join scenic_grade_groups g on g.id = po.group_id
       join scenic_divisions d on d.id = g.division_id
       left join partners p on p.id = t.partner_id
       left join organizations og on og.slug = p.org_slug
       left join scenic_pi x on x.program_id = r.program_id and x.team_id = t.id
      where r.program_id = $1 and r.removed_by is null and ${NOT_DEV}
      order by d.grade_low = -1 desc, d.gender, g.grade, g.level desc, coalesce(x.pi, 500) desc, lower(t.name)`,
    [id],
  );
  const groups: PublicGroup[] = [];
  for (const t of teams.rows) {
    const label = groupLabel(t.grade, t.gender, t.level);
    let g = groups.at(-1);
    if (g?.label !== label)
      groups.push(
        (g = {
          label,
          division: `${t.gender} ${gradeRange(t.low, t.high)}`,
          level: t.level,
          grade: `${gradeLabel(t.grade, t.grade)} Grade`,
          teams: [],
        }),
      );
    g.teams.push({ id: t.id, name: t.name, tag: t.partner && !t.solo ? (t.abbr ?? clubAbbr(t.partner)) : "Solo", pi: t.pi, w: t.w, l: t.l });
  }
  // Only a League has a schedule, once published.
  if (league.kind !== "League") return { ...league, groups, schedule: null, soon: [] };
  const today = easternDate(now);
  const levels = LEVELS.filter((l) => groups.some((g) => g.level === l));
  const on = await publishedLevels(q, id);
  const soon = soonLevels(league, levels, on, today);
  if (!league.published) return { ...league, groups, schedule: null, soon };

  const schedule = await programSchedule(q, id, true, now);
  for (const d of schedule) d.soon = d.date < today ? [] : levels.filter((l) => !on.has(`${d.date} ${l}`));
  return { ...league, groups, schedule, soon };
}

const LEVELS = ["REC", "COMP"] as const;
// The levels with no published day coming (a League still going): their schedule "will be published soon".
const soonLevels = (p: { kind: string; endsOn: string }, levels: readonly string[], on: ReadonlyMap<string, string>, today: string) =>
  p.kind !== "League" || p.endsOn < today ? [] : levels.filter((l) => ![...on.keys()].some((k) => k.endsWith(` ${l}`) && k.slice(0, 10) >= today));

// A League's games by day (date, time, gym, court, group, home and away; DEV teams left out): `publishedOnly`, the events
// published (the public page); all of them, for Scenic City's own program page at any time (past programs too).
export async function programSchedule(q: Pick<Queryable, "query">, id: string, publishedOnly = false, now = new Date()): Promise<PublicDay[]> {
  const games = await q.query<{
    date: string;
    starts: string | null;
    gym: string | null;
    court: string | null;
    map_lat: number | null;
    map_lng: number | null;
    map_place: string | null;
    gym_note: string[] | null;
    grade: number;
    gender: string;
    level: string;
    a: string;
    b: string | null;
    a_id: string;
    b_id: string | null;
    home_side: string | null;
    id: string;
    score_a: number | null;
    score_b: number | null;
    forfeit: "a" | "b" | null;
    scored_at: Date | null;
  }>(
    `select m.id::text, m.score_a, m.score_b, m.forfeit, m.scored_at, m.day::text as date, to_char(m.starts, 'HH24:MI') as starts, place.gym, place.court,
            place.map_lat, place.map_lng, place.map_place, place.gym_note, g.grade, d.gender, g.level, ta.name as a, tb.name as b, ta.id::text as a_id, tb.id::text as b_id, m.home_side
       from scenic_matchups m
       join scenic_teams ta on ta.id = m.team_a
       left join scenic_teams tb on tb.id = m.team_b
       join scenic_registrations r on r.program_id = m.program_id and r.team_id = m.team_a
       join scenic_pools po on po.id = r.pool_id
       join scenic_grade_groups g on g.id = po.group_id
       join scenic_divisions d on d.id = g.division_id
       ${PLACE_SQL}
      where m.program_id = $1 and ta.name not like '%(DEV)' and coalesce(tb.name, '') not like '%(DEV)'
        ${publishedOnly ? "and scenic_game_published(m.program_id, m.day, m.team_a)" : ""}
      order by m.day, m.starts nulls last, lower(place.gym), lower(place.court), g.grade, lower(ta.name)`,
    [id],
  );
  const seen = publishedOnly ? await confirmedSides(q, games.rows.filter((m) => m.score_a === null && !m.forfeit).map((m) => m.id)) : new Set<string>();
  const schedule: PublicDay[] = [];
  for (const m of games.rows) {
    let day = schedule.at(-1);
    if (day?.date !== m.date) schedule.push((day = { date: m.date, games: [], soon: [] }));
    const b = m.b ?? "TBD";
    const aHome = (m.home_side ?? "a") === "a";
    day.games.push({
      starts: m.starts,
      gym: m.gym,
      court: m.court,
      map: directionsUrl(m.map_lat, m.map_lng, m.map_place),
      note: m.gym_note,
      group: groupLabel(m.grade, m.gender, m.level),
      home: aHome ? m.a : b,
      away: aHome ? b : m.a,
      homeId: aHome ? m.a_id : m.b_id,
      awayId: aHome ? m.b_id : m.a_id,
      final: m.b === null ? null : finalOf(m, now),
      hype: publishedOnly && m.b !== null && m.starts && m.score_a === null && !m.forfeit ? m.id : null,
      details: publishedOnly && m.b !== null ? m.id : null,
      ...(publishedOnly && m.score_a === null && !m.forfeit
        ? {
            confirmed: {
              home: seen.has(`${m.id}:${aHome ? m.a_id : m.b_id}`),
              away: seen.has(`${m.id}:${aHome ? m.b_id : m.a_id}`),
            },
          }
        : {}),
    });
  }
  return schedule;
}

// A device's followed teams (My Teams on the login page; no login, the ids are kept on the device): each team's name, its
// roster as public names (first name and last initial, jersey), and for every program on the public list it's in, its
// group and (a published League) all its games. Unknown ids, simulated (DEV) teams and anything past MAX_FOLLOWED are
// dropped.
export const MAX_FOLLOWED = 30;
export type FollowedGame = {
  date: string;
  starts: string | null;
  gym: string | null;
  court: string | null;
  map: string | null; // Directions to the gym
  opponent: string;
  home: boolean;
  final: PublicFinal | null;
  hype: string | null; // its Game Day picture to share (see PublicGame)
  details: string | null; // its Game details (see PublicGame)
  note?: string[] | null; // its gym's note (basketballs first), on games today or later
};
// games null: none of its level's schedule is posted. soon: its level has nothing coming published yet.
// rules: where its rules open (lib/league-rules.ts), when it has them.
export type FollowedProgram = { id: string; name: string; group: string; level: string; games: FollowedGame[] | null; soon: boolean; rules?: string };
export type PublicPlayer = { name: string; jersey: string | null }; // "Ava L."
// roster null: the team keeps no roster in the app (a Solo team).
export type FollowedTeam = { id: string; name: string; roster: PublicPlayer[] | null; programs: FollowedProgram[] };

const publicName = (first: string, last: string) => `${first.trim()} ${last.trim().charAt(0).toUpperCase()}.`.trim();

export async function followedTeams(q: Pick<Queryable, "query">, now: Date, ids: unknown, org?: string): Promise<FollowedTeam[]> {
  const list = [...new Set(Array.isArray(ids) ? ids.filter(isId) : [])].slice(0, MAX_FOLLOWED);
  if (!list.length) return [];
  const names = await q.query<{ id: string; name: string; keeps: boolean }>(
    `select t.id::text, t.name, (t.thunder_team_id is not null or t.org_team_id is not null) as keeps
       from scenic_teams t where t.id = any($1::bigint[]) and ${NOT_DEV}`,
    [list],
  );
  const teams = new Map<string, FollowedTeam>(
    names.rows.map((t) => [t.id, { id: t.id, name: t.name, roster: [], programs: [] }]),
  );
  if (!teams.size) return [];
  // Rosters, with jersey numbers: a Thunder team's players (their uniform numbers), an organization's team's (typed in
  // or imported), or a League team's own (FastBreak, a club, Solo). By number (none last), then name.
  const players = await q.query<{ team: string; first: string; last: string; jersey: string | null }>(
    `select * from (
       select t.id::text as team, p.first_name as first, p.last_name as last, u.number as jersey
         from scenic_teams t join team_players p on p.team_id = t.thunder_team_id
         left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
        where t.id = any($1::bigint[])
       union all
       select t.id::text, p.first_name, p.last_name, p.jersey
         from scenic_teams t join org_team_players p on p.team_id = t.org_team_id where t.id = any($1::bigint[])
       union all
       select t.id::text, p.first_name, p.last_name, p.jersey
         from scenic_teams t join scenic_team_players p on p.team_id = t.id
        where t.id = any($1::bigint[]) and t.org_team_id is null and t.thunder_team_id is null
     ) x order by team, (case when jersey ~ '^[0-9]+$' then jersey::int end) nulls last, lower(last), lower(first)`,
    [[...teams.keys()]],
  );
  for (const p of players.rows)
    teams.get(p.team)?.roster?.push({ name: publicName(p.first, p.last), jersey: p.jersey });
  // Locked at its 1st game in a League: its League roster (with the League's fixes) instead.
  await takeSnapshots(q, [...teams.keys()], now);
  const locked = await q.query<{ team: string; players: { first: string; last: string; jersey: string | null }[] }>(
    `select distinct on (s.team_id) s.team_id::text as team,
            coalesce((select json_agg(json_build_object('first', x.first_name, 'last', x.last_name, 'jersey', x.jersey)
                               order by (case when x.jersey ~ '^[0-9]+$' then x.jersey::int end) nulls last, lower(x.last_name), lower(x.first_name))
                        from scenic_snapshot_players x
                       where x.program_id = s.program_id and x.team_id = s.team_id and x.removed_by is null), '[]') as players
       from scenic_roster_snapshots s join scenic_programs p on p.id = s.program_id
      where s.team_id = any($1::bigint[]) and p.ends_on >= $2::date
      order by s.team_id, s.first_game_at desc`,
    [[...teams.keys()], easternDate(now)],
  );
  for (const l of locked.rows)
    teams.get(l.team)!.roster = l.players.map((p) => ({ name: publicName(p.first, p.last), jersey: p.jersey }));
  const programs = await publicPrograms(q, now, org);
  const regs = await q.query<{ team: string; program: string; grade: number; gender: string; level: string }>(
    `select r.team_id::text as team, r.program_id::text as program, g.grade, d.gender, g.level
       from scenic_registrations r
       join scenic_pools po on po.id = r.pool_id
       join scenic_grade_groups g on g.id = po.group_id
       join scenic_divisions d on d.id = g.division_id
      where r.team_id = any($1::bigint[]) and r.program_id = any($2::bigint[]) and r.removed_by is null`,
    [[...teams.keys()], programs.map((p) => p.id)],
  );
  const schedules = new Map<string, PublicDay[]>();
  const today = easternDate(now);
  for (const p of programs) {
    const mine = regs.rows.filter((r) => r.program === p.id);
    if (!mine.length) continue;
    const on = p.kind === "League" ? await publishedLevels(q, p.id) : new Map<string, string>();
    const scheduled = p.kind === "League" && p.published;
    if (scheduled && !schedules.has(p.id)) schedules.set(p.id, await programSchedule(q, p.id, true, now));
    for (const r of mine) {
      let games: FollowedGame[] | null = null;
      if (scheduled && [...on.keys()].some((k) => k.endsWith(` ${r.level}`))) {
        games = [];
        for (const d of schedules.get(p.id)!) {
          for (const g of d.games) {
            const home = g.homeId === r.team;
            if (!home && g.awayId !== r.team) continue;
            games.push({ date: d.date, starts: g.starts, gym: g.gym, court: g.court, map: g.map, opponent: home ? g.away : g.home, home, final: g.final, hype: g.hype, details: g.details, note: g.note });
          }
        }
      }
      teams.get(r.team)!.programs.push({ id: p.id, name: p.name, group: groupLabel(r.grade, r.gender, r.level), level: r.level, games, soon: soonLevels(p, [r.level], on, today).length > 0 });
    }
  }
  await addRules(q, [...teams.values()]);
  // In the order the device followed them.
  return list.flatMap((id) => teams.get(id) ?? []);
}

// An organization's public page (no login): its teams in a current event (any organization's League or event on the
// public list that hasn't ended; Thunder's teams, or the organization's own), by name, each with its event, group and
// (a published League) its games. Team names and games only: no roster, staff or contact details.
export type OrgPublicTeam = { id: string; name: string; programs: FollowedProgram[] };

export async function orgPublicTeams(q: Pick<Queryable, "query">, now: Date, org: string): Promise<OrgPublicTeam[]> {
  const today = easternDate(now);
  const programs = (await publicPrograms(q, now)).filter((p) => p.endsOn >= today);
  if (!programs.length) return [];
  const own = org === "thunder" ? "t.thunder_team_id is not null" : "t.org_team_id in (select id from org_teams where org = $2)";
  const regs = await q.query<{ team: string; name: string; program: string; grade: number; gender: string; level: string }>(
    `select t.id::text as team, t.name, r.program_id::text as program, g.grade, d.gender, g.level
       from scenic_registrations r
       join scenic_teams t on t.id = r.team_id
       join scenic_pools po on po.id = r.pool_id
       join scenic_grade_groups g on g.id = po.group_id
       join scenic_divisions d on d.id = g.division_id
      where r.program_id = any($1::bigint[]) and r.removed_by is null and ${NOT_DEV} and ${own}`,
    org === "thunder" ? [programs.map((p) => p.id)] : [programs.map((p) => p.id), org],
  );
  const teams = new Map<string, OrgPublicTeam>();
  for (const p of programs) {
    const mine = regs.rows.filter((r) => r.program === p.id);
    if (!mine.length) continue;
    const schedule = p.kind === "League" && p.published ? await programSchedule(q, p.id, true, now) : null;
    const on = p.kind === "League" ? await publishedLevels(q, p.id) : new Map<string, string>();
    for (const r of mine) {
      const t = teams.get(r.team) ?? { id: r.team, name: r.name, programs: [] };
      teams.set(r.team, t);
      const posted = [...on.keys()].some((k) => k.endsWith(` ${r.level}`));
      t.programs.push({
        id: p.id,
        name: p.name,
        group: groupLabel(r.grade, r.gender, r.level),
        level: r.level,
        games: schedule && posted ? gamesOf(schedule, r.team) : null,
        soon: soonLevels(p, [r.level], on, today).length > 0,
      });
    }
  }
  await addRules(q, [...teams.values()]);
  return [...teams.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

// Each program's rules link on the teams' cards (📖 League rules), when it has rules.
async function addRules(q: Pick<Queryable, "query">, teams: { programs: FollowedProgram[] }[]) {
  const rules = await programRules(q, teams.flatMap((t) => t.programs.map((p) => p.id)));
  for (const t of teams) for (const p of t.programs) if (rules.has(p.id)) p.rules = rules.get(p.id);
}

// The levels a team (its League copy) has nothing coming published for, in a League it's in that's still going.
export async function teamSoon(q: Pick<Queryable, "query">, teamId: string, now: Date): Promise<string[]> {
  const r = await q.query<{ level: string }>(
    `select distinct g.level from scenic_registrations r join scenic_programs p on p.id = r.program_id and p.kind = 'League'
       join scenic_pools o on o.id = r.pool_id join scenic_grade_groups g on g.id = o.group_id
      where r.team_id = $1 and r.removed_by is null and p.reg_opens <= $2::date and p.ends_on >= $2::date
        and not exists (select 1 from scenic_published_schedules s where s.program_id = p.id and s.level = g.level and s.day >= $2::date)
      order by 1 desc`,
    [teamId, easternDate(now)],
  );
  return r.rows.map((x) => x.level);
}

// The programs another organization runs that this organization's teams are in (its public page's view of the League).
export async function orgLeagues(q: Pick<Queryable, "query">, now: Date, org: string): Promise<PublicLeagueSummary[]> {
  const today = easternDate(now);
  const programs = (await publicPrograms(q, now)).filter((p) => p.endsOn >= today && p.org !== org);
  if (!programs.length) return [];
  const own = org === "thunder" ? "t.thunder_team_id is not null" : "t.org_team_id in (select id from org_teams where org = $2)";
  const r = await q.query<{ id: string }>(
    `select distinct r.program_id::text as id from scenic_registrations r join scenic_teams t on t.id = r.team_id
      where r.program_id = any($1::bigint[]) and r.removed_by is null and ${NOT_DEV} and ${own}`,
    org === "thunder" ? [programs.map((p) => p.id)] : [programs.map((p) => p.id), org],
  );
  const ids = new Set(r.rows.map((x) => x.id));
  return programs.filter((p) => ids.has(p.id));
}

// One team's games in a published schedule.
function gamesOf(schedule: PublicDay[], team: string): FollowedGame[] {
  const games: FollowedGame[] = [];
  for (const d of schedule)
    for (const g of d.games) {
      const home = g.homeId === team;
      if (!home && g.awayId !== team) continue;
      games.push({ date: d.date, starts: g.starts, gym: g.gym, court: g.court, map: g.map, opponent: home ? g.away : g.home, home, final: g.final, hype: g.hype, details: g.details, note: g.note });
    }
  return games;
}

// A Director of Events or of Scheduling (on the Scheduler) publishes one Game Day's REC or COMP schedule (the Brackets: all
// their days together) to the public page, its teams' pages and families, or takes it back. A published game stays at its
// court and time until then (lib/scenic-grid, lib/scenic-matchups).
export async function setDayPublished(deps: Deps, viewer: SessionUser, programId: unknown, day: unknown, level: unknown, on: boolean): Promise<Result> {
  if (level !== "REC" && level !== "COMP") return { ok: false, message: "Pick REC or COMP." };
  if (!isId(programId) || typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, message: "Pick a Game Day." };
  if (!(await canPublish(deps.pool, viewer)))
    return { ok: false, message: "Only a Scenic City Director of Events or a Scheduler can do that." };
  return withTx(deps.pool, async (q) => {
    if (!(await q.query("select 1 from scenic_programs where id = $1 and kind = 'League' for update", [programId])).rowCount)
      return { ok: false as const, message: "That League isn't there." };
    const days = await q.query<{ day: string; kind: string }>(
      `select g.day::text, pg.kind from program_game_days pg join game_days g on g.id = pg.game_day_id where pg.program_id = $1
       union select m.day::text, 'game' from scenic_matchups m
        where m.program_id = $1 and not exists (select 1 from program_game_days pg join game_days g on g.id = pg.game_day_id where pg.program_id = $1 and g.day = m.day)`,
      [programId],
    );
    const one = days.rows.find((d) => d.day === day);
    if (!one) return { ok: false as const, message: "That isn't one of this League's Game Days." };
    const event = one.kind === "bracket" ? days.rows.filter((d) => d.kind === "bracket").map((d) => d.day) : [day];
    if (on) {
      const added = await q.query(
        `insert into scenic_published_schedules (program_id, day, level, published_by, published_at) select $1, d::date, $5, $3, $4 from unnest($2::text[]) d
         on conflict do nothing`,
        [programId, event, by(viewer), deps.now(), level],
      );
      // A copy of what was just published, to compare with later (lib/schedule-snapshots).
      if (added.rowCount) await takeSnapshot(q, programId, event, level, by(viewer), deps.now());
    } else await q.query("delete from scenic_published_schedules where program_id = $1 and day = any($2::date[]) and level = $3", [programId, event, level]);
    return { ok: true as const };
  });
}

// Publishing changes the schedule: Schedulers only.
export const canPublish = (q: Pick<Queryable, "query">, viewer: SessionUser) => isScheduler(q, viewer);

// What's published of a League's schedule: "2026-12-05 REC" → who published it.
export async function publishedLevels(q: Pick<Queryable, "query">, programId: string): Promise<Map<string, string>> {
  const r = await q.query<{ day: string; level: string; by: string }>("select day::text, level, published_by as by from scenic_published_schedules where program_id = $1", [programId]);
  return new Map(r.rows.map((x) => [`${x.day} ${x.level}`, x.by]));
}
