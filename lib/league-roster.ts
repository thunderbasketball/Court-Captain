// A League team's roster and staff (SPEC.md section 14), on its League team page: Scenic City's League teams kept here
// (the FastBreak club's, outside clubs', Solo teams). Its coach (Head or Assistant) and Scenic City's Directors of Programs,
// Owners and Admins add and remove players (first and last name, grade, jersey number, birthdate) and its other staff
// (Assistant Coach, who gets a login like an organization's; Manager and Team Parent: name, cell, email, contact only). An organization's or Thunder's team
// keeps its roster and staff there. Checked here, on the server; who did it recorded. Names are letters only (no formulas).
import { twoAssistants } from "./staff-limits";
import { gradeStr } from "./team-names";
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { cleanEmail, cleanName } from "./auth/validate";
import { isOrgAdmin, orgHasArea } from "./org-admin";
import { cleanInfo, saveInfo, birthdateOf, checkImportRows, cleanPlayer, gradeOf, importStatus, parsePlayerRows, withWarnings, type ImportLayout, type PlayerImportRow, type PreviewRow } from "./org-rosters";
import { normalizeCell } from "./phone";
import { TEAM_COACHES } from "./scenic-programs";
import { dropScenicCoachIfIdle } from "./scenic-teams";
import { withTx, type Queryable } from "./sql";
import { STAFF_ROLES } from "./team-signup";
import { matchOrCreateUser } from "./user-match";

type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const ORG = "scenic-city";
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const notAllowed = "Only the team's coaches, its Team Manager or a Scenic City Director of Teams can change this.";

export type LeaguePlayer = { id: string; first: string; last: string; grade: number | null; jersey: string | null; birthdate: string | null; addedBy: string };

// Whether this team's roster and staff are kept here and the viewer may change them: its coaches and Team Manager (as on
// an organization's team), Scenic City's Directors of Teams and Admins. `removing` a player: not the Team Manager.
export async function mayManageLeagueTeam(q: Pick<Queryable, "query">, viewer: SessionUser, teamId: string, removing = false): Promise<boolean> {
  if (!isId(teamId)) return false;
  const r = await q.query<{ kept: boolean; coach: boolean; manager: boolean }>(
    `select (t.org_team_id is null and t.thunder_team_id is null) as kept,
            (t.coach_id = $2 or t.owner_coach_id = $2
             or exists (select 1 from json_array_elements(${TEAM_COACHES}) x(c) where x.c->>'key' = 'u:' || $2)) as coach,
            exists (select 1 from scenic_team_staff s where s.team_id = t.id and s.role = 'Manager' and s.coach_id = $2) as manager
       from scenic_teams t where t.id = $1`,
    [teamId, viewer.coachId],
  );
  const t = r.rows[0];
  if (!t?.kept) return false;
  return t.coach || (t.manager && !removing) || (await orgHasArea(q, viewer.coachId, ORG, "teams")) || (await isOrgAdmin(q, viewer.coachId, ORG));
}

// Who may change this staff spot (the same on every organization's teams): Scenic City's Owners, Admins and Directors of
// Teams and the team's Head Coach or Solo owner any; its Assistant Coach, the Manager and Team Parent.
async function mayChangeStaff(q: Pick<Queryable, "query">, viewer: SessionUser, teamId: string, role: string): Promise<boolean> {
  if (!(await mayManageLeagueTeam(q, viewer, teamId))) return false;
  if (role !== "AsstCoach" && role !== "AsstCoach2") return true;
  if ((await orgHasArea(q, viewer.coachId, ORG, "teams")) || (await isOrgAdmin(q, viewer.coachId, ORG))) return true;
  const r = await q.query("select 1 from scenic_teams where id = $1 and (coach_id = $2 or owner_coach_id = $2)", [teamId, viewer.coachId]);
  return !!r.rowCount;
}

// The roster, by jersey number (none last), then name.
export async function leagueRoster(q: Pick<Queryable, "query">, teamId: string): Promise<LeaguePlayer[]> {
  const r = await q.query<LeaguePlayer>(
    `select id::text, first_name as first, last_name as last, grade, jersey, to_char(birthdate, 'YYYY-MM-DD') as birthdate, added_by as "addedBy"
       from scenic_team_players where team_id = $1
      order by jersey::int nulls last, lower(last_name), lower(first_name)`,
    [teamId],
  );
  return r.rows;
}

// The roster of a League team kept elsewhere (an organization's team, or Thunder's), read only, for its page here: name,
// number and grade, by number then name. Empty for a team kept here (leagueRoster). Who may see it: the page checks.
export type KeptPlayer = { key: string; first: string; last: string; jersey: string | null; grade: number | null };
export async function keptRoster(q: Pick<Queryable, "query">, teamId: string): Promise<KeptPlayer[]> {
  const r = await q.query<KeptPlayer>(
    `select 'o' || x.id as key, x.first_name as first, x.last_name as last, x.jersey, x.grade::int as grade
       from scenic_teams t join org_team_players x on x.team_id = t.org_team_id where t.id = $1
     union all
     select 't' || x.registrant_id, x.first_name, x.last_name, nullif(un.number, ''), x.grade_sort
       from scenic_teams t join team_players x on x.team_id = t.thunder_team_id
       left join team_uniforms un on un.team_id = x.team_id and un.registrant_id = x.registrant_id
      where t.id = $1`,
    [teamId],
  );
  return r.rows.sort(
    (a, b) =>
      (a.jersey && /^\d+$/.test(a.jersey) ? Number(a.jersey) : 1000) - (b.jersey && /^\d+$/.test(b.jersey) ? Number(b.jersey) : 1000) ||
      a.last.toLowerCase().localeCompare(b.last.toLowerCase()) ||
      a.first.toLowerCase().localeCompare(b.first.toLowerCase()),
  );
}

export async function addLeaguePlayer(
  deps: Deps,
  viewer: SessionUser,
  teamId: unknown,
  input: { first?: unknown; last?: unknown; grade?: unknown; jersey?: unknown; birthdate?: unknown },
): Promise<Result<{ id: string }>> {
  if (!isId(teamId)) return { ok: false, message: "That team wasn't found." };
  const first = cleanName(input.first);
  const last = cleanName(input.last);
  if (!first || !last) return { ok: false, message: "Enter the player's first and last name (letters only)." };
  const grade = input.grade === undefined || input.grade === "" ? null : gradeOf(input.grade);
  if (input.grade && grade === null) return { ok: false, message: "Grade: K through 12." };
  const jersey = typeof input.jersey === "string" && input.jersey.trim() ? input.jersey.trim() : null;
  if (jersey && !/^[0-9]{1,2}$/.test(jersey)) return { ok: false, message: "Jersey: a number from 0 to 99." };
  const birthdate = birthdateOf(input.birthdate);
  if (birthdate === undefined) return { ok: false, message: "Birthdate: a date like 5/3/2014" };
  if (!(await mayManageLeagueTeam(deps.pool, viewer, teamId))) return { ok: false, message: notAllowed };
  const r = await deps.pool.query<{ id: string }>(
    `insert into scenic_team_players (team_id, first_name, last_name, grade, jersey, birthdate, added_by, added_at)
     values ($1, $2, $3, $4, $5, $6::date, $7, $8) returning id::text`,
    [teamId, first, last, grade, jersey, birthdate, by(viewer), deps.now()],
  );
  return { ok: true, id: r.rows[0].id };
}

// Many at once, like an organization's Import players (the same columns, Preview and fixes).
async function leaguePreview(deps: Deps, viewer: SessionUser, teamId: unknown, parsed: PlayerImportRow[] | string): Promise<Result<{ rows: PreviewRow[] }>> {
  if (!isId(teamId) || !(await mayManageLeagueTeam(deps.pool, viewer, teamId))) return { ok: false, message: notAllowed };
  if (typeof parsed === "string") return { ok: false, message: parsed };
  const have = await deps.pool.query<{ k: string }>("select lower(first_name) || ' ' || lower(last_name) as k from scenic_team_players where team_id = $1", [teamId]);
  return { ok: true, rows: await withWarnings(deps, { teamId }, importStatus(parsed, new Set(have.rows.map((r) => r.k)))) };
}
export async function previewLeagueImport(deps: Deps, viewer: SessionUser, teamId: unknown, text: unknown, layout?: ImportLayout) {
  if (typeof text !== "string" || !text.trim() || text.length > 50_000) return { ok: false as const, message: "Paste your players or choose a CSV file." };
  return leaguePreview(deps, viewer, teamId, parsePlayerRows(text, layout));
}
export async function previewLeagueRows(deps: Deps, viewer: SessionUser, teamId: unknown, rows: unknown) {
  return leaguePreview(deps, viewer, teamId, checkImportRows(rows));
}
export async function importLeagueRows(deps: Deps, viewer: SessionUser, teamId: unknown, rows: unknown): Promise<Result<{ added: string[]; skipped: string[] }>> {
  if (!isId(teamId) || !(await mayManageLeagueTeam(deps.pool, viewer, teamId))) return { ok: false, message: notAllowed };
  const parsed = checkImportRows(rows);
  if (typeof parsed === "string") return { ok: false, message: parsed };
  return withTx(deps.pool, async (q) => {
    if (!(await q.query("select 1 from scenic_teams where id = $1 for update", [teamId])).rowCount)
      return { ok: false as const, message: "That team wasn't found." };
    const added: string[] = [];
    const skipped: string[] = [];
    for (const raw of parsed) {
      const p = cleanPlayer(raw);
      const name = `${raw.first} ${raw.last}`.trim();
      if (typeof p === "string") {
        skipped.push(`${name}: ${p}`);
        continue;
      }
      const there = await q.query<{ same: boolean }>(
        `select (lower(first_name) = lower($2) and lower(last_name) = lower($3)) as same from scenic_team_players
          where team_id = $1 and ((lower(first_name) = lower($2) and lower(last_name) = lower($3)) or jersey = $4) order by 1 desc`,
        [teamId, p.first, p.last, p.jersey],
      );
      if (there.rows[0]) {
        skipped.push(there.rows[0].same ? `${name}: already on the team` : `${name}: #${p.jersey} is taken`);
        continue;
      }
      await q.query(
        `insert into scenic_team_players (team_id, first_name, last_name, grade, jersey, birthdate, added_by, added_at)
         values ($1, $2, $3, $4, $5, $6::date, $7, $8)`,
        [teamId, p.first, p.last, p.grade, p.jersey, p.birthdate, by(viewer), deps.now()],
      );
      added.push(`${p.first} ${p.last}`);
    }
    return { ok: true as const, added, skipped };
  });
}

// Fill in (or fix) a player's birthdate.
export async function setLeagueBirthdate(deps: Deps, viewer: SessionUser, teamId: unknown, playerId: unknown, birthdate: unknown): Promise<Result> {
  if (!isId(teamId) || !isId(playerId) || !(await mayManageLeagueTeam(deps.pool, viewer, teamId))) return { ok: false, message: notAllowed };
  const b = birthdateOf(birthdate);
  if (!b) return { ok: false, message: "Enter a birthdate like 5/3/2014." };
  const r = await deps.pool.query("update scenic_team_players set birthdate = $3::date where id = $1 and team_id = $2", [playerId, teamId, b]);
  return r.rowCount ? { ok: true } : { ok: false, message: "That player isn't on this team." };
}

// Fix a player's name or grade; who did it is recorded.
export async function setLeaguePlayerInfo(
  deps: Deps,
  viewer: SessionUser,
  teamId: unknown,
  playerId: unknown,
  input: { first?: unknown; last?: unknown; grade?: unknown },
): Promise<Result> {
  if (!isId(teamId) || !isId(playerId) || !(await mayManageLeagueTeam(deps.pool, viewer, teamId))) return { ok: false, message: notAllowed };
  const c = cleanInfo(input);
  if (typeof c === "string") return { ok: false, message: c };
  return withTx(deps.pool, async (q) => {
    if (!(await q.query("select 1 from scenic_teams where id = $1 for update", [teamId])).rowCount)
      return { ok: false as const, message: "That team wasn't found." };
    return saveInfo(q, "scenic_team_players", teamId, playerId, c, by(viewer), deps.now());
  });
}

export async function removeLeaguePlayer(deps: Deps, viewer: SessionUser, playerId: unknown): Promise<Result> {
  if (!isId(playerId)) return { ok: false, message: "That player wasn't found." };
  const p = await deps.pool.query<{ team: string }>("select team_id::text as team from scenic_team_players where id = $1", [playerId]);
  if (!p.rows[0]) return { ok: true }; // already gone
  if (!(await mayManageLeagueTeam(deps.pool, viewer, p.rows[0].team, true)))
    return { ok: false, message: "Only the team's coaches or a Scenic City Director of Teams can remove a player." };
  await deps.pool.query("delete from scenic_team_players where id = $1", [playerId]);
  return { ok: true };
}

// Add or replace one of its other staff: one per role, adding one again replaces them; Kindergarten and 1st Grade teams
// take 2 Assistant Coaches (the second kept as 'AsstCoach2'; lib/staff-limits.ts): with both filled, remove one first.
export async function saveLeagueStaff(
  deps: Deps,
  viewer: SessionUser,
  teamId: unknown,
  input: { role?: unknown; first?: unknown; last?: unknown; cell?: unknown; email?: unknown },
): Promise<Result> {
  if (!isId(teamId)) return { ok: false, message: "That team wasn't found." };
  const role = STAFF_ROLES.find((r) => r.key === input.role);
  if (!role) return { ok: false, message: "Pick Assistant Coach, Manager or Team Parent." };
  const first = cleanName(input.first);
  const last = cleanName(input.last);
  if (!first || !last) return { ok: false, message: `${role.label}: enter a first and last name (letters only).` };
  const cell = typeof input.cell === "string" ? normalizeCell(input.cell) : null;
  if (!cell) return { ok: false, message: `${role.label}: enter a 10-digit cell number.` };
  const email = typeof input.email === "string" && input.email.trim() ? cleanEmail(input.email) : null;
  if (typeof input.email === "string" && input.email.trim() && !email) return { ok: false, message: `${role.label}: check the email.` };
  if (!(await mayChangeStaff(deps.pool, viewer, teamId, role.key))) return { ok: false, message: notAllowed };
  return withTx(deps.pool, async (q) => {
    const grade = (await q.query<{ grade: number }>("select grade from scenic_teams where id = $1 for update", [teamId])).rows[0]?.grade;
    let key: string = role.key;
    if (role.key === "AsstCoach" && grade != null && twoAssistants([gradeStr(grade)])) {
      const held = await q.query<{ role: string; cell: string; who: string }>(
        "select role, cell, first_name || ' ' || last_name as who from scenic_team_staff where team_id = $1 and role in ('AsstCoach', 'AsstCoach2') order by role",
        [teamId],
      );
      const same = held.rows.find((x) => x.cell === cell); // the same person again: update them
      if (same) key = same.role;
      else if (held.rows.length >= 2)
        return { ok: false as const, message: `This team already has 2 Assistant Coaches (${held.rows.map((x) => x.who).join(" and ")}). Remove one first.` };
      else key = held.rows.some((x) => x.role === "AsstCoach") ? "AsstCoach2" : "AsstCoach";
    }
    const was = (await q.query<{ coach_id: string | null }>("select coach_id from scenic_team_staff where team_id = $1 and role = $2", [teamId, key])).rows[0];
    // Everyone on its staff logs in with this cell and sees the team as their role there (Assistant Coach, Manager, Team
    // Parent), like an organization's team; an Assistant Coach also holds the League's Coach role.
    const m = await matchOrCreateUser(q, { first, last, cell, email }, deps.now());
    if ("error" in m) return { ok: false as const, message: m.error };
    const coachId: string = m.coachId;
    if (email) await q.query("update users set email = $2 where coach_id = $1 and email is null", [coachId, email]);
    if (role.key === "AsstCoach")
      await q.query("select set_role($1, $2, 'Coach', true, $3), set_role($1, $2, 'Request', false, $3)", [coachId, ORG, by(viewer)]);
    await q.query(
      `insert into scenic_team_staff (team_id, role, first_name, last_name, cell, email, added_by, added_at, coach_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (team_id, role) do update set first_name = excluded.first_name, last_name = excluded.last_name, cell = excluded.cell,
         email = excluded.email, added_by = excluded.added_by, added_at = excluded.added_at, coach_id = excluded.coach_id`,
      [teamId, key, first, last, cell, email, by(viewer), deps.now(), coachId],
    );
    if (was?.coach_id && was.coach_id !== coachId) await dropScenicCoachIfIdle(q, was.coach_id, by(viewer));
    return { ok: true as const };
  });
}

// An Assistant Coach by their cell too (a Kindergarten or 1st Grade team may have 2).
export async function removeLeagueStaff(deps: Deps, viewer: SessionUser, teamId: unknown, role: unknown, cell?: unknown): Promise<Result> {
  if (!isId(teamId) || !STAFF_ROLES.some((r) => r.key === role)) return { ok: false, message: "That staff member wasn't found." };
  if (!(await mayChangeStaff(deps.pool, viewer, teamId, String(role)))) return { ok: false, message: notAllowed };
  return withTx(deps.pool, async (q) => {
    const d =
      role === "AsstCoach" && typeof cell === "string" && cell
        ? await q.query<{ coach_id: string | null }>(
            "delete from scenic_team_staff where team_id = $1 and role in ('AsstCoach', 'AsstCoach2') and cell = $2 returning coach_id",
            [teamId, normalizeCell(cell) ?? cell],
          )
        : await q.query<{ coach_id: string | null }>("delete from scenic_team_staff where team_id = $1 and role = $2 returning coach_id", [teamId, role]);
    await dropScenicCoachIfIdle(q, d.rows[0]?.coach_id ?? null, by(viewer)); // not coaching here any more
    return { ok: true as const };
  });
}

// Scenic City's own staff: its Owners and Admins and Directors of Teams (they correct anyone on a League team's staff).
const leagueStaffer = async (q: Pick<Queryable, "query">, viewer: SessionUser) =>
  (await orgHasArea(q, viewer.coachId, ORG, "teams")) || (await isOrgAdmin(q, viewer.coachId, ORG));

// Correct one person on a League team's staff (wrong name, cell or email). `role` and `cell` say who it is now (an
// Assistant Coach by their cell). The same cell: the same person, their details fixed (League staff also fix the name on
// their login, which is their phone's); a new cell: someone else in that spot (their login made if new). The Head Coach:
// League staff, or the Solo owner, only. Who changed it is kept.
export async function editLeagueStaff(
  deps: Deps,
  viewer: SessionUser,
  teamId: unknown,
  who: { role?: unknown; cell?: unknown },
  input: { first?: unknown; last?: unknown; cell?: unknown; email?: unknown },
): Promise<Result> {
  if (!isId(teamId)) return { ok: false, message: "That team wasn't found." };
  const role = who.role === "HeadCoach" ? "HeadCoach" : STAFF_ROLES.find((r) => r.key === who.role)?.key;
  if (!role) return { ok: false, message: "That staff member wasn't found." };
  const label = role === "HeadCoach" ? "Head Coach" : STAFF_ROLES.find((r) => r.key === role)!.label;
  const first = cleanName(input.first);
  const last = cleanName(input.last);
  if (!first || !last) return { ok: false, message: `${label}: enter a first and last name (letters only).` };
  const cell = typeof input.cell === "string" ? normalizeCell(input.cell) : null;
  if (!cell) return { ok: false, message: `${label}: enter a 10-digit cell number.` };
  const email = typeof input.email === "string" && input.email.trim() ? cleanEmail(input.email) : null;
  if (typeof input.email === "string" && input.email.trim() && !email) return { ok: false, message: `${label}: check the email.` };
  const staffer = await leagueStaffer(deps.pool, viewer);
  if (role === "HeadCoach") {
    const own = await deps.pool.query("select 1 from scenic_teams where id = $1 and owner_coach_id = $2", [teamId, viewer.coachId]);
    if (!(await mayManageLeagueTeam(deps.pool, viewer, teamId)) || !(staffer || own.rowCount))
      return { ok: false, message: "Only Scenic City's staff can change a team's Head Coach." };
  } else if (!(await mayChangeStaff(deps.pool, viewer, teamId, role))) return { ok: false, message: notAllowed };
  return withTx(deps.pool, async (q) => {
    // The login it is now, and the cell it has.
    let was: { coach_id: string | null; cell: string | null; key: string } | undefined;
    if (role === "HeadCoach") {
      const t = (await q.query<{ coach_id: string | null; cell: string | null }>(
        "select t.coach_id, u.cell from scenic_teams t left join users u on u.coach_id = t.coach_id where t.id = $1 for update of t",
        [teamId],
      )).rows[0];
      if (t) was = { ...t, key: "HeadCoach" };
    } else {
      const held = await q.query<{ coach_id: string | null; cell: string; role: string }>(
        "select coach_id, cell, role from scenic_team_staff where team_id = $1 and (role = $2 or ($2 = 'AsstCoach' and role = 'AsstCoach2')) for update",
        [teamId, role],
      );
      const old = typeof who.cell === "string" ? normalizeCell(who.cell) : null;
      const row = held.rows.find((x) => x.cell === old) ?? (held.rows.length === 1 ? held.rows[0] : undefined);
      if (row) was = { coach_id: row.coach_id, cell: row.cell, key: row.role };
    }
    if (!was) return { ok: false as const, message: "That staff member wasn't found." };
    const same = was.cell === cell;
    // The login with that cell (a staff row may not be tied to it yet).
    const login = same ? ((await q.query<{ coach_id: string }>("select coach_id from users where cell = $1", [cell])).rows[0]?.coach_id ?? was.coach_id) : null;
    let coachId: string;
    if (same && login && staffer) {
      // The same phone: fix the name (and email) on its login; a new email is confirmed again at their next login.
      await q.query(
        `update users set first_name = $2, last_name = $3, email = coalesce($4, email), updated_at = $5, updated_by = $6 where coach_id = $1`,
        [login, first, last, email, deps.now(), by(viewer)],
      );
      coachId = login;
    } else {
      const m = await matchOrCreateUser(q, { first, last, cell, email }, deps.now());
      if ("error" in m) return { ok: false as const, message: m.error };
      coachId = m.coachId;
      if (email) await q.query("update users set email = $2 where coach_id = $1 and email is null", [coachId, email]);
    }
    if (role === "HeadCoach" || role === "AsstCoach")
      await q.query("select set_role($1, $2, 'Coach', true, $3), set_role($1, $2, 'Request', false, $3)", [coachId, ORG, by(viewer)]);
    if (role === "HeadCoach")
      await q.query("update scenic_teams set coach_id = $2, coach_first = null, coach_last = null, updated_by = $3, updated_at = $4 where id = $1", [
        teamId,
        coachId,
        by(viewer),
        deps.now(),
      ]);
    else
      await q.query(
        `update scenic_team_staff set first_name = $3, last_name = $4, cell = $5, email = $6, coach_id = $7, added_by = $8, added_at = $9
          where team_id = $1 and role = $2`,
        [teamId, was.key, first, last, cell, email, coachId, by(viewer), deps.now()],
      );
    if (was.coach_id && was.coach_id !== coachId) await dropScenicCoachIfIdle(q, was.coach_id, by(viewer));
    return { ok: true as const };
  });
}

// Take a League team's Head Coach off it (Scenic City's staff only): the team shows COACH INFO MUST BE ENTERED until
// one is added (Edit team). Their login stays.
export async function removeLeagueHeadCoach(deps: Deps, viewer: SessionUser, teamId: unknown): Promise<Result> {
  if (!isId(teamId)) return { ok: false, message: "That team wasn't found." };
  if (!(await mayManageLeagueTeam(deps.pool, viewer, teamId)) || !(await leagueStaffer(deps.pool, viewer)))
    return { ok: false, message: "Only Scenic City's staff can remove a team's Head Coach." };
  return withTx(deps.pool, async (q) => {
    const t = (await q.query<{ coach_id: string | null }>("select coach_id from scenic_teams where id = $1 for update", [teamId])).rows[0];
    if (!t?.coach_id) return { ok: true as const };
    await q.query("update scenic_teams set coach_id = null, coach_first = null, coach_last = null, updated_by = $2, updated_at = $3 where id = $1", [
      teamId,
      by(viewer),
      deps.now(),
    ]);
    await dropScenicCoachIfIdle(q, t.coach_id, by(viewer));
    return { ok: true as const };
  });
}
