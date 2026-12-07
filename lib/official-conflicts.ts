// Officials' team conflicts (SPEC.md section 14; Earl, Dec 6): an official marks a League team they shouldn't officiate
// (a family member on it, they coach it...) and says what the conflict is. Their officials group's assigners see it on
// the board (the team's games turn red with the reason), and assignOfficial won't put them on that team's games. The
// official adds and removes their own (never while someone views as them).
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { gradeLabel } from "./scenic-teams";
import type { Queryable } from "./sql";
import { easternDate } from "./time";

type Q = Pick<Queryable, "query">;
type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
export const CONFLICT_MAX = 200;

export type ConflictTeam = { id: string; label: string; group: string };
export type MyConflict = { id: string; teamId: string; team: string; reason: string };

// A League team's name with its grade, gender, level and organization: "Magic · 5th Boys COMP · Hixson Hoops".
const ORG_SQL = `coalesce((select o.name from org_teams ot join organizations o on o.slug = ot.org where ot.id = t.org_team_id),
  case when t.thunder_team_id is not null then 'Thunder' end, (select pa.name from partners pa where pa.id = t.partner_id))`;
const TEAM_SQL = `t.name || ' · ' || '%G%' || ' ' || t.gender || ' ' || t.level || coalesce(' · ' || ${ORG_SQL}, '')`;
const label = (r: { label: string; grade_low: number; grade: number }) => r.label.replace("%G%", gradeLabel(r.grade_low, r.grade));

// The teams an official can pick: those in the Leagues (not ended) of the organizations their officials groups officiate
// for (approved in CourtSync), each Grade as a group ("Winter League · 5th Boys COMP"), teams by name.
const CONNECTED = `select t.id from scenic_teams t
   join scenic_registrations g on g.team_id = t.id and g.removed_by is null
   join scenic_programs p on p.id = g.program_id and p.ends_on >= $2::date
   join officiating_partnerships op on op.for_org = p.org and op.status = 'approved'
   join org_officials oo on oo.org = op.officials_org and oo.coach_id = $1`;
export async function conflictTeams(q: Q, coachId: string, today: string): Promise<ConflictTeam[]> {
  const r = await q.query<{ id: string; team: string; org: string | null; program: string; gender: string; grade_low: number; grade: number; level: string }>(
    `select distinct on (p.name, t.grade, t.gender, t.level, lower(t.name), t.id) t.id::text, t.name as team, ${ORG_SQL} as org,
            p.name as program, t.gender, t.grade_low, t.grade, t.level
       from scenic_teams t
       join scenic_registrations g on g.team_id = t.id and g.removed_by is null
       join scenic_programs p on p.id = g.program_id and p.ends_on >= $2::date
      where t.id in (${CONNECTED})
      order by p.name, t.grade, t.gender, t.level, lower(t.name), t.id`,
    [coachId, today],
  );
  return r.rows.map((x) => ({ id: x.id, label: x.org ? `${x.team} · ${x.org}` : x.team, group: `${x.program} · ${gradeLabel(x.grade_low, x.grade)} ${x.gender} ${x.level}` }));
}

export async function myConflicts(q: Q, coachId: string): Promise<MyConflict[]> {
  const r = await q.query<{ id: string; team_id: string; label: string; grade_low: number; grade: number; reason: string }>(
    `select c.id::text, t.id::text as team_id, ${TEAM_SQL} as label, t.grade_low, t.grade, c.reason
       from official_conflicts c join scenic_teams t on t.id = c.team_id
      where c.coach_id = $1 order by lower(t.name), c.id`,
    [coachId],
  );
  return r.rows.map((x) => ({ id: x.id, teamId: x.team_id, team: label(x), reason: x.reason }));
}

// Only someone who officiates (in an officials group) marks conflicts.
export async function addConflict(deps: Deps, viewer: SessionUser, teamId: unknown, text: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(teamId)) return { ok: false, message: "Pick the team." };
  const reason = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  if (!reason) return { ok: false, message: "Say what the conflict is (for example: my son plays on this team)." };
  if (reason.length > CONFLICT_MAX) return { ok: false, message: `Up to ${CONFLICT_MAX} characters.` };
  const official = await deps.pool.query("select 1 from org_officials where coach_id = $1 limit 1", [viewer.coachId]);
  if (!official.rowCount) return { ok: false, message: "Only officials mark team conflicts." };
  const team = await deps.pool.query(`select 1 where $3::bigint in (${CONNECTED})`, [viewer.coachId, easternDate(deps.now()), teamId]);
  if (!team.rowCount) return { ok: false, message: "Pick a team in a League your officials group officiates." };
  await deps.pool.query(
    `insert into official_conflicts (coach_id, team_id, reason, added_at) values ($1, $2, $3, $4)
     on conflict (coach_id, team_id) do update set reason = excluded.reason, added_at = excluded.added_at`,
    [viewer.coachId, teamId, reason, deps.now()],
  );
  return { ok: true };
}

export async function removeConflict(deps: Deps, viewer: SessionUser, id: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(id)) return { ok: false, message: "That wasn't found." };
  const r = await deps.pool.query("delete from official_conflicts where id = $1 and coach_id = $2", [id, viewer.coachId]);
  return r.rowCount ? { ok: true } : { ok: false, message: "That wasn't found." };
}

// For the board: each official's conflicting games among these League game keys ('m34'), with the reason.
export async function boardConflicts(q: Q, coachIds: string[], gameKeys: string[]): Promise<Record<string, Record<string, string>>> {
  const ids = gameKeys.filter((k) => /^m\d+$/.test(k)).map((k) => k.slice(1));
  const out: Record<string, Record<string, string>> = {};
  if (!coachIds.length || !ids.length) return out;
  const r = await q.query<{ coach_id: string; key: string; team: string; reason: string }>(
    `select c.coach_id, 'm' || m.id as key, t.name as team, c.reason
       from official_conflicts c join scenic_teams t on t.id = c.team_id
       join scenic_matchups m on c.team_id in (m.team_a, m.team_b)
      where c.coach_id = any($1) and m.id = any($2::bigint[])`,
    [coachIds, ids],
  );
  for (const x of r.rows) (out[x.coach_id] ??= {})[x.key] = `${x.team}: ${x.reason}`;
  return out;
}

// assignOfficial's check: the official's conflict with this League game, if any ("Magic: my son plays").
export async function conflictWith(q: Q, coachId: string, gameKey: string): Promise<string | null> {
  if (!/^m\d+$/.test(gameKey)) return null;
  const r = await q.query<{ team: string; reason: string }>(
    `select t.name as team, c.reason from official_conflicts c join scenic_teams t on t.id = c.team_id
       join scenic_matchups m on c.team_id in (m.team_a, m.team_b)
      where c.coach_id = $1 and m.id = $2 limit 1`,
    [coachId, gameKey.slice(1)],
  );
  return r.rows[0] ? `${r.rows[0].team}: ${r.rows[0].reason}` : null;
}
