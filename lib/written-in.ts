// Players written in (SPEC.md section 13; Earl, Dec 6): when a League game is scored, its Scorers (lib/scores
// scorableGame) can say a team's players were written in on the scoresheet, with details (required). Each is a roster
// error: a To Do warning (red) for the team's organization and the League's (Owners and Admins) until one of them marks
// it Fixed, which keeps who and when.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { scorableGame } from "./scores";
import { withTx, type Queryable } from "./sql";

type Q = Pick<Queryable, "query">;
type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
export const DETAILS_MAX = 500;

export type WrittenIn = { id: string; matchupId: string; side: "home" | "away"; team: string; details: string; reportedBy: string; reportedAt: string };
export type WrittenInTodo = WrittenIn & { day: string; starts: string | null; home: string; away: string; program: string };

// A League team's organization: its organization's team, a partner's organization, or Thunder's team. Null: stand-alone.
export const TEAM_ORG_SQL = (t: string) =>
  `coalesce((select ot.org from org_teams ot where ot.id = ${t}.org_team_id), (select pa.org_slug from partners pa where pa.id = ${t}.partner_id),
            case when ${t}.thunder_team_id is not null then 'thunder' end)`;

// Report one: the team (home or away) and the details. Checked against who may score the game; in a transaction.
export async function addWrittenIn(deps: Deps, viewer: SessionUser, matchupId: unknown, input: { side?: unknown; details?: unknown }): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(matchupId)) return { ok: false, message: "That game wasn't found." };
  if (input.side !== "home" && input.side !== "away") return { ok: false, message: "Pick the team." };
  const details = typeof input.details === "string" ? input.details.replace(/[ \t]+/g, " ").trim() : "";
  if (!details) return { ok: false, message: "Say which players were written in, and anything else the League should know." };
  if (details.length > DETAILS_MAX) return { ok: false, message: `The details can be up to ${DETAILS_MAX} characters.` };
  const side = input.side;
  return withTx(deps.pool, async (q) => {
    const g = await scorableGame(q, viewer.coachId, matchupId);
    if (!g) return { ok: false as const, message: "Only a Scorer of the gym's organization (or the League's) can report this." };
    const teamId = (side === "home") === (g.home_side === "a") ? g.team_a : g.team_b;
    await q.query(
      `insert into game_written_in (matchup_id, team_id, details, reported_by, reported_by_id, reported_at) values ($1, $2, $3, $4, $5, $6)`,
      [matchupId, teamId, details, `${viewer.firstName} ${viewer.lastName}`, viewer.coachId, deps.now()],
    );
    return { ok: true as const };
  });
}

// Take one off (reported by mistake, not yet fixed): the same people who may report it.
export async function removeWrittenIn(deps: Deps, viewer: SessionUser, id: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(id)) return { ok: false, message: "That wasn't found." };
  return withTx(deps.pool, async (q) => {
    const row = (await q.query<{ matchup_id: string }>("select matchup_id::text from game_written_in where id = $1 for update", [id])).rows[0];
    if (!row) return { ok: false as const, message: "That wasn't found." };
    if (!(await scorableGame(q, viewer.coachId, row.matchup_id))) return { ok: false as const, message: "Only a Scorer of the gym's organization (or the League's) can change this." };
    await q.query("delete from game_written_in where id = $1", [id]);
    return { ok: true as const };
  });
}

// Mark one fixed: an Owner or Admin of the team's organization or of the League's. Read fresh (not memoized): an action.
export async function fixWrittenIn(deps: Deps, viewer: SessionUser, id: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(id)) return { ok: false, message: "That wasn't found." };
  return withTx(deps.pool, async (q) => {
    const r = await q.query<{ may: boolean; fixed: boolean }>(
      `select (acts_as($2, p.org, 'Admin') or coalesce(acts_as($2, ${TEAM_ORG_SQL("t")}, 'Admin'), false)) as may, w.fixed_at is not null as fixed
         from game_written_in w join scenic_matchups m on m.id = w.matchup_id join scenic_programs p on p.id = m.program_id
         join scenic_teams t on t.id = w.team_id
        where w.id = $1 for update of w`,
      [id, viewer.coachId],
    );
    const row = r.rows[0];
    if (!row) return { ok: false as const, message: "That wasn't found." };
    if (!row.may) return { ok: false as const, message: "Only the team's organization or the League (Owners and Admins) can mark this fixed." };
    if (row.fixed) return { ok: true as const };
    await q.query("update game_written_in set fixed_by = $2, fixed_by_id = $3, fixed_at = $4 where id = $1", [
      id,
      `${viewer.firstName} ${viewer.lastName}`,
      viewer.coachId,
      deps.now(),
    ]);
    return { ok: true as const };
  });
}

// These games' reports (fixed ones too, marked), by game then time. Callers check who may see them.
export async function gameWrittenIn(q: Q, matchupIds: string[]): Promise<(WrittenIn & { fixedBy: string | null })[]> {
  if (!matchupIds.length) return [];
  const r = await q.query<{ id: string; matchup_id: string; side: "home" | "away"; team: string; details: string; reported_by: string; reported_at: Date; fixed_by: string | null }>(
    `select w.id::text, w.matchup_id::text, case when (w.team_id = m.team_a) = (coalesce(m.home_side, 'a') = 'a') then 'home' else 'away' end as side,
            t.name as team, w.details, w.reported_by, w.reported_at, w.fixed_by
       from game_written_in w join scenic_matchups m on m.id = w.matchup_id join scenic_teams t on t.id = w.team_id
      where w.matchup_id = any($1::bigint[]) order by w.matchup_id, w.reported_at, w.id`,
    [matchupIds],
  );
  return r.rows.map((x) => ({
    id: x.id,
    matchupId: x.matchup_id,
    side: x.side,
    team: x.team,
    details: x.details,
    reportedBy: x.reported_by,
    reportedAt: x.reported_at.toISOString(),
    fixedBy: x.fixed_by,
  }));
}

// An organization's To Do: the open reports on its own teams, and (a League's organization) on its Leagues' games;
// by game day, newest first. The caller has checked it's for the organization's Owners and Admins.
export async function writtenInTodo(q: Q, org: string): Promise<WrittenInTodo[]> {
  const r = await q.query<{
    id: string;
    matchup_id: string;
    side: "home" | "away";
    team: string;
    details: string;
    reported_by: string;
    reported_at: Date;
    day: string;
    starts: string | null;
    home: string;
    away: string;
    program: string;
  }>(
    `select w.id::text, w.matchup_id::text,
            case when (w.team_id = m.team_a) = (coalesce(m.home_side, 'a') = 'a') then 'home' else 'away' end as side,
            t.name as team, w.details, w.reported_by, w.reported_at, m.day::text, to_char(m.starts, 'HH24:MI') as starts,
            case when coalesce(m.home_side, 'a') = 'a' then ta.name else tb.name end as home,
            case when coalesce(m.home_side, 'a') = 'a' then tb.name else ta.name end as away, p.name as program
       from game_written_in w join scenic_matchups m on m.id = w.matchup_id join scenic_programs p on p.id = m.program_id
       join scenic_teams t on t.id = w.team_id join scenic_teams ta on ta.id = m.team_a join scenic_teams tb on tb.id = m.team_b
      where w.fixed_at is null and (p.org = $1 or ${TEAM_ORG_SQL("t")} = $1)
      order by m.day desc, m.starts nulls last, w.reported_at, w.id`,
    [org],
  );
  return r.rows.map((x) => ({
    id: x.id,
    matchupId: x.matchup_id,
    side: x.side,
    team: x.team,
    details: x.details,
    reportedBy: x.reported_by,
    reportedAt: x.reported_at.toISOString(),
    day: x.day,
    starts: x.starts,
    home: x.home,
    away: x.away,
    program: x.program,
  }));
}
