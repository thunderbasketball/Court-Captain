// Coaches confirm their week's games (SPEC.md section 14): within 96 hours of a Head or Assistant Coach's next published
// League game, their games this week (today and the 6 days after, every team they coach) pop up on any page until they
// tap the green ✓. Each game is then kept as seen with what it was (day, time, court, opponent, home/away); a game that
// changes, or a new one, pops the week up again. Home's Metrics (an organization's Owners and Admins, its own teams; a
// League's, every team in its current Leagues) show how many coaches with a game in the next 96 hours have confirmed.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { COACHES_SQL } from "./coach-checkin";
import type { CoachUse } from "./coach-use";
import { scheduledGames, type ScheduledGame } from "./scenic-games";
import { withTx, type Queryable } from "./sql";
import { easternDate } from "./time";

type Q = Pick<Queryable, "query">;
type Deps = { pool: Pool; now: () => Date };

export const CONFIRM_HOURS = 96;

// A Head or Assistant Coach's League teams ($1: their coach id), wherever the team is kept.
const MY_TEAMS = `
  select st.id from scenic_teams st where st.coach_id = $1
  union select s.team_id from scenic_team_staff s where s.coach_id = $1 and s.role in ('AsstCoach', 'AsstCoach2')
  union select st.id from scenic_teams st join org_team_coaches c on c.team_id = st.org_team_id where c.coach_id = $1 and c.role in ('HeadCoach', 'AsstCoach')
  union select st.id from scenic_teams st join team_staff s on s.team_id = st.thunder_team_id where s.coach_id = $1 and s.role in ('HeadCoach', 'AsstCoach')`;

// The published games this week ($2: today, Eastern) of the teams given: when each starts and what it is ("info": a
// change to any part pops it up again). A day the team was taken out of doesn't count.
const WEEK = (teams: string) => `
  select x.me as team, m.id as matchup, (m.day + coalesce(m.starts, time '00:00')) at time zone 'America/New_York' as at,
         concat_ws('|', m.day::text, coalesce(to_char(m.starts, 'HH24:MI'), '-'), coalesce(m.court_key, '-'),
                   coalesce(x.other::text, 'TBD'), (coalesce(m.home_side, 'a') = x.side)::text) as info
    from scenic_matchups m
    cross join lateral (values (m.team_a, m.team_b, 'a'), (m.team_b, m.team_a, 'b')) x (me, other, side)
   where x.me in (${teams}) and m.day between $2::date and $2::date + 6
     and scenic_game_published(m.program_id, m.day, m.team_a)
     and not exists (select 1 from scenic_team_off o where o.program_id = m.program_id and o.team_id = x.me and o.off in (m.day::text, 'program'))`;

export type WeekGame = ScheduledGame & { team: string; changed: boolean }; // changed: seen before, different now
export type WeekToConfirm = { games: WeekGame[] };

type Row = { team: string; matchup: string; at: Date; info: string; seen: string | null };

async function myWeek(q: Q, coachId: string, now: Date): Promise<Row[]> {
  return (
    await q.query<Row>(
      `with w as (${WEEK(MY_TEAMS)})
       select w.team::text, w.matchup::text, w.at, w.info, s.info as seen
         from w left join coach_game_seen s on s.coach_id = $1 and s.matchup_id = w.matchup`,
      [coachId, easternDate(now)],
    )
  ).rows;
}

// Pure: whether the week pops up: a game starts within the next 96 hours, and a game this week isn't seen as it is now.
export function needsConfirm(rows: readonly { at: Date; info: string; seen: string | null }[], now: Date): boolean {
  const t = now.getTime();
  const soon = rows.some((r) => r.at.getTime() >= t && r.at.getTime() <= t + CONFIRM_HOURS * 3_600_000);
  return soon && rows.some((r) => r.seen !== r.info);
}

// The coach's week to confirm (null: nothing to confirm now). By day and time.
export async function weekToConfirm(q: Q, viewer: SessionUser, now: Date): Promise<WeekToConfirm | null> {
  if (viewer.actingBy) return null; // never while someone views as them
  const rows = await myWeek(q, viewer.coachId, now);
  if (!needsConfirm(rows, now)) return null;
  const teams = [...new Set(rows.map((r) => r.team))];
  const [games, names] = await Promise.all([
    scheduledGames(q as Pool, teams),
    q.query<{ id: string; name: string }>("select id::text, name from scenic_teams where id = any($1::bigint[])", [teams]),
  ]);
  const name = new Map(names.rows.map((t) => [t.id, t.name]));
  const row = new Map(rows.map((r) => [`${r.team}:${r.matchup}`, r]));
  const out: WeekGame[] = [];
  for (const [team, list] of Object.entries(games))
    for (const g of list) {
      const r = row.get(`${team}:${g.id}`);
      if (r) out.push({ ...g, team: name.get(team) ?? "", changed: r.seen !== null && r.seen !== r.info });
    }
  out.sort((a, b) => a.date.localeCompare(b.date) || (a.starts ?? "99").localeCompare(b.starts ?? "99") || a.team.localeCompare(b.team));
  return { games: out };
}

// The green ✓: every game of the coach's week is seen as it is now (read again here, never from the browser).
export async function confirmWeek(deps: Deps, viewer: SessionUser): Promise<{ ok: true } | { ok: false; message: string }> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  await withTx(deps.pool, async (q) => {
    const rows = await myWeek(q, viewer.coachId, deps.now());
    if (!rows.length) return;
    await q.query(
      `insert into coach_game_seen (coach_id, matchup_id, info, seen_at)
       select $1, x.m, x.i, $4 from unnest($2::bigint[], $3::text[]) as x (m, i)
       on conflict (coach_id, matchup_id) do update set info = excluded.info, seen_at = excluded.seen_at`,
      [viewer.coachId, rows.map((r) => r.matchup), rows.map((r) => r.info), deps.now()],
    );
  });
  return { ok: true };
}

// Home's Metrics: of the coaches whose team (one of the organization's, or in its current Leagues) plays in the next 96
// hours, how many have confirmed their week (every game of those teams this week seen as it is now). By team, fewest
// first; `waiting` names who hasn't yet (by last name). Null: no such coach.
export type WeekConfirmed = CoachUse & { waiting: { name: string; teams: string[] }[] };
export async function weekConfirmed(q: Q, org: string, now: Date): Promise<WeekConfirmed | null> {
  const r = await q.query<{ coach: string; first: string; last: string; team: string; done: boolean }>(
    `with t as (
       select st.id from scenic_teams st left join org_teams ot on ot.id = st.org_team_id left join partners pa on pa.id = st.partner_id
        where ot.org = $1 or ($1 = 'thunder' and st.thunder_team_id is not null) or pa.org_slug = $1
           or exists (select 1 from scenic_registrations r join scenic_programs p on p.id = r.program_id
                       where r.team_id = st.id and r.removed_by is null and p.org = $1 and p.ends_on >= $2::date)),
     w as (${WEEK("select id from t")}),
     soon as (select distinct team from w where at between $3::timestamptz and $3::timestamptz + make_interval(hours => ${CONFIRM_HOURS})),
     k as (${COACHES_SQL})
     select distinct u.coach_id as coach, u.first_name as first, u.last_name as last, st.name as team,
            not exists (select 1 from w left join coach_game_seen s on s.coach_id = u.coach_id and s.matchup_id = w.matchup
                         where w.team = k.team and s.info is distinct from w.info) as done
       from k join soon on soon.team = k.team join users u on u.coach_id = k.coach and u.active
       join scenic_teams st on st.id = k.team`,
    [org, easternDate(now), now],
  );
  if (!r.rows.length) return null;
  const coaches = new Map<string, { name: string; last: string; first: string; teams: string[]; done: boolean }>();
  const teams = new Map<string, { using: number; total: number }>();
  for (const x of r.rows) {
    const c = coaches.get(x.coach) ?? coaches.set(x.coach, { name: `${x.first} ${x.last}`, last: x.last, first: x.first, teams: [], done: true }).get(x.coach)!;
    c.teams.push(x.team);
    c.done &&= x.done;
    const t = teams.get(x.team) ?? teams.set(x.team, { using: 0, total: 0 }).get(x.team)!;
    t.total++;
    if (x.done) t.using++;
  }
  const pct = (a: number, b: number) => Math.round((a * 100) / b);
  const all = [...coaches.values()];
  const using = all.filter((c) => c.done).length;
  return {
    using,
    total: all.length,
    percent: pct(using, all.length),
    by: "team",
    parts: [...teams]
      .map(([name, t]) => ({ name, ...t, percent: pct(t.using, t.total) }))
      .sort((a, b) => a.percent - b.percent || b.total - a.total || a.name.localeCompare(b.name)),
    waiting: all
      .filter((c) => !c.done)
      .sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first))
      .map((c) => ({ name: c.name, teams: [...new Set(c.teams)].sort((a, b) => a.localeCompare(b)) })),
  };
}
