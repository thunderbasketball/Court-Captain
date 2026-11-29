// To Do → Teams not using the app (SPEC.md section 14): a ready text for each team's staff, to get them on the app. It
// names the team and its League, says its schedule is live (with its next game) or goes live before its next Game Day,
// and gives the organization's login link. The phone's Messages sends it (nothing is sent by the app). The caller checks
// who may (the organization's Owners and Admins, who see Home's To Do).
import type { Queryable } from "./sql";
import { easternDate } from "./time";

export type TeamText = { cells: string[]; text: string };
type Facts = { team: string; first: string | null; program: string | null; next: string | null; live: boolean; org: string; site: string };

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

// Pure: the text for one team.
export function teamText(f: Facts): string {
  const hi = f.first ? `Hi Coach ${f.first}!` : "Hi Coach!";
  const league = f.program ? ` ${f.team} is set for ${f.program}.` : ` ${f.team} is set up in CourtCaptain.`;
  const schedule = !f.program
    ? ""
    : f.live && f.next
      ? ` Your schedule is LIVE: your next game is ${day(f.next)}. See your games, times and gyms (with directions) there.`
      : f.next
        ? ` The schedule goes live before ${day(f.next)}: your games, times and gyms show there the moment it's published.`
        : "";
  const link = `${f.site}/login/${f.org}`;
  return `${hi}${league}${schedule} Coaches: log in with your cell to manage your team (roster, staff, schedule requests): ${link} Share the same link with your parents so they can see the public schedule (no login needed).`;
}

// Every team of the organization: its staff's cells (each once) and its text.
export async function teamTexts(q: Pick<Queryable, "query">, org: string, now: Date, site: string): Promise<Record<string, TeamText>> {
  const thunder = org === "thunder";
  const staff = await q.query<{ team: string; cell: string; first: string; head: boolean }>(
    thunder
      ? `select s.team_id::text as team, u.cell, u.first_name as first, s.role = 'HeadCoach' as head from team_staff s join users u on u.coach_id = s.coach_id`
      : `select c.team_id::text as team, u.cell, u.first_name as first, true as head from org_team_coaches c join users u on u.coach_id = c.coach_id
           join org_teams t on t.id = c.team_id where t.org = $1`,
    thunder ? [] : [org],
  );
  const leagues = await q.query<{ team: string; name: string; program: string; next: string | null; live: boolean }>(
    `select distinct on (x.team) x.team, x.name, p.name as program,
            (select min(gd.day)::text from program_game_days pg join game_days gd on gd.id = pg.game_day_id
              where pg.program_id = p.id and pg.kind = 'game' and gd.day >= $2::date) as next,
            exists (select 1 from scenic_published_schedules s where s.program_id = p.id and s.level = g.level and s.day >= $2::date) as live
       from (select t.id::text as team, t.name, st.id as st
               from ${thunder ? "teams t join scenic_teams st on st.thunder_team_id = t.id" : "org_teams t join scenic_teams st on st.org_team_id = t.id and t.org = $1"}) x
       join scenic_registrations r on r.team_id = x.st and r.removed_by is null
       join scenic_programs p on p.id = r.program_id and p.kind = 'League' and p.ends_on >= $2::date
       join scenic_pools po on po.id = r.pool_id join scenic_grade_groups g on g.id = po.group_id
      where $1::text is not null -- Thunder's teams don't use it; Postgres still needs its type
      order by x.team, p.starts_on`,
    [org, easternDate(now)],
  );
  const names = await q.query<{ team: string; name: string }>(
    thunder ? "select id::text as team, name from teams" : "select id::text as team, name from org_teams where org = $1",
    thunder ? [] : [org],
  );
  const out: Record<string, TeamText> = {};
  for (const t of names.rows) {
    const s = staff.rows.filter((x) => x.team === t.team && /^\d{10}$/.test(x.cell));
    if (!s.length) continue;
    const l = leagues.rows.find((x) => x.team === t.team);
    const first = (s.find((x) => x.head) ?? s[0]).first;
    out[t.team] = {
      cells: [...new Set(s.map((x) => x.cell))],
      text: teamText({ team: t.name, first: s.length === 1 ? first : null, program: l?.program ?? null, next: l?.next ?? null, live: !!l?.live, org, site }),
    };
  }
  return out;
}

// The League's teams (Scenic City, lib/org-metrics leagueTeamUsage): each team's staff (its coach, owner and staff, and its
// own organization's coaches), its League, and its own organization's login link (a stand-alone team: the League's).
export async function leagueTeamTexts(q: Pick<Queryable, "query">, org: string, now: Date, site: string): Promise<Record<string, TeamText>> {
  const today = easternDate(now);
  const teams = await q.query<{ team: string; name: string; home: string | null; program: string; next: string | null; live: boolean }>(
    `select distinct on (st.id) st.id::text as team, st.name,
            coalesce(ot.org, pa.org_slug, case when st.thunder_team_id is not null then 'thunder' end) as home, p.name as program,
            (select min(gd.day)::text from program_game_days pg join game_days gd on gd.id = pg.game_day_id
              where pg.program_id = p.id and pg.kind = 'game' and gd.day >= $2::date) as next,
            exists (select 1 from scenic_published_schedules s where s.program_id = p.id and s.level = g.level and s.day >= $2::date) as live
       from scenic_teams st join scenic_registrations r on r.team_id = st.id and r.removed_by is null
       join scenic_programs p on p.id = r.program_id and p.kind = 'League' and p.org = $1 and p.ends_on >= $2::date
       join scenic_pools po on po.id = r.pool_id join scenic_grade_groups g on g.id = po.group_id
       left join org_teams ot on ot.id = st.org_team_id left join partners pa on pa.id = st.partner_id
      where st.name not like '%(DEV)'
      order by st.id, p.starts_on`,
    [org, today],
  );
  const staff = await q.query<{ team: string; cell: string; first: string; head: boolean }>(
    `select x.team::text as team, u.cell, u.first_name as first, bool_or(x.head) as head
       from (select id as team, coach_id, true as head from scenic_teams where coach_id is not null
             union select id, owner_coach_id, false from scenic_teams where owner_coach_id is not null
             union select team_id, coach_id, role = 'HeadCoach' from scenic_team_staff where coach_id is not null
             union select st.id, c.coach_id, false from scenic_teams st join org_team_coaches c on c.team_id = st.org_team_id
             union select st.id, s.coach_id, s.role = 'HeadCoach' from scenic_teams st join team_staff s on s.team_id = st.thunder_team_id) x
       join users u on u.coach_id = x.coach_id
      where x.team = any($1::bigint[])
      group by x.team, u.cell, u.first_name`,
    [teams.rows.map((t) => t.team)],
  );
  const out: Record<string, TeamText> = {};
  for (const t of teams.rows) {
    const s = staff.rows.filter((x) => x.team === t.team && /^\d{10}$/.test(x.cell));
    if (!s.length) continue;
    const cells = [...new Set(s.map((x) => x.cell))];
    const first = (s.find((x) => x.head) ?? s[0]).first;
    out[t.team] = { cells, text: teamText({ team: t.name, first: cells.length === 1 ? first : null, program: t.program, next: t.next, live: t.live, org: t.home ?? org, site }) };
  }
  return out;
}
