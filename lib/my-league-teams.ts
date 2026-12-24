// My teams on an organization's main page (SPEC.md section 14): the League teams of the person logged in, shown without
// following them. On an organization's page, its teams they're on: as a Head or Assistant Coach, Team Manager or Team
// Parent (Thunder's team staff; an organization's team coaches), or as a parent of a player on it (Thunder: their cell on
// the player's registration, and their email verified; Earl, Dec 10: only while it has CourtPlayers, the only way a
// parent is known). On a CourtEvents organization's page (the League), every team of
// theirs in its current programs, from any organization. Only teams registered in a current League program; ids only (the
// page loads the same public details as for followed teams).
import type { Queryable } from "./sql";
import { easternDate } from "./time";

const MAX = 30;

export async function myLeagueTeams(q: Pick<Queryable, "query">, coachId: string, org: string, now: Date, league: boolean): Promise<string[]> {
  const rows = await mineRows(q, coachId, org, now, league);
  return [...new Set(rows.map((x) => x.id))].sort().slice(0, MAX);
}

// The same teams split by why they're the person's: as a coach (any team staff role, or the team's own coach/owner)
// or as a parent of a player on it. A team can be in both. For the League page's "see it as" toggle.
export async function myLeagueTeamsByRole(q: Pick<Queryable, "query">, coachId: string, org: string, now: Date, league: boolean): Promise<{ coach: string[]; parent: string[] }> {
  const rows = await mineRows(q, coachId, org, now, league);
  const of = (k: string) => [...new Set(rows.filter((x) => x.kind === k).map((x) => x.id))].sort().slice(0, MAX);
  return { coach: of("coach"), parent: of("parent") };
}

// The teams a person is on ($1 = their coach id), with why: coach or parent. Shared by the queries below.
const MINE = `
       select t.id, 'thunder' as org, 'coach' as kind from scenic_teams t join team_staff s on s.team_id = t.thunder_team_id where s.coach_id = $1
       union
       select t.id, 'thunder', 'parent' from scenic_teams t join team_players p on p.team_id = t.thunder_team_id
         join season_players g on g.registrant_id = p.registrant_id join users u on u.coach_id = $1 and u.active
        where u.cell in (g.parent1_cell, g.parent2_cell) and u.email is not null and lower(trim(u.email)) = lower(trim(coalesce(u.verified_email, '')))
          and exists (select 1 from org_features f where f.org = 'thunder' and f.feature = 'court-players')
       union
       select t.id, ot.org, 'coach' from scenic_teams t join org_teams ot on ot.id = t.org_team_id join org_team_coaches c on c.team_id = ot.id where c.coach_id = $1
       union
       select t.id, 'scenic-city', 'coach' from scenic_teams t where (t.coach_id = $1 or t.owner_coach_id = $1) and t.org_team_id is null and t.thunder_team_id is null
`;

// Every League team the person is on, in any organization (current League programs): for counting followers
// (lib/team-followers.ts). kind: coach (team staff) or parent.
export async function myTeamsAnywhere(q: Pick<Queryable, "query">, coachId: string, now: Date): Promise<{ id: string; kind: string }[]> {
  const r = await q.query<{ id: string; kind: string }>(
    `with mine as (${MINE})
     select distinct m.id::text, m.kind from mine m
       join scenic_registrations r on r.team_id = m.id and r.removed_by is null
       join scenic_programs p on p.id = r.program_id and p.kind = 'League' and p.ends_on >= $2::date`,
    [coachId, easternDate(now)],
  );
  return r.rows;
}

async function mineRows(q: Pick<Queryable, "query">, coachId: string, org: string, now: Date, league: boolean): Promise<{ id: string; kind: string }[]> {
  const r = await q.query<{ id: string; kind: string }>(
    `with mine as (${MINE})
     select distinct m.id::text, m.kind from mine m
       join scenic_registrations r on r.team_id = m.id and r.removed_by is null
       join scenic_programs p on p.id = r.program_id and p.kind = 'League' and p.ends_on >= $3::date
      where ($4 and p.org = $2) or m.org = $2`,
    [coachId, org, easternDate(now), league],
  );
  return r.rows;
}

// An organization's teams in a League program (Earl, Dec 9: the standard view puts them first and lit on that
// organization's page, logged in or not): Thunder's teams, an organization's own (CourtCaptain) teams, and the teams of
// the club partner it is. Public: team ids only.
export async function orgLeagueTeams(q: Pick<Queryable, "query">, org: string, programId: string): Promise<string[]> {
  const r = await q.query<{ id: string }>(
    `select t.id::text from scenic_registrations r join scenic_teams t on t.id = r.team_id
       left join org_teams ot on ot.id = t.org_team_id
       left join partners p on p.id = t.partner_id
      where r.program_id = $1 and r.removed_by is null
        and $2 = case when t.thunder_team_id is not null then 'thunder' when t.org_team_id is not null then ot.org else p.org_slug end`,
    [programId, org],
  );
  return r.rows.map((x) => x.id).sort();
}

// The organization each of these League teams belongs to (Earl, Dec 9: a coach or parent lands on their team's
// organization, not the League; Dec 10: a team is theirs as Coach or Parent only there): Thunder's teams, an
// organization's own (CourtCaptain) teams, a club partner's organization, the League's own solo teams. Outside clubs with
// no organization in the app: left out. Team id → slug.
export async function teamOrgs(q: Pick<Queryable, "query">, teamIds: string[]): Promise<Record<string, string>> {
  if (!teamIds.length) return {};
  const r = await q.query<{ id: string; org: string }>(
    `select x.id::text, x.org from (
       select t.id, case when t.thunder_team_id is not null then 'thunder' when t.org_team_id is not null then ot.org
                   when t.partner_id is not null then p.org_slug else 'scenic-city' end as org
         from scenic_teams t left join org_teams ot on ot.id = t.org_team_id left join partners p on p.id = t.partner_id
        where t.id = any($1::bigint[])
     ) x join organizations o on o.slug = x.org`,
    [teamIds],
  );
  return Object.fromEntries(r.rows.map((x) => [x.id, x.org]));
}

// ⭐ My teams in every season (Earl, Dec 24): the Thunder teams the person is on as team staff (Head or Assistant Coach,
// Team Manager, Team Parent), in Seasons that haven't ended, with the season's name and the League team it plays as
// (when it plays in one: ⭐ My teams already lists that one under the League). Staff only for now: a parent opens a
// Spring team once parent features read Spring rosters (SPEC §14).
// Parents too (Earl, Dec 24: Spring parents, part B): a team their player is on (their cell on the registration or the
// Spring tryout sign-up, their email verified, while Thunder has CourtPlayers). `as`: Coach (team staff) or Parent.
export type SeasonTeam = { id: string; name: string; gender: string; season: string; leagueTeam: string | null; as: "Coach" | "Parent" };
export async function mySeasonTeams(q: Pick<Queryable, "query">, coachId: string, now: Date): Promise<SeasonTeam[]> {
  const r = await q.query<SeasonTeam>(
    `select t.id::text, t.name, t.gender, p.name as season,
            (select st.id::text from scenic_teams st where st.thunder_team_id = t.id order by st.id desc limit 1) as "leagueTeam",
            case when exists (select 1 from team_staff s where s.team_id = t.id and s.coach_id = $1) then 'Coach' else 'Parent' end as as
       from teams t join player_programs p on p.id = t.program_id and p.kind = 'Season'
      where (exists (select 1 from team_staff s where s.team_id = t.id and s.coach_id = $1)
             or exists (select 1 from team_players tp join season_players g on g.registrant_id = tp.registrant_id
                          join users u on u.coach_id = $1 and u.active
                         where tp.team_id = t.id and u.cell in (g.parent1_cell, g.parent2_cell)
                           and u.email is not null and lower(trim(u.email)) = lower(trim(coalesce(u.verified_email, '')))
                           and exists (select 1 from org_features f where f.org = 'thunder' and f.feature = 'court-players')))
        and (p.ends_on is null or p.ends_on >= $2::date)
      order by p.starts_on nulls first, p.id, t.grade_sort, t.gender, t.name
      limit ${MAX}`,
    [coachId, easternDate(now)],
  );
  return r.rows;
}
