// Roster differences (Earl, Dec 10): a team's League roster (the snapshot at its 1st game, lib/roster-snapshot.ts) against
// its current team roster (where it's kept: the organization's team, Thunder's, or the League team page). Players are
// matched by first and last name (case and spaces ignored). Only Leagues that haven't ended. Read only.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { withTx, type Queryable } from "./sql";

export type RosterDiff = {
  teamId: string; // the League team (scenic_teams)
  team: string;
  programId: string;
  program: string; // the League
  href: string; // the team's page, where its current roster is kept
  notOnTeam: string[]; // on the League roster, not on the team now
  notOnLeague: string[]; // on the team now, not on the League roster
  mayAccept: boolean; // the viewer may make the League roster match (the League's Owners, Admins and Directors of Programs)
};

// Who may fix a League roster (as lib/roster-snapshot.ts): $2 the viewer, p the program.
const FIXER = `(acts_as($2, p.org, 'Admin') or (has_role($2, p.org, 'Director')
  and exists (select 1 from active_director_areas a where a.coach_id = $2 and a.org = p.org and a.area = 'teams')))`;

// The team's current roster where it's kept ($1 the League team), with what a League roster keeps.
const CURRENT = `
  select tp.first_name, tp.last_name, tp.grade::text as grade, nullif(u.number, '') as jersey, g.birthdate
    from scenic_teams t join team_players tp on tp.team_id = t.thunder_team_id
    left join team_uniforms u on u.team_id = tp.team_id and u.registrant_id = tp.registrant_id
    left join lateral (select birthdate from registrations where registrant_id = tp.registrant_id and birthdate is not null limit 1) g on true
   where t.id = $1
  union all
  select op.first_name, op.last_name, op.grade::text, op.jersey, op.birthdate
    from scenic_teams t join org_team_players op on op.team_id = t.org_team_id where t.id = $1
  union all
  select sp.first_name, sp.last_name, sp.grade::text, sp.jersey, sp.birthdate
    from scenic_teams t join scenic_team_players sp on sp.team_id = t.id
   where t.id = $1 and t.org_team_id is null and t.thunder_team_id is null`;

const key = (a: string, b: string) => `lower(btrim(${a})) || '|' || lower(btrim(${b}))`;

// `where`: which snapshots (alias s = scenic_roster_snapshots, p = scenic_programs, t = scenic_teams, ot = org_teams).
async function diffs(q: Pick<Queryable, "query">, viewer: SessionUser, where: string, params: unknown[], now: Date): Promise<RosterDiff[]> {
  const r = await q.query<RosterDiff>(
    `with snaps as (
       select s.team_id, s.program_id, p.name as program, t.name as team, ${FIXER} as may,
              case when t.org_team_id is not null then '/org/' || ot.org || '/teams/' || t.org_team_id
                   when t.thunder_team_id is not null then '/org/thunder/teams/' || t.thunder_team_id
                   else '/org/scenic-city/teams/' || t.id end as href
         from scenic_roster_snapshots s
         join scenic_programs p on p.id = s.program_id
         join scenic_teams t on t.id = s.team_id
         left join org_teams ot on ot.id = t.org_team_id
        where p.ends_on >= ($1::timestamptz at time zone 'America/New_York')::date and (${where})
     ),
     league as (
       select x.team_id, x.program_id, x.first_name || ' ' || x.last_name as name, ${key("x.first_name", "x.last_name")} as k
         from scenic_snapshot_players x join snaps n on n.team_id = x.team_id and n.program_id = x.program_id
        where x.removed_by is null
     ),
     cur as (
       select t.id as team_id, x.first_name || ' ' || x.last_name as name, ${key("x.first_name", "x.last_name")} as k
         from scenic_teams t join org_team_players x on x.team_id = t.org_team_id
        where t.id in (select team_id from snaps)
       union all
       select t.id, x.first_name || ' ' || x.last_name, ${key("x.first_name", "x.last_name")}
         from scenic_teams t join team_players x on x.team_id = t.thunder_team_id
        where t.id in (select team_id from snaps)
       union all
       select t.id, x.first_name || ' ' || x.last_name, ${key("x.first_name", "x.last_name")}
         from scenic_teams t join scenic_team_players x on x.team_id = t.id
        where t.org_team_id is null and t.thunder_team_id is null and t.id in (select team_id from snaps)
     )
     select * from (
       select n.team_id::text as "teamId", n.team, n.may as "mayAccept", n.program_id::text as "programId", n.program, n.href,
              coalesce((select json_agg(l.name order by l.k) from league l
                         where l.team_id = n.team_id and l.program_id = n.program_id
                           and not exists (select 1 from cur c where c.team_id = l.team_id and c.k = l.k)), '[]') as "notOnTeam",
              coalesce((select json_agg(c.name order by c.k) from cur c
                         where c.team_id = n.team_id
                           and not exists (select 1 from league l where l.team_id = c.team_id and l.program_id = n.program_id and l.k = c.k)), '[]') as "notOnLeague"
         from snaps n
     ) d
     where json_array_length(d."notOnTeam") > 0 or json_array_length(d."notOnLeague") > 0
     order by lower(d.team), lower(d.program)`,
    [now, viewer.coachId, ...params],
  );
  return r.rows;
}

// One team's differences, for its page (the League team id; null: it plays in no League).
export async function teamRosterDiffs(q: Pick<Queryable, "query">, viewer: SessionUser, teamId: string | null, now: Date): Promise<RosterDiff[]> {
  if (!teamId || !isId(teamId)) return [];
  return diffs(q, viewer, "s.team_id = $3::bigint", [teamId], now);
}

// For an organization's At a Glance: a League's teams in its Leagues, and the organization's own teams (Thunder's too).
// The caller checks the viewer may see them (its Owners, Admins and Directors of Teams).
export async function orgRosterDiffs(q: Pick<Queryable, "query">, viewer: SessionUser, org: string, now: Date): Promise<RosterDiff[]> {
  return diffs(q, viewer, "p.org = $3 or ot.org = $3 or ($3 = 'thunder' and t.thunder_team_id is not null)", [org], now);
}

const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const nameKey = (a: string, b: string) => `${a.trim().toLowerCase()}|${b.trim().toLowerCase()}`;

// Accept changes (Earl, Dec 10): the League roster becomes the team's current roster. Players no longer on the team are
// taken off (kept, crossed out, with who); players new to the team are added (or put back if they'd been taken off), with
// their grade, number and birthdate. The League's Owners, Admins and Directors of Programs only; one transaction.
export async function acceptRosterDiff(
  deps: { pool: Pool; now: () => Date },
  viewer: SessionUser,
  programId: unknown,
  teamId: unknown,
): Promise<{ ok: true; added: number; removed: number } | { ok: false; message: string }> {
  if (!isId(programId) || !isId(teamId)) return { ok: false, message: "That League roster wasn't found." };
  const who = `${viewer.firstName} ${viewer.lastName}`;
  return withTx(deps.pool, async (q) => {
    const s = await q.query<{ may: boolean }>(
      `select ${FIXER} as may from scenic_roster_snapshots s join scenic_programs p on p.id = s.program_id
        where s.program_id = $1 and s.team_id = $3 for update of s`,
      [programId, viewer.coachId, teamId],
    );
    if (!s.rows.length) return { ok: false as const, message: "That League roster wasn't found." };
    if (!s.rows[0].may) return { ok: false as const, message: "Only the League's Owners, Admins and Directors of Programs can change a League roster." };
    type Row = { first_name: string; last_name: string; grade: string | null; jersey: string | null; birthdate: string | null };
    const current = (await q.query<Row>(`select first_name, last_name, grade, jersey, to_char(birthdate, 'YYYY-MM-DD') as birthdate from (${CURRENT}) c`, [teamId]))
      .rows;
    const league = (
      await q.query<{ id: string; first_name: string; last_name: string; removed: boolean }>(
        "select id::text, first_name, last_name, removed_by is not null as removed from scenic_snapshot_players where program_id = $1 and team_id = $2",
        [programId, teamId],
      )
    ).rows;
    const now = deps.now();
    const onTeam = new Set(current.map((c) => nameKey(c.first_name, c.last_name)));
    const on = new Map(league.filter((l) => !l.removed).map((l) => [nameKey(l.first_name, l.last_name), l]));
    const off = new Map(league.filter((l) => l.removed).map((l) => [nameKey(l.first_name, l.last_name), l]));
    let removed = 0;
    let added = 0;
    for (const [k, l] of on)
      if (!onTeam.has(k)) {
        await q.query("update scenic_snapshot_players set removed_by = $2, removed_at = $3 where id = $1", [l.id, who, now]);
        removed++;
      }
    const done = new Set<string>();
    for (const c of current) {
      const k = nameKey(c.first_name, c.last_name);
      if (on.has(k) || done.has(k)) continue;
      done.add(k);
      const back = off.get(k);
      if (back) await q.query("update scenic_snapshot_players set removed_by = null, removed_at = null, added_by = $2, added_at = $3 where id = $1", [back.id, who, now]);
      else
        await q.query(
          `insert into scenic_snapshot_players (program_id, team_id, first_name, last_name, grade, jersey, birthdate, added_by, added_at)
           values ($1, $2, $3, $4, $5, $6, $7::date, $8, $9)`,
          [programId, teamId, c.first_name, c.last_name, c.grade, c.jersey, c.birthdate, who, now],
        );
      added++;
    }
    return { ok: true as const, added, removed };
  });
}
