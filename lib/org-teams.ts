// Teams for any registered organization (SPEC.md section 14, Team Management). Each team belongs to its organization.
// Its Admins and Directors of Programs add and remove teams and coaches; a coach sees their own teams. A coach is named by
// cell: that cell is their login (made if new), and they get the organization's Coach role.
import { SOLO_KIND, leagueNameSql } from "./solo-names";
import type { Pool, PoolClient } from "pg";
import type { SessionUser } from "./auth/service";
import { cleanEmail, cleanName } from "./auth/validate";
import { hasFeature } from "./features";
import { centersDirectedBy } from "./centers";
import { orgHasArea } from "./org-admin";
import { isOrgSlug, type OrgSlug } from "./orgs";
import { normalizeCell } from "./phone";
import { cleanPlaceName } from "./scenic-partners";
import { gradeLabel, LEVELS, parseGrade } from "./scenic-teams";
import { parseTeamRows, type ImportRow } from "./team-import-parse";
import { withTx, type Queryable } from "./sql";
import {
  baseName,
  existingTeams,
  gradesOk,
  gradeNum,
  gradeStr,
  isGender,
  preKProblem,
  type Gender,
  namePlanner,
  placeName,
  settleName,
  orgTeamName,
  type NamedTeam,
} from "./team-names";
import { matchOrCreateUser } from "./user-match";
import { REC_CLOSED, recAllowed } from "./rec-orgs";
import { scheduledRefusal } from "./team-guards";

type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
export class TeamError extends Error {}

const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const isCoachId = (v: unknown): v is string => typeof v === "string" && /^\d{7}$/.test(v);
export const COACH_ROLES = [
  { key: "HeadCoach", name: "Head Coach" },
  { key: "AsstCoach", name: "Assistant Coach" },
  { key: "Manager", name: "Team Manager" },
  { key: "TeamParent", name: "Team Parent" },
] as const;
// Head and Assistant Coaches are coaches (the organization's Coach role, the playbook…); a Team Manager or Team Parent
// is on the team's Staff card only.
export const isCoachRole = (r: string) => r === "HeadCoach" || r === "AsstCoach";
type CoachRole = (typeof COACH_ROLES)[number]["key"];

// Built-in organizations have their own team pages; this is for registered ones with Team Management.
// Returns the organization when it qualifies, else null.
const usable = async (q: Pick<Queryable, "query">, org: unknown): Promise<OrgSlug | null> =>
  isOrgSlug(org) && org !== "thunder" && org !== "scenic-city" && (await hasFeature(q, org, "team-building")) ? org : null;
export const canManageTeams = (q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug) =>
  orgHasArea(q, viewer.coachId, org, "teams");

// Whose teams this person runs here: "all" (Owners, Admins and Directors of Programs with Rosters), else the Centers they
// direct (Center Directors, with CourtCenters: only those Centers' teams), or none.
export async function teamScope(q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug): Promise<"all" | string[]> {
  if (await canManageTeams(q, viewer, org)) return "all";
  return centersDirectedBy(q, viewer.coachId, org);
}

// May this person run this team: everyone who runs all teams, or its Center's Directors.
export async function mayManageTeam(q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug, teamId: string): Promise<boolean> {
  const scope = await teamScope(q, viewer, org);
  if (scope === "all") return true;
  if (!scope.length) return false;
  const r = await q.query("select 1 from org_teams where id = $1 and org = $2 and center_id = any($3::bigint[])", [teamId, org, scope]);
  return !!r.rowCount;
}

export type OrgTeamCoach = { id: string; name: string; cell: string; email: string | null; role: CoachRole; addedBy: string; verified: boolean };
export type OrgTeam = {
  id: string;
  name: string;
  gender: Gender;
  grade: string; // "3rd" or "3rd/4th"
  grades: string[]; // as picked: "3", or "3" and "4" ("PK", "K" … "12")
  level: "COMP" | "REC";
  changedBy: string | null; // who last changed its gender, grades or level
  altName: string | null; // e.g. "Bolts"
  players: number; // on its roster (none yet: ROSTER MUST BE ENTERED)
  createdBy: string;
  coaches: OrgTeamCoach[]; // Head Coach first, then by name
  waitingCoach: { first: string; last: string } | null; // named without a cell yet: COACH CELL MUST BE ENTERED
  center: string | null; // its Center (CourtCenters), or none
  season: string | null; // its Season's name (Dec 31: a Winter and a Spring team may share a name)
};

// `onlyFor`: just the teams this person is on the staff of, and (`centers`) those Centers' teams. Null: every team.
async function teams(q: Pick<Queryable, "query">, org: string, onlyFor: string | null, id: string | null, centers: string[] = []): Promise<OrgTeam[]> {
  const r = await q.query<{
    id: string;
    name: string;
    gender: Gender;
    grade_low: number;
    grade: number;
    level: "COMP" | "REC";
    created_by: string;
    updated_by: string | null;
    alt_name: string | null;
    players: number;
    coaches: OrgTeamCoach[];
    waiting: OrgTeam["waitingCoach"];
    center: string | null;
    season: string | null;
  }>(
    `select t.id::text, t.center_id::text as center, (select s.name from player_programs s where s.id = t.season_id) as season, t.name, t.gender, t.grade_low, t.grade, t.level, t.created_by, t.updated_by, t.alt_name,
            case when t.coach_first is null then null else json_build_object('first', t.coach_first, 'last', t.coach_last) end as waiting,
            (select count(*)::int from org_team_players p where p.team_id = t.id) as players,
            coalesce((select json_agg(json_build_object('id', c.coach_id, 'name', u.first_name || ' ' || u.last_name, 'cell', u.cell,
                                                        'email', u.email, 'role', c.role, 'addedBy', c.added_by,
                                                        'verified', (u.verified_email is not null and lower(trim(u.verified_email)) = lower(trim(coalesce(u.email, '')))))
                                      order by c.role desc, u.last_name, u.first_name)
                      from org_team_coaches c join users u on u.coach_id = c.coach_id where c.team_id = t.id), '[]') as coaches
     from org_teams t
     where t.org = $1 and t.archived_at is null and ($2::text is null or exists (select 1 from org_team_coaches c where c.team_id = t.id and c.coach_id = $2) or t.center_id = any($4::bigint[]))
       and ($3::bigint is null or t.id = $3)
     order by t.grade = -1 desc, t.gender, t.grade, t.grade_low, lower(t.name)`,
    [org, onlyFor, id, centers],
  );
  return r.rows.map((t) => ({
    id: t.id,
    name: t.name,
    gender: t.gender,
    grade: gradeLabel(t.grade_low, t.grade),
    grades: [...new Set([t.grade_low, t.grade])].map(gradeStr),
    level: t.level,
    createdBy: t.created_by,
    changedBy: t.updated_by,
    altName: t.alt_name,
    players: t.players,
    coaches: t.coaches,
    waitingCoach: t.waiting,
    center: t.center,
    season: t.season,
  }));
}

// The teams this person sees: all of them for Admins and Directors of Programs, a Center Director's Centers' teams, else the
// ones they coach. Null: none to see.
export async function listOrgTeams(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
): Promise<{ teams: OrgTeam[]; canManage: boolean; cityWide: boolean } | null> {
  const o = await usable(deps.pool, org);
  if (!o) return null;
  // A Center Director runs their Centers' teams (and sees any they coach); importing and renaming many at once stay city-wide.
  const scope = await teamScope(deps.pool, viewer, o);
  const all = scope === "all";
  const list = await teams(deps.pool, o, all ? null : viewer.coachId, null, all ? [] : scope);
  const canManage = all || scope.length > 0;
  return canManage || list.length ? { teams: list, canManage, cityWide: all } : null;
}

export type OrgCoach = { id: string; name: string; cell: string; teams: { id: string; name: string; role: CoachRole }[] };

// Members → Coaches: everyone coaching this organization's teams (by last name), with their teams. Admins and Directors of
// Coaches or Teams. Null: not theirs to see.
export async function listOrgCoaches(deps: Deps, viewer: SessionUser, org: unknown): Promise<OrgCoach[] | null> {
  const o = await usable(deps.pool, org);
  if (!o || !(await orgHasArea(deps.pool, viewer.coachId, o, "teams"))) return null;
  const r = await deps.pool.query<OrgCoach>(
    `select u.coach_id as id, u.first_name || ' ' || u.last_name as name, u.cell,
            json_agg(json_build_object('id', t.id::text, 'name', t.name, 'role', c.role)
                     order by c.role desc, t.gender, t.grade, lower(t.name)) as teams
     from org_team_coaches c join org_teams t on t.id = c.team_id join users u on u.coach_id = c.coach_id
     where t.org = $1 and c.role in ('HeadCoach', 'AsstCoach')
     group by u.coach_id order by lower(u.last_name), lower(u.first_name)`,
    [o],
  );
  return r.rows;
}

export async function getOrgTeam(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  id: unknown,
): Promise<{ team: OrgTeam; canManage: boolean } | null> {
  const o = isId(id) ? await usable(deps.pool, org) : null;
  if (!o) return null;
  const canManage = await mayManageTeam(deps.pool, viewer, o, id as string);
  const [team] = await teams(deps.pool, o, canManage ? null : viewer.coachId, id as string);
  return team ? { team, canManage } : null;
}

async function run<T extends object>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (e) {
    if (e instanceof TeamError) return { ok: false, message: e.message };
    if ((e as { code?: string }).code === "23505") return { ok: false, message: "There's already a team with that name." };
    throw e;
  }
}

// The organization when this person manages its teams (Admin or Director of Programs, with Team Management), else null.
export async function teamsManagerOf(q: Pick<Queryable, "query">, viewer: SessionUser, org: unknown): Promise<OrgSlug | null> {
  const o = await usable(q, org);
  return o && (await canManageTeams(q, viewer, o)) ? o : null;
}

async function mustManage(q: Pick<Queryable, "query">, viewer: SessionUser, org: unknown): Promise<OrgSlug> {
  const o = await teamsManagerOf(q, viewer, org);
  if (!o) throw new TeamError("Only an Admin or Director of Programs can change teams.");
  return o;
}

// One team: everyone who runs all teams, or its Center's Directors.
async function mustManageTeam(q: Pick<Queryable, "query">, viewer: SessionUser, org: unknown, teamId: string): Promise<OrgSlug> {
  const o = await usable(q, org);
  if (!o || !(await mayManageTeam(q, viewer, o, teamId))) throw new TeamError("Only an Admin, a Director of Programs or the team's Center Director can change this team.");
  return o;
}

// Who may change this staff spot: the organization's Admins and Directors of Programs (any); the team's own Head Coach (its
// Assistant Coaches, Team Managers and Team Parents) and its Assistant Coaches (Team Managers and Team Parents), the
// same on every organization's teams.
async function mustChangeStaff(q: Pick<Queryable, "query">, viewer: SessionUser, org: unknown, teamId: string, role: string): Promise<OrgSlug> {
  const usableOrg = await usable(q, org);
  if (usableOrg && (await mayManageTeam(q, viewer, usableOrg, teamId))) return usableOrg;
  if (usableOrg && role !== "HeadCoach") {
    const mine = (
      await q.query<{ role: string }>(
        "select c.role from org_team_coaches c join org_teams t on t.id = c.team_id where t.id = $1 and t.org = $2 and c.coach_id = $3",
        [teamId, usableOrg, viewer.coachId],
      )
    ).rows.map((r) => r.role);
    if (mine.includes("HeadCoach") || (mine.includes("AsstCoach") && (role === "Manager" || role === "TeamParent"))) return usableOrg;
  }
  throw new TeamError("Only an Admin, a Director of Programs, the team's Center Director or its coaches can change this.");
}

// Adding a team: gender, grades (one, or two in a row, as "K" … "12"), level, its Head Coach ("none", "user:<id>" of an
// active user, or a new person { first, last, cell }) and an optional Alternate name. The name is made from them.
// `center`: the Center it goes into (a Center's own + on the Centers card).
export type OrgTeamInput = { gender: unknown; grades: unknown; level: unknown; headCoach?: unknown; altName?: unknown; center?: unknown; season?: unknown };

// An optional Alternate name ("Bolts"): letters, numbers and simple punctuation, never a formula. Blank: none.
function cleanAlt(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const a = cleanPlaceName(v);
  if (!a) throw new TeamError("Alternate name: letters, numbers and simple punctuation, up to 60 characters.");
  return a;
}

// The Head Coach picked: none, an active user, or a new person (their login is made if new).
export async function resolveHead(q: PoolClient, v: unknown, now: Date): Promise<{ coachId: string; lastName: string } | null> {
  if (v === undefined || v === null || v === "" || v === "none") return null;
  if (typeof v === "string" && /^user:\d{7}$/.test(v)) {
    const u = await q.query<{ last_name: string }>("select last_name from users where coach_id = $1 and active", [v.slice(5)]);
    if (!u.rows[0]) throw new TeamError("That person isn't an active user.");
    return { coachId: v.slice(5), lastName: u.rows[0].last_name };
  }
  const p = v as { first?: unknown; last?: unknown; cell?: unknown };
  const first = cleanName(p?.first);
  const last = cleanName(p?.last);
  const cell = typeof p?.cell === "string" ? normalizeCell(p.cell) : null;
  if (!first || !last || !cell) throw new TeamError("Head Coach: first name, last name and a 10-digit cell.");
  const m = await matchOrCreateUser(q, { first, last, cell, email: null }, now);
  if ("error" in m) throw new TeamError(m.error);
  return { coachId: m.coachId, lastName: m.lastName };
}

// The team's name by the rule (Grade + Gender + its Alternate name, else the organization's short name + Head Coach's
// last name, or "TBD": "8B Bolts Epps", "8B Testing Basketball Epps"), numbered with any team already named that
// ("3G ER Campbell 1", "3G ER Campbell 2"). A team keeping its name by the rule keeps its number. Run inside the
// caller's transaction, after locking the organization's teams.
async function ruleName(
  q: Pick<Queryable, "query">,
  org: string,
  gender: Gender,
  grades: string[],
  last: string | null,
  exceptId: string | null,
  current: string | null = null,
  alt: string | null = null, // its Alternate name, in place of the organization's
  season?: string | null, // its Season (Dec 31: names are one per Season); left out: the team's own, else today's
): Promise<string> {
  // A CourtSolo account's one team is named for the account ("Magic"), not by the rule.
  const solo = await q.query<{ name: string }>("select name from organizations where slug = $1 and kind = $2", [org, SOLO_KIND]);
  if (solo.rows[0]) return solo.rows[0].name;
  const o = await q.query<{ short: string }>("select coalesce(short_name, name) as short from organizations where slug = $1", [org]);
  const base = orgTeamName(gender, grades, alt?.trim() || o.rows[0]?.short || "", last);
  if (current && (current.toLowerCase() === base.toLowerCase() || baseName(current).toLowerCase() === base.toLowerCase()))
    return current;
  const teams = (
    await q.query<NamedTeam>(
      `select id::text, name from org_teams
        where org = $1 and ($2::bigint is null or id <> $2)
          and season_id is not distinct from coalesce($3::bigint,
                (select x.season_id from org_teams x where x.id = $2::bigint),
                season_at((now() at time zone 'America/New_York')::date))`,
      [org, exceptId, season ?? null],
    )
  ).rows;
  const { name, renames } = placeName(teams, base);
  for (const r of renames) await setOrgTeamName(q, org, r.id, r.name);
  return name;
}

// A team's name, and its copy's in a league (the same name).
async function setOrgTeamName(q: Pick<Queryable, "query">, org: string, teamId: string, name: string) {
  await q.query("update org_teams set name = $2 where id = $1", [teamId, name]);
  await q.query(
    `update scenic_teams st set name = ${leagueNameSql("o", "$2")}
     from organizations o, org_teams t where st.org_team_id = $1 and t.id = $1 and o.slug = $3`,
    [teamId, name, org],
  );
}

// Every team of the organization named by the rule again (after its short name changes, or the rule itself), and every
// team's name in leagues brought up to date (after its Abbreviation changes). Teams with their own name keep it.
// Run inside the caller's transaction. Returns how many teams changed name.
export async function renameAllOrgTeams(q: PoolClient, org: string): Promise<number> {
  const teams = (
    await q.query<{ id: string; name: string }>("select id::text, name from org_teams where org = $1 and not own_name order by id", [org])
  ).rows;
  let changed = 0;
  for (const t of teams) if ((await renameOrgTeam(q, org, t.id)) !== t.name) changed++;
  await q.query(
    `update scenic_teams st set name = ${leagueNameSql("o", "t.name")}
       from org_teams t join organizations o on o.slug = t.org where st.org_team_id = t.id and t.org = $1`,
    [org],
  );
  return changed;
}

// After a team leaves a name (renamed or removed): the one left with it drops its number.
async function settleOrgName(q: Pick<Queryable, "query">, org: string, base: string) {
  const teams = (await q.query<NamedTeam>("select id::text, name from org_teams where org = $1", [org])).rows;
  const s = settleName(teams, base);
  if (s) await setOrgTeamName(q, org, s.id, s.name);
}

// A CourtSolo account's one team is made with the account: it can't add or import teams.
async function oneSoloTeam(q: Pick<Queryable, "query">, org: string) {
  const r = await q.query("select 1 from organizations where slug = $1 and kind = $2", [org, SOLO_KIND]);
  if (r.rowCount) throw new TeamError("A one-team club has one team: it can't add or import teams.");
}

const lockTeams = (q: Pick<Queryable, "query">, org: string) =>
  q.query("select pg_advisory_xact_lock(hashtext('org-teams:' || $1))", [org]);

// Re-applies the naming rule after the Head Coach changes (or the coach waiting for a cell); its copy in a league
// follows ("ER 5B Harris").
export async function renameOrgTeam(q: PoolClient, org: string, teamId: string) {
  await lockTeams(q, org);
  const t = await q.query<{
    name: string;
    gender: Gender;
    grade_low: number;
    grade: number;
    last: string | null;
    own_name: boolean;
    alt_name: string | null;
  }>(
    `select t.name, t.gender, t.grade_low, t.grade, coalesce(u.last_name, t.coach_last) as last, t.own_name, t.alt_name from org_teams t
     left join org_team_coaches c on c.team_id = t.id and c.role = 'HeadCoach' left join users u on u.coach_id = c.coach_id
     where t.id = $1`,
    [teamId],
  );
  const r = t.rows[0];
  if (r.own_name) return r.name; // a team with its own name (CourtSolo, or brought over from it) keeps it
  const grades = [...new Set([r.grade_low, r.grade])].map(gradeStr);
  const name = await ruleName(q, org, r.gender, grades, r.last, teamId, r.name, r.alt_name);
  await setOrgTeamName(q, org, teamId, name);
  if (name !== r.name) await settleOrgName(q, org, baseName(r.name));
  return name;
}

// A team from Register on the League page (lib/team-signup.ts), inside its transaction: named by the rule (its Alternate
// name, when it has one, in place of the organization's), with its Head Coach and other staff (people already matched or made). Head and Assistant Coaches get the Coach role.
export async function addSignupTeam(
  q: Pick<Queryable, "query">,
  org: string,
  t: { gender: Gender; low: number; grade: number; level: string; alt: string | null; ownName?: string | null; season?: string | null }, // ownName: one team, named as its organization; season: the event's
  staff: { coachId: string; lastName: string; role: "HeadCoach" | "AsstCoach" | "Manager" | "TeamParent" }[],
  byName: string,
  now: Date,
): Promise<{ id: string; name: string }> {
  await lockTeams(q, org);
  const head = staff.find((s) => s.role === "HeadCoach");
  const grades = [...new Set([t.low, t.grade])].map(gradeStr);
  const name = t.ownName ?? (await ruleName(q, org, t.gender, grades, head?.lastName ?? null, null, null, t.alt, t.season));
  const r = await q.query<{ id: string }>(
    `insert into org_teams (org, name, gender, grade_low, grade, level, created_by, created_at, alt_name, own_name, season_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id::text`,
    [org, name, t.gender, t.low, t.grade, t.level, byName, now, t.ownName ? null : t.alt, !!t.ownName, t.season ?? null],
  );
  const id = r.rows[0].id;
  for (const s of staff) {
    // One row per person on a team: someone listed twice keeps the first (higher) role.
    await q.query(
      `insert into org_team_coaches (team_id, coach_id, role, added_by, added_at)
       select $1, $2, $3, $4, $5 where not exists (select 1 from org_team_coaches where team_id = $1 and coach_id = $2)`,
      [id, s.coachId, s.role, byName, now],
    );
    if (s.role === "HeadCoach" || s.role === "AsstCoach") await q.query("select set_role($1, $2, 'Coach', true, $3)", [s.coachId, org, byName]);
  }
  return { id, name };
}

export async function createOrgTeam(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  input: OrgTeamInput,
): Promise<Result<{ id: string; name: string }>> {
  return run(async () => {
    // City-wide: anyone who runs all teams. A Center Director's new team goes into their Center (the first, by name).
    const usableOrg = await usable(deps.pool, org);
    const scope = usableOrg ? await teamScope(deps.pool, viewer, usableOrg) : [];
    if (!usableOrg || !scope.length) throw new TeamError("Only an Admin or Director of Programs can change teams.");
    const o = usableOrg;
    // A Center asked for (its own +): anyone who runs all teams, or that Center's Director; else a Center Director's first.
    const asked = typeof input.center === "string" && /^\d{1,18}$/.test(input.center) ? input.center : null;
    if (input.center != null && input.center !== "" && !asked) throw new TeamError("That Center is gone. Reload the page.");
    if (asked) {
      const ok = await deps.pool.query("select 1 from org_centers where id = $1 and org = $2", [asked, usableOrg]);
      if (!ok.rowCount) throw new TeamError("That Center is gone. Reload the page.");
      if (scope !== "all" && !scope.includes(asked)) throw new TeamError("Only that Center's Director (or an Admin or Director of Programs) can add its teams.");
    }
    const center = asked ?? (scope === "all" ? null : scope[0]);
    const gender = isGender(input.gender) ? input.gender : null;
    if (!gender) throw new TeamError("Pick Boys, Girls or Coed.");
    const grades = Array.isArray(input.grades) ? [...new Set(input.grades as string[])] : [];
    if (!gradesOk(grades, true)) throw new TeamError("Pick one grade, or two next to each other.");
    const level = LEVELS.find((l) => l === input.level);
    if (!level) throw new TeamError("Pick COMP or REC.");
    const preK = preKProblem(gender, grades, level);
    if (preK) throw new TeamError(preK);
    const alt = cleanAlt(input.altName);
    // Its Season (Create teams on a Season's card); none: today's (the table's default).
    const season = input.season == null || input.season === "" ? null : typeof input.season === "string" && /^\d{1,18}$/.test(input.season) ? input.season : "bad";
    if (season === "bad" || (season && !(await deps.pool.query("select 1 from player_programs where id = $1 and org = 'thunder' and kind = 'Season'", [season])).rowCount))
      throw new TeamError("That Season is gone. Reload the page.");
    return withTx(deps.pool, async (q) => {
      await lockTeams(q, o);
      await oneSoloTeam(q, o);
      if (level === "REC" && !(await recAllowed(q, o, deps.now()))) throw new TeamError(REC_CLOSED);
      const head = await resolveHead(q, input.headCoach, deps.now());
      const name = await ruleName(q, o, gender, grades, head?.lastName ?? null, null, null, alt, season);
      const nums = grades.map(gradeNum).sort((a, b) => a - b);
      const t = await q.query<{ id: string }>(
        `insert into org_teams (org, name, gender, grade_low, grade, level, created_by, created_at, alt_name, center_id, center_by, center_at, season_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, case when $10::bigint is null then null else $7 end, case when $10::bigint is null then null else $8::timestamptz end, $11) returning id::text`,
        [o, name, gender, nums[0], nums.at(-1), level, by(viewer), deps.now(), alt, center, season],
      );
      if (head) {
        await q.query(
          "insert into org_team_coaches (team_id, coach_id, role, added_by, added_at) values ($1, $2, 'HeadCoach', $3, $4)",
          [t.rows[0].id, head.coachId, by(viewer), deps.now()],
        );
        await q.query("select set_role($1, $2, 'Coach', true, $3), set_role($1, $2, 'Request', false, $3)", [
          head.coachId,
          o,
          by(viewer),
        ]);
      }
      return { id: t.rows[0].id, name };
    });
  });
}

// Change a team's gender, grades or level (Admins and Directors of Programs). Its name follows the rule again, and so does
// its copy in a League. A REC team needs REC open to the organization. Registered in a League, its division there stays: only the
// League moves it (Play in another division, lib/league-team-change).
export async function updateOrgTeam(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  id: unknown,
  input: { gender: unknown; grades: unknown; level: unknown },
): Promise<Result<{ name: string }>> {
  return run(async () => {
    if (!isId(id)) throw new TeamError("That team no longer exists.");
    const o = await mustManageTeam(deps.pool, viewer, org, id);
    const gender = isGender(input.gender) ? input.gender : null;
    if (!gender) throw new TeamError("Pick Boys, Girls or Coed.");
    const grades = Array.isArray(input.grades) ? [...new Set(input.grades as string[])] : [];
    if (!gradesOk(grades, true)) throw new TeamError("Pick one grade, or two next to each other.");
    const level = LEVELS.find((l) => l === input.level);
    if (!level) throw new TeamError("Pick COMP or REC.");
    const preK = preKProblem(gender, grades, level);
    if (preK) throw new TeamError(preK);
    const nums = grades.map(gradeNum).sort((a, b) => a - b);
    return withTx(deps.pool, async (q) => {
      await lockTeams(q, o);
      const t = await q.query<{ gender: string; grade_low: number; grade: number; level: string; name: string }>(
        "select gender, grade_low, grade, level, name from org_teams where id = $1 and org = $2 and archived_at is null for update",
        [id, o],
      );
      const cur = t.rows[0];
      if (!cur) throw new TeamError("That team no longer exists.");
      if (cur.gender === gender && cur.grade_low === nums[0] && cur.grade === nums.at(-1) && cur.level === level) return { name: cur.name };
      if (level === "REC" && cur.level !== "REC" && !(await recAllowed(q, o, deps.now()))) throw new TeamError(REC_CLOSED);
      await q.query(
        "update org_teams set gender = $3, grade_low = $4, grade = $5, level = $6, updated_by = $7, updated_at = $8 where id = $1 and org = $2",
        [id, o, gender, nums[0], nums.at(-1), level, by(viewer), deps.now()],
      );
      await q.query("update scenic_teams set gender = $2, grade_low = $3, grade = $4, level = $5 where org_team_id = $1", [
        id,
        gender,
        nums[0],
        nums.at(-1),
        level,
      ]);
      return { name: await renameOrgTeam(q, o, id) };
    });
  });
}

// Change a team's Alternate name (blank removes it). It's in the team's name ("8B Bolts Epps"), so the team is renamed
// by the rule (and its League copy).
export async function setOrgTeamAltName(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  id: unknown,
  alt: unknown,
): Promise<Result<{ name?: string }>> {
  return run(async () => {
    if (!isId(id)) throw new TeamError("That team no longer exists.");
    const o = await mustManageTeam(deps.pool, viewer, org, id);
    return withTx(deps.pool, async (q) => {
      const r = await q.query("update org_teams set alt_name = $3 where id = $1 and org = $2", [id, o, cleanAlt(alt)]);
      if (!r.rowCount) throw new TeamError("That team no longer exists.");
      return { name: await renameOrgTeam(q, o, id) };
    });
  });
}

// Change many teams' Alternate names at once (the Teams card's Edit team names): each `alt` blank removes it. All in one
// transaction (all or none); each team is renamed by the rule. Returns the new names.
export async function setOrgTeamAltNames(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  list: unknown,
): Promise<Result<{ names: Record<string, string> }>> {
  return run(async () => {
    if (!Array.isArray(list) || !list.length || list.length > 300) throw new TeamError("Change at least one name.");
    const rows = (list as { id?: unknown; alt?: unknown }[]).map((x) => {
      if (!isId(x?.id)) throw new TeamError("That team no longer exists.");
      return { id: x.id, alt: cleanAlt(x.alt) };
    });
    const o = await mustManage(deps.pool, viewer, org);
    return withTx(deps.pool, async (q) => {
      await lockTeams(q, o);
      const names: Record<string, string> = {};
      for (const r of rows) {
        const u = await q.query("update org_teams set alt_name = $3 where id = $1 and org = $2 and archived_at is null", [r.id, o, r.alt]);
        if (!u.rowCount) throw new TeamError("A team in the list no longer exists. Reload and try again.");
        names[r.id] = await renameOrgTeam(q, o, r.id);
      }
      return { names };
    });
  });
}

// ---- A Head Coach named without a cell yet ----

// Fix the waiting coach's name, or remove them (null: "TBD" again). Only while the team has no Head Coach; adding their
// cell (addOrgTeamCoach, Head Coach) makes them the Head Coach.
export async function setOrgWaitingCoach(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  teamId: unknown,
  input: { first: unknown; last: unknown } | null,
): Promise<Result<{ name: string }>> {
  return run(async () => {
    if (!isId(teamId)) throw new TeamError("That team no longer exists.");
    const first = input ? cleanName(input.first) : null;
    const last = input ? cleanName(input.last) : null;
    if (input && (!first || !last)) throw new TeamError("Enter the coach's first and last name (letters only).");
    const o = await mustManageTeam(deps.pool, viewer, org, teamId);
    return withTx(deps.pool, async (q) => {
      const t = await q.query("select 1 from org_teams where id = $1 and org = $2 for update", [teamId, o]);
      if (!t.rowCount) throw new TeamError("That team no longer exists.");
      const head = await q.query("select 1 from org_team_coaches where team_id = $1 and role = 'HeadCoach'", [teamId]);
      if (head.rowCount) throw new TeamError("This team already has a Head Coach.");
      await q.query("update org_teams set coach_first = $2, coach_last = $3 where id = $1", [teamId, first, last]);
      return { name: await renameOrgTeam(q, o, teamId) };
    });
  });
}

// The Head Coach's email when they have none yet (they confirm it with a code at their next login).
export async function setOrgHeadCoachEmail(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  teamId: unknown,
  email: unknown,
): Promise<Result> {
  return run(async () => {
    if (!isId(teamId)) throw new TeamError("That team no longer exists.");
    const e = cleanEmail(email);
    if (!e) throw new TeamError("Enter a real email address.");
    const o = await mustManageTeam(deps.pool, viewer, org, teamId);
    const r = await deps.pool.query(
      `update users u set email = $3, updated_at = $4, updated_by = $5
       from org_team_coaches c join org_teams t on t.id = c.team_id
       where c.team_id = $1 and t.org = $2 and c.role = 'HeadCoach' and c.coach_id = u.coach_id and u.email is null`,
      [teamId, o, e, deps.now(), by(viewer)],
    );
    if (!r.rowCount) throw new TeamError("This team's Head Coach already has an email.");
    return {};
  });
}

// Removing a team removes its coaches from it; anyone left coaching nothing here loses the Coach role.
export async function deleteOrgTeam(deps: Deps, viewer: SessionUser, org: unknown, id: unknown): Promise<Result> {
  return run(async () => {
    if (!isId(id)) throw new TeamError("That team no longer exists.");
    const o = await mustManageTeam(deps.pool, viewer, org, id);
    return withTx(deps.pool, async (q) => {
      const coaches = await q.query<{ coach_id: string }>(
        "select c.coach_id from org_team_coaches c join org_teams t on t.id = c.team_id where t.id = $1 and t.org = $2",
        [id, o],
      );
      await lockTeams(q, o);
      // On an event's schedule: removed through the Scheduler first (only registered: deleting withdraws it).
      const copies = await q.query<{ id: string }>("select id::text from scenic_teams where org_team_id = $1", [id]);
      const refused = await scheduledRefusal(q, copies.rows.map((c) => c.id), deps.now());
      if (refused) throw new TeamError(refused);
      const d = await q.query<{ name: string }>("delete from org_teams where id = $1 and org = $2 returning name", [id, o]);
      if (!d.rowCount) throw new TeamError("That team no longer exists.");
      await settleOrgName(q, o, baseName(d.rows[0].name));
      for (const c of coaches.rows) await dropCoachRoleIfIdle(q, o, c.coach_id, viewer);
      return {};
    });
  });
}

async function dropCoachRoleIfIdle(q: Pick<Queryable, "query">, org: string, coachId: string, viewer: SessionUser) {
  const still = await q.query(
    `select 1 from org_team_coaches c join org_teams t on t.id = c.team_id
     where t.org = $1 and c.coach_id = $2 and c.role in ('HeadCoach', 'AsstCoach') limit 1`,
    [org, coachId],
  );
  if (!still.rowCount) await q.query("select set_role($1, $2, 'Coach', false, $3)", [coachId, org, by(viewer)]);
}

export type OrgCoachInput = { first: unknown; last: unknown; cell: unknown; role: unknown; email?: unknown };

// Add staff by name and cell (their login is made if new): Head Coach (one per team), Assistant Coach, Team Manager or
// Team Parent. Only coaches get the organization's Coach role.
export async function addOrgTeamCoach(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  teamId: unknown,
  input: OrgCoachInput,
): Promise<Result<{ name: string; newLogin: boolean }>> {
  return run(async () => {
    if (!isId(teamId)) throw new TeamError("That team no longer exists.");
    const first = cleanName(input.first);
    const last = cleanName(input.last);
    if (!first || !last) throw new TeamError("Enter the coach's first and last name (letters only).");
    const cell = typeof input.cell === "string" ? normalizeCell(input.cell) : null;
    if (!cell) throw new TeamError("Enter the coach's 10-digit cell number.");
    const role = COACH_ROLES.find((r) => r.key === input.role);
    if (!role) throw new TeamError("Pick Head Coach, Assistant Coach, Team Manager or Team Parent.");
    const email = input.email ? cleanEmail(input.email) : null;
    if (input.email && !email) throw new TeamError("Enter a real email address (or leave it blank).");
    const o = await mustChangeStaff(deps.pool, viewer, org, teamId, role.key);
    return withTx(deps.pool, async (q) => {
      const t = await q.query("select 1 from org_teams where id = $1 and org = $2 for update", [teamId, o]);
      if (!t.rowCount) throw new TeamError("That team no longer exists.");
      if (role.key === "HeadCoach") {
        const head = await q.query("select 1 from org_team_coaches where team_id = $1 and role = 'HeadCoach'", [teamId]);
        if (head.rowCount) throw new TeamError("This team already has a Head Coach. Remove them first.");
      }
      const m = await matchOrCreateUser(q, { first, last, cell, email }, deps.now());
      if ("error" in m) throw new TeamError(m.error);
      if (email) await q.query("update users set email = $2 where coach_id = $1 and email is null", [m.coachId, email]);
      const ins = await q.query(
        `insert into org_team_coaches (team_id, coach_id, role, added_by, added_at) values ($1, $2, $3, $4, $5)
         on conflict do nothing`,
        [teamId, m.coachId, role.key, by(viewer), deps.now()],
      );
      if (!ins.rowCount) throw new TeamError(`${m.who} is already on this team's staff.`);
      // Its copy in a league (Scenic City) shows the new Head Coach; the team takes their last name ("4G Epps").
      if (role.key === "HeadCoach") {
        // A coach waiting for a cell is replaced by the real one.
        await q.query("update org_teams set coach_first = null, coach_last = null where id = $1", [teamId]);
        await q.query("update scenic_teams set coach_id = $2 where org_team_id = $1", [teamId, m.coachId]);
        await renameOrgTeam(q, o, teamId);
      }
      if (isCoachRole(role.key))
        await q.query("select set_role($1, $2, 'Coach', true, $3), set_role($1, $2, 'Request', false, $3)", [
          m.coachId,
          o,
          by(viewer),
        ]);
      return { name: m.who, newLogin: m.newLogin };
    });
  });
}

export async function removeOrgTeamCoach(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  teamId: unknown,
  coachId: unknown,
): Promise<Result> {
  return run(async () => {
    if (!isId(teamId) || !isCoachId(coachId)) throw new TeamError("That coach isn't on this team.");
    const spot = await deps.pool.query<{ role: string }>("select role from org_team_coaches where team_id = $1 and coach_id = $2", [teamId, coachId]);
    const o = await mustChangeStaff(deps.pool, viewer, org, teamId, spot.rows[0]?.role ?? "HeadCoach");
    return withTx(deps.pool, async (q) => {
      const d = await q.query(
        `delete from org_team_coaches c using org_teams t
         where c.team_id = t.id and t.id = $1 and t.org = $2 and c.coach_id = $3`,
        [teamId, o, coachId],
      );
      if (!d.rowCount) throw new TeamError("That coach isn't on this team.");
      // Its copy in a league (Scenic City) loses them as its coach; with no Head Coach the team is "TBD" again.
      await q.query("update scenic_teams set coach_id = null where org_team_id = $1 and coach_id = $2", [teamId, coachId]);
      await renameOrgTeam(q, o, teamId);
      await dropCoachRoleIfIdle(q, o, coachId, viewer);
      return {};
    });
  });
}

// ---- Adding many teams at once (pasted or a CSV) ----

export type ImportPreviewRow = ImportRow & { status: "new" | "exists" | "error"; gradeLabel: string | null };

// Each row with what will happen: a new team, already there (skipped), or a problem to fix (skipped). Checked against
// the organization's teams; a name listed twice is a problem on its second row.
// Grades as the import reads them ("3" or "3-4", K = 0) → as the naming rule wants them ("K" … "12").
const importGrades = (g: string) => g.split("-").map((x) => (x === "0" ? "K" : x));

async function previewRows(q: Pick<Queryable, "query">, org: string, text: string, now: Date) {
  const parsed = parseTeamRows(text, { named: false, cellOptional: true });
  const rec = await recAllowed(q, org, now); // REC rows are a problem when the organization isn't invited to REC
  const short =
    (await q.query<{ short: string }>("select coalesce(short_name, name) as short from organizations where slug = $1", [org])).rows[0]
      ?.short ?? ""; // in each team's name
  const { tooMany } = parsed;
  const teams = (
    await q.query<{ id: string; name: string; level: string; alt: string | null }>(
      "select id::text, name, level, lower(alt_name) as alt from org_teams where org = $1",
      [org],
    )
  ).rows;
  // A team is already there by its name (numbered or not) and level, or (no coach yet, so no name to match) by its
  // Alternate name.
  const there = existingTeams(teams);
  const alts = new Set(teams.filter((t) => t.alt).map((t) => t.alt!));
  // Each new team's name, numbered when the same as another's ("3G Campbell 1", "3G Campbell 2").
  const plan = namePlanner(teams);
  const seenAlt = new Set<string>();
  const rows: ImportPreviewRow[] = parsed.rows.map((p, i) => {
    const grades = p.grade ? importGrades(p.grade) : null;
    const base = p.gender && grades ? orgTeamName(p.gender, grades, p.altName?.trim() || short, p.coach?.last ?? null) : "";
    const alt = !p.coach && p.altName ? p.altName.toLowerCase() : "";
    const errors = [
      ...p.errors,
      ...(alt && seenAlt.has(alt) ? ["Listed twice"] : []),
      ...(p.level === "REC" && !rec ? [REC_CLOSED] : []),
    ];
    if (alt) seenAlt.add(alt);
    const status = errors.length ? "error" : (p.coach ? there(base, p.level) : !!alt && alts.has(alt)) ? "exists" : "new";
    const fixes = status === "new" ? [...p.fixes, ...plan.add(`row:${i}`, base)] : p.fixes;
    if (status === "new" && p.coach && !p.coach.cell)
      fixes.push(`${p.coach.first} ${p.coach.last} has no cell yet: the team waits for it (COACH CELL MUST BE ENTERED)`);
    const g = p.grade ? parseGrade(p.grade) : null;
    return { ...p, name: base, fixes, errors, gradeLabel: g ? gradeLabel(g.low, g.grade) : null, status };
  });
  // Names as they'll be once every row is added (a later row can number an earlier one).
  const out = rows.map((r, i) => (r.status === "new" ? { ...r, name: plan.nameOf(`row:${i}`) } : r));
  return { rows: out, tooMany };
}

export async function previewTeamImport(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  text: unknown,
): Promise<Result<{ rows: ImportPreviewRow[]; tooMany: boolean }>> {
  return run(async () => {
    const o = await mustManage(deps.pool, viewer, org);
    if (typeof text !== "string" || !text.trim()) throw new TeamError("Paste your teams or choose a CSV file.");
    if (text.length > 200_000) throw new TeamError("That's too much at once. Up to 200 teams.");
    return previewRows(deps.pool, o, text, deps.now());
  });
}

// Add every new team in one go (each with its Head Coach, if given: their login is made if new). Rows already there or
// with a problem are skipped and named. Checked again here, not trusted from the preview.
export async function importTeams(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  text: unknown,
): Promise<Result<{ added: string[]; skipped: string[] }>> {
  return run(async () => {
    const o = await mustManage(deps.pool, viewer, org);
    if (typeof text !== "string" || !text.trim()) throw new TeamError("Paste your teams or choose a CSV file.");
    if (text.length > 200_000) throw new TeamError("That's too much at once. Up to 200 teams.");
    return withTx(deps.pool, async (q) => {
      await q.query("select pg_advisory_xact_lock(hashtext('org-teams:' || $1))", [o]);
      await oneSoloTeam(q, o);
      const { rows } = await previewRows(q, o, text, deps.now());
      // The batch, so it can be undone.
      const batch = (
        await q.query<{ id: string }>(
          "insert into org_team_imports (org, imported_by, imported_at, teams) values ($1, $2, $3, 0) returning id::text",
          [o, by(viewer), deps.now()],
        )
      ).rows[0].id;
      const added: string[] = [];
      const skipped: string[] = [];
      for (const r of rows) {
        if (r.status !== "new") {
          skipped.push(`${r.name || `Row ${r.line}`}: ${r.status === "exists" ? "already a team" : r.errors.join("; ")}`);
          continue;
        }
        const g = parseGrade(r.grade)!;
        // With a cell: their login (made if new). Without one yet: the team waits for it, named for them.
        const c = r.coach;
        const m = c?.cell
          ? await matchOrCreateUser(q, { first: c.first, last: c.last, cell: c.cell, email: c.email }, deps.now())
          : null;
        if (m && "error" in m) {
          skipped.push(`${r.name}: ${m.error}`);
          continue;
        }
        if (m && c?.email)
          await q.query("update users set email = $2 where coach_id = $1 and email is null", [m.coachId, c.email]);
        const waiting = c && !c.cell ? c : null;
        // Named by the rule from the coach's last name as it is on their login (or "TBD"); numbered when taken.
        const name = await ruleName(q, o, r.gender!, importGrades(r.grade!), m?.lastName ?? waiting?.last ?? null, null, null, r.altName ?? null);
        const t = await q.query<{ id: string }>(
          `insert into org_teams (org, name, gender, grade_low, grade, level, created_by, created_at, import_id, alt_name, coach_first, coach_last)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id::text`,
          [
            o,
            name,
            r.gender,
            g.low,
            g.grade,
            r.level,
            by(viewer),
            deps.now(),
            batch,
            r.altName,
            waiting?.first ?? null,
            waiting?.last ?? null,
          ],
        );
        if (m) {
          await q.query(
            "insert into org_team_coaches (team_id, coach_id, role, added_by, added_at) values ($1, $2, 'HeadCoach', $3, $4)",
            [t.rows[0].id, m.coachId, by(viewer), deps.now()],
          );
          await q.query("select set_role($1, $2, 'Coach', true, $3), set_role($1, $2, 'Request', false, $3)", [
            m.coachId,
            o,
            by(viewer),
          ]);
        }
        added.push(name);
      }
      if (added.length) await q.query("update org_team_imports set teams = $2 where id = $1", [batch, added.length]);
      else await q.query("delete from org_team_imports where id = $1", [batch]);
      // As named now: a later team can have numbered an earlier one ("3G Campbell 1").
      const names = await q.query<{ name: string }>("select name from org_teams where import_id = $1 order by id", [batch]);
      return { added: names.rows.map((x) => x.name), skipped };
    });
  });
}

export type TeamImport = {
  id: string;
  importedBy: string;
  importedAt: Date;
  teams: number; // added by it
  left: number; // still there (not removed or undone)
  undoneBy: string | null;
  names: string[]; // its teams still there
};

// The organization's recent imports not undone and with teams still there (newest first, each with its teams), for Undo.
export async function listTeamImports(deps: Deps, viewer: SessionUser, org: unknown): Promise<TeamImport[] | null> {
  const o = await teamsManagerOf(deps.pool, viewer, org);
  if (!o) return null;
  const r = await deps.pool.query<TeamImport>(
    `select i.id::text, i.imported_by as "importedBy", i.imported_at as "importedAt", i.teams, i.undone_by as "undoneBy",
            (select count(*)::int from org_teams t where t.import_id = i.id) as left,
            array(select t.name from org_teams t where t.import_id = i.id order by lower(t.name)) as names
     from org_team_imports i where i.org = $1 and i.undone_by is null and exists (select 1 from org_teams t where t.import_id = i.id) order by i.imported_at desc limit 5`,
    [o],
  );
  return r.rows;
}

// Undo an import: remove its teams that are still there (their coaches come off; anyone left coaching nothing here
// loses the Coach role). A team already registered in a league program is kept and named; withdraw it first.
export async function undoTeamImport(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  importId: unknown,
): Promise<Result<{ removed: string[]; kept: string[] }>> {
  return run(async () => {
    if (!isId(importId)) throw new TeamError("That import no longer exists.");
    const o = await mustManage(deps.pool, viewer, org);
    return withTx(deps.pool, async (q) => {
      const i = await q.query<{ undone_by: string | null }>(
        "select undone_by from org_team_imports where id = $1 and org = $2 for update",
        [importId, o],
      );
      if (!i.rows[0]) throw new TeamError("That import no longer exists.");
      if (i.rows[0].undone_by) throw new TeamError(`${i.rows[0].undone_by} already undid it.`);
      const teams = await q.query<{ id: string; name: string; registered: boolean }>(
        `select t.id::text, t.name,
                exists (select 1 from scenic_teams st join scenic_registrations r on r.team_id = st.id where st.org_team_id = t.id) as registered
         from org_teams t where t.import_id = $1 and t.org = $2 order by t.gender, t.grade, lower(t.name) for update`,
        [importId, o],
      );
      const removed: string[] = [];
      const kept: string[] = [];
      for (const t of teams.rows) {
        if (t.registered) {
          kept.push(t.name);
          continue;
        }
        const coaches = await q.query<{ coach_id: string }>("select coach_id from org_team_coaches where team_id = $1", [t.id]);
        await q.query("delete from org_teams where id = $1", [t.id]);
        for (const c of coaches.rows) await dropCoachRoleIfIdle(q, o, c.coach_id, viewer);
        removed.push(t.name);
      }
      for (const b of new Set(removed.map(baseName))) await settleOrgName(q, o, b);
      if (!kept.length)
        await q.query("update org_team_imports set undone_by = $2, undone_at = $3 where id = $1", [
          importId,
          by(viewer),
          deps.now(),
        ]);
      return { removed, kept };
    });
  });
}

// ---- Create teams for a Season (Earl, Dec 31): copy current teams into it, as Thunder's Advance a team ----

export type SeasonCopyTeam = { id: string; name: string; season: string | null; gender: string; grade: number; copied: boolean };

// The organization's teams in other Seasons, to copy into `season` (city-wide Admins and Directors of Programs):
// youngest grade first; `copied`: already copied into it.
export async function seasonCopyList(deps: Deps, viewer: SessionUser, org: unknown, season: unknown): Promise<SeasonCopyTeam[] | null> {
  const o = await teamsManagerOf(deps.pool, viewer, org);
  if (!o || typeof season !== "string" || !/^\d{1,18}$/.test(season) || (await teamScope(deps.pool, viewer, o)) !== "all") return null;
  const r = await deps.pool.query<SeasonCopyTeam>(
    `select t.id::text, t.name, s.name as season, t.gender, t.grade,
            exists (select 1 from org_teams c where c.copied_from = t.id and c.season_id = $2 and c.archived_at is null) as copied
       from org_teams t left join player_programs s on s.id = t.season_id
      where t.org = $1 and t.archived_at is null and t.season_id is distinct from $2
      order by t.grade, t.gender, lower(t.name)`,
    [o, season],
  );
  return r.rows;
}

// Copies the picked teams into the Season: the same name (another Season's), gender, grades, level, Alternate name,
// Center, staff and logo; not its players. A team already copied there is skipped, and so is REC when REC isn't open.
export async function copyTeamsToSeason(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  season: unknown,
  ids: unknown,
): Promise<Result<{ copied: string[]; skipped: string[] }>> {
  return run(async () => {
    const o = await mustManage(deps.pool, viewer, org);
    if ((await teamScope(deps.pool, viewer, o)) !== "all") throw new TeamError("Only an Admin or Director of Programs can create a Season's teams.");
    if (typeof season !== "string" || !/^\d{1,18}$/.test(season)) throw new TeamError("That Season is gone. Reload the page.");
    const picked = Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === "string" && /^\d{1,18}$/.test(x)))] : [];
    if (!picked.length) throw new TeamError("Check the teams to copy.");
    return withTx(deps.pool, async (q) => {
      const sn = await q.query<{ name: string }>("select name from player_programs where id = $1 and org = 'thunder' and kind = 'Season'", [season]);
      if (!sn.rows[0]) throw new TeamError("That Season is gone. Reload the page.");
      await lockTeams(q, o);
      const rec = await recAllowed(q, o, deps.now());
      const teams = await q.query<{ id: string; name: string; gender: Gender; low: number; grade: number; level: string; alt: string | null; head: string | null; copied: boolean }>(
        `select t.id::text, t.name, t.gender, t.grade_low as low, t.grade, t.level, t.alt_name as alt,
                (select u.last_name from org_team_coaches c join users u on u.coach_id = c.coach_id where c.team_id = t.id and c.role = 'HeadCoach') as head,
                exists (select 1 from org_teams c where c.copied_from = t.id and c.season_id = $3 and c.archived_at is null) as copied
           from org_teams t
          where t.org = $1 and t.id = any($2::bigint[]) and t.archived_at is null and t.season_id is distinct from $3
          order by t.grade, t.gender, lower(t.name)`,
        [o, picked, season],
      );
      const copied: string[] = [];
      const skipped: string[] = [];
      for (const t of teams.rows) {
        if (t.copied) {
          skipped.push(`${t.name}: already in ${sn.rows[0].name}`);
          continue;
        }
        if (t.level === "REC" && !rec) {
          skipped.push(`${t.name}: ${REC_CLOSED}`);
          continue;
        }
        // Its own name, unless that Season already has a team by it: then named by the rule (numbered).
        const taken = await q.query("select 1 from org_teams where org = $1 and season_id = $2 and lower(name) = lower($3)", [o, season, t.name]);
        const grades = [...new Set([t.low, t.grade])].map(gradeStr);
        const name = taken.rowCount ? await ruleName(q, o, t.gender, grades, t.head, null, null, t.alt, season) : t.name;
        const n = await q.query<{ id: string }>(
          `insert into org_teams (org, name, gender, grade_low, grade, level, created_by, created_at, alt_name, own_name,
                                  coach_first, coach_last, center_id, center_by, center_at, season_id, copied_from)
           select org, $2, gender, grade_low, grade, level, $3, $4, alt_name, own_name, coach_first, coach_last,
                  center_id, case when center_id is null then null else $3 end, case when center_id is null then null else $4::timestamptz end, $5, id
             from org_teams where id = $1 returning id::text`,
          [t.id, name, by(viewer), deps.now(), season],
        );
        const id = n.rows[0].id;
        await q.query(
          `insert into org_team_coaches (team_id, coach_id, role, added_by, added_at)
           select $1, coach_id, role, $3, $4 from org_team_coaches where team_id = $2 on conflict do nothing`,
          [id, t.id, by(viewer), deps.now()],
        );
        await q.query(
          `insert into team_logos (team_key, logo, logo_type, updated_by, updated_at)
           select 'o:' || $1, logo, logo_type, updated_by, updated_at from team_logos where team_key = 'o:' || $2
           on conflict (team_key) do nothing`,
          [id, t.id],
        );
        copied.push(name);
      }
      return { copied, skipped };
    });
  });
}
