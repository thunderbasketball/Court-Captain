// Register (SPEC.md section 13): from Scenic City's public League page (or its login page) while it has Team
// Registrations on, anyone registers their organization's teams in a program open for registration, no login first.
// One form: the organization's name (always: every registration makes an organization), the person registering (name,
// cell, email: they become its Owner), then each team (+ Add another team): gender, grade, its Head Coach (them, or
// someone else: name, cell, email), optional Assistant Coach, Manager and Team Parent, and for a League what it registers
// for (ALL Season or Game Days, with the fees). No Level is asked: COMP, or REC where the program has no COMP group for
// its grade. Each team is named by the usual rule for an organization's teams: "8B Testing Basketball Epps" (grade and
// gender, its short name, the Head Coach's last name), or with an optional Alternate name in its place ("8B Bolts Epps"). The person verifies their email
// with a code: a new cell chooses a PIN (their login); a cell with a login enters its PIN. Then the organization (with
// CourtClub on), its teams, their staff and registrations are made all at once (or nothing is), and they're logged in.
import { cleanSource, tagRegSource } from "./registration-links";
import { eventLink } from "./event-link";
import { hasFeature } from "./features";
import { pickDiscount } from "./discount-rules";
import { applyDiscount, discountRules, saveDiscount } from "./registration-discounts";
import type { PoolClient } from "pg";
import { myAccounts, switchSoloToOrg, type OrgAccount, type SoloAccount } from "./court-solo";
import { copyOf, partnerFor } from "./org-leagues";
import { cleanOrgName, insertOrganization, ORG_COLORS } from "./org-signup";
import { addSignupTeam } from "./org-teams";
import { orgHasArea } from "./org-admin";
import { TEAM_FITS } from "./thunder-leagues";
import { matchOrCreateUser } from "./user-match";
import {
  checkCode,
  checkPin,
  isVerified,
  issueCode,
  parentEmailIssue,
  lockCell,
  newPinError,
  getSessionUser,
  startSession,
  type Deps,
  type Step,
  type UserRow,
} from "./auth/service";
import { hashPin } from "./auth/crypto";
import { cleanEmail, cleanName, maskEmail } from "./auth/validate";
import { coachIdFromCell, normalizeCell } from "./phone";
import { closedReason, planChoice, type Choice, type ProgramOption } from "./program-options";
import { PROGRAM_LOGO_SQL, leagueEntry, parseChoice, saveChoice } from "./scenic-programs";
import { parseGrade } from "./scenic-teams";
import { cleanPlaceName } from "./scenic-partners";
import { withTx, type Queryable } from "./sql";
import type { StripeApi } from "./stripe/connect";
import { insertPayment, openCheckout, openCheckoutInPage, owed, payee, type InPage, type PayTeam } from "./stripe/registration";
import { easternDate } from "./time";

export const STAFF_ROLES = [
  { key: "AsstCoach", label: "Assistant Coach" },
  { key: "Manager", label: "Manager" },
  { key: "TeamParent", label: "Team Parent" },
] as const;
type StaffRole = (typeof STAFF_ROLES)[number]["key"];

export { MY_ROLES, type MyRole } from "./team-roles";
import { MY_ROLES, type MyRole } from "./team-roles";
type Staff = { role: StaffRole; first: string; last: string; cell: string; email: string | null };

export type TeamSignupInput = {
  programId: unknown;
  orgName: unknown;
  orgShort?: unknown;
  single?: unknown; // One team (Earl, Dec 27): orgName is the team's name; the organization is named for it
  first: unknown; // the person registering (the organization's Owner)
  last: unknown;
  cell: unknown;
  email: unknown;
  pin?: unknown; // a cell with a login: its PIN
  pin1?: unknown; // a new cell: the PIN they choose
  pin2?: unknown;
  // Each team: { gender, grade, head: "me" | { first, last, cell, email }, staff: [{ role, first, last, cell, email }],
  // choice (a League: { allSeason, days: [{ date, kind }] }) }
  teams: unknown;
  source?: unknown; // the tracked link they came through (read from its cookie on the server; lib/registration-links)
};

export const MAX_SIGNUP_TEAMS = 20;

// verified: the login's confirmed email (registering with it needs no code), or null.
export type HeadCoachInfo = { first: string; last: string; email: string; verified: string | null };
export type TeamStep =
  | { step: "pin" } // the cell has a login: its PIN first
  | { step: "resetCode"; maskedEmail: string } // Forgot PIN: a code went to their verified email
  // coach: filled in from their login, after the PIN; accounts: their CourtSolo accounts and organizations (asked first)
  | { step: "form"; existing: boolean; coach?: HeadCoachInfo; accounts?: { solo: SoloAccount[]; orgs: OrgAccount[] }; teams?: MyTeam[] }
  | { step: "code"; maskedEmail: string }
  | Exclude<Step, { step: "loggedIn" }>;

const err = (message: string): TeamStep => ({ step: "error", message });

export type OpenProgram = {
  id: string;
  name: string;
  kind: string;
  startsOn: string;
  endsOn: string;
  regCloses: string;
  logo: string | null; // its logo's link
  recLimited: boolean; // REC open only to the organizations Scenic City picked
  // A League's options and Game Days; recOnly: the groups ("Boys 3") that are only REC there (ALL Season only).
  league: { options: ProgramOption[]; gameDates: string[]; recOnly: string[] } | null;
  groups: string[]; // the genders and grades it has ("Boys 5", "Coed -1"): the form offers only these
};

// Programs open for registration today, by start date.
export async function openPrograms(q: Pick<Queryable, "query">, now: Date): Promise<OpenProgram[]> {
  const r = await q.query<Omit<OpenProgram, "league" | "groups">>(
    `select id::text, name, kind, starts_on::text as "startsOn", ends_on::text as "endsOn", reg_closes::text as "regCloses",
            ${PROGRAM_LOGO_SQL} as logo, rec_limited_by is not null as "recLimited"
       from scenic_programs p
      where reg_opens <= $1::date and reg_closes >= $1::date order by starts_on, lower(name), id`,
    [easternDate(now)],
  );
  const g = await q.query<{ id: string; groups: string[] }>(
    `select d.program_id::text as id, array_agg(distinct d.gender || ' ' || g.grade) as groups
       from scenic_divisions d join scenic_grade_groups g on g.division_id = d.id
      where d.program_id = any($1::bigint[]) group by d.program_id`,
    [r.rows.map((p) => p.id)],
  );
  const groupsOf = (id: string) => g.rows.find((x) => x.id === id)?.groups ?? [];
  return Promise.all(
    r.rows.map(async (p0) => {
      const p = { ...p0, groups: groupsOf(p0.id) };
      if (p.kind !== "League") return { ...p, league: null };
      const { options, gameDates } = await leagueEntry(q, p.id, null);
      const rec = await q.query<{ g: string }>(
        `select d.gender || ' ' || g.grade as g from scenic_divisions d join scenic_grade_groups g on g.division_id = d.id
          where d.program_id = $1 group by d.gender, g.grade having bool_and(g.level = 'REC')`,
        [p.id],
      );
      return { ...p, league: { options, gameDates, recOnly: rec.rows.map((x) => x.g) } };
    }),
  );
}

// The team's level in this program: COMP, or REC where there's no COMP group for its gender and grade.
async function levelIn(q: Pick<Queryable, "query">, programId: string, gender: string, grade: number) {
  const r = await q.query<{ level: string }>(
    `select g.level from scenic_divisions d join scenic_grade_groups g on g.division_id = d.id
      where d.program_id = $1 and (d.gender = $2 or d.gender = 'Coed') and g.grade = $3`,
    [programId, gender, grade],
  );
  const levels = r.rows.map((x) => x.level);
  return levels.includes("COMP") ? "COMP" : levels.includes("REC") ? "REC" : null;
}

// Something that stops the whole registration (nothing kept).
class Stop extends Error {}

// A new organization's name: free among CourtCaptain's organizations (any capitals).
const orgNameTaken = async (q: Pick<Queryable, "query">, name: string) =>
  !!(await q.query("select 1 from organizations where lower(name) = lower($1)", [name])).rowCount;

// Step 1: the person's cell. A cell with a login enters its PIN next (teamSignupPin); a new one goes to the form.
export async function teamSignupLookup(deps: Deps, cellInput: unknown): Promise<TeamStep> {
  const cell = typeof cellInput === "string" ? normalizeCell(cellInput) : null;
  if (!cell) return err("Enter your 10-digit cell number.");
  if (!(await openPrograms(deps.pool, deps.now())).length) return err("Team registration isn't open right now.");
  const u = await deps.pool.query<{ active: boolean }>("select active from users where cell = $1", [cell]);
  if (u.rows[0] && !u.rows[0].active) return err("That cell's account is deactivated. Please contact Scenic City.");
  return u.rows[0] ? { step: "pin" } : { step: "form", existing: false };
}

// Step 1b: a cell with a login enters its PIN (the usual tries and lockout). Right, the form opens with the Head Coach's
// name and email from their login. The PIN is checked again when the code is sent.
// The teams someone has, for One team (Earl, Dec 27): those of organizations where they run the teams (Owner, Admin, a
// Director of Programs: they can register them) and those they're on the staff of elsewhere (registered by that
// organization). Thunder's: the teams whose Season is on for the event. Sorted by organization, then team.
// staff: they're on its staff (Head Coach, Assistant Coach, Team Manager…); else a team of an organization they run.
export type MyTeam = { org: string; orgName: string; id: string; name: string; canRegister: boolean; registered: boolean; staff: boolean };
export async function myTeamsFor(deps: Pick<Deps, "pool">, coachId: string, programId: string): Promise<MyTeam[]> {
  type Row = { org: string; orgName: string; id: string; name: string; registered: boolean; staff: boolean };
  const [others, thunder] = await Promise.all([
    deps.pool.query<Row>(
      `select t.org, o.name as "orgName", t.id::text, t.name,
              exists (select 1 from scenic_teams st join scenic_registrations r on r.team_id = st.id
                       where st.org_team_id = t.id and r.program_id = $2 and r.removed_by is null) as registered,
              exists (select 1 from org_team_coaches c where c.team_id = t.id and c.coach_id = $1) as staff
         from org_teams t join organizations o on o.slug = t.org
        where t.archived_at is null and t.org not in ('thunder', 'scenic-city')
          and ${TEAM_FITS("t", "(select starts_on from scenic_programs where id = $2)", "season_id")}
          and (exists (select 1 from org_roles x where x.coach_id = $1 and x.org = t.org)
               or exists (select 1 from org_team_coaches c where c.team_id = t.id and c.coach_id = $1))`,
      [coachId, programId],
    ),
    deps.pool.query<Row>(
      `select 'thunder' as org, coalesce((select name from organizations where slug = 'thunder'), 'Thunder') as "orgName",
              t.id::text, t.name,
              exists (select 1 from scenic_teams st join scenic_registrations r on r.team_id = st.id
                       where st.thunder_team_id = t.id and r.program_id = $2 and r.removed_by is null) as registered,
              exists (select 1 from team_staff s where s.team_id = t.id and s.coach_id = $1) as staff
         from teams t join scenic_programs p on p.id = $2
        where ${TEAM_FITS("t", "p.starts_on")}`,
      [coachId, programId],
    ),
  ]);
  const rows = [...others.rows, ...thunder.rows];
  const runs = new Map<string, boolean>();
  // Where they run the teams (another organization's also needs its teams in the app, as the event page does).
  for (const org of new Set(rows.map((r) => r.org)))
    runs.set(
      org,
      (await orgHasArea(deps.pool, coachId, org as never, "teams")) && (org === "thunder" || (await hasFeature(deps.pool, org, "team-building"))),
    );
  return rows
    .filter((r) => runs.get(r.org) || r.staff)
    .map((r) => ({
      org: r.org,
      orgName: r.orgName,
      id: r.id,
      name: r.name,
      registered: r.registered,
      canRegister: !!runs.get(r.org) && !r.registered,
      staff: r.staff,
    }))
    .sort((a, b) => a.orgName.localeCompare(b.orgName) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

// Logged in on the event's page: who they are, so the form starts from their login (no cell or PIN).
export type SignupMe = HeadCoachInfo & { cell: string };
export async function signupMe(q: Pick<Queryable, "query">, coachId: string): Promise<SignupMe | null> {
  const u = (await q.query<CoachRow>("select * from users where coach_id = $1 and active", [coachId])).rows[0];
  return u?.cell ? { cell: u.cell, ...coachInfo(u) } : null;
}

// `programId`: One team on an event's form: their teams, to pick one or a New team.
export async function teamSignupPin(deps: Deps, cellInput: unknown, pin: unknown, programId?: unknown): Promise<TeamStep> {
  const cell = typeof cellInput === "string" ? normalizeCell(cellInput) : null;
  if (!cell) return err("Enter your 10-digit cell number.");
  const s = await withTx(deps.pool, async (q) => {
    await lockCell(q, cell);
    const u = await q.query<
      UserRow & { first_name: string; last_name: string; email: string | null; verified_email: string | null }
    >("select * from users where cell = $1", [cell]);
    const user = u.rows[0];
    if (!user) return { step: "form" as const, existing: false };
    if (!user.active) return err("That cell's account is deactivated. Please contact Scenic City.");
    const bad = await checkPin(deps, q, user, pin);
    if (bad) return bad as TeamStep;
    const accounts = await myAccounts(q, user.coach_id, easternDate(deps.now()));
    return { step: "form" as const, existing: true, coach: coachInfo(user), accounts, coachId: user.coach_id };
  });
  if (s.step !== "form" || !("coachId" in s)) return s;
  const { coachId, ...form } = s;
  const event = typeof programId === "string" && /^\d+$/.test(programId) ? programId : null;
  return event ? { ...form, teams: await myTeamsFor(deps, coachId, event) } : form;
}

function cleanStaff(v: unknown): Staff[] | string {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > STAFF_ROLES.length) return "Check the team's other staff.";
  const out: Staff[] = [];
  for (const s of v as Record<string, unknown>[]) {
    const role = STAFF_ROLES.find((r) => r.key === s?.role);
    if (!role) return "Check the team's other staff.";
    const label = role.label;
    const blank = [s.first, s.last, s.cell, s.email].every((x) => typeof x !== "string" || !x.trim());
    if (blank) continue; // left empty: optional
    const first = cleanName(s.first);
    const last = cleanName(s.last);
    if (!first || !last) return `${label}: enter a first and last name (letters only), or leave all of it empty.`;
    const cell = typeof s.cell === "string" ? normalizeCell(s.cell) : null;
    if (!cell) return `${label}: enter a 10-digit cell number.`;
    const email = typeof s.email === "string" && s.email.trim() ? cleanEmail(s.email) : null;
    if (typeof s.email === "string" && s.email.trim() && !email) return `${label}: enter a valid email, or leave it empty.`;
    if (out.some((x) => x.role === role.key)) return "Check the team's other staff.";
    out.push({ role: role.key, first, last, cell, email });
  }
  return out;
}

// Forgot PIN (on the PIN step): a code to the login's verified email (shown masked), then a new PIN with it. Like the
// login's Forgot PIN (works while locked out), but it opens the form instead of logging in.
type CoachRow = UserRow & { first_name: string; last_name: string; email: string | null; verified_email: string | null };
const coachInfo = (u: CoachRow) => ({
  first: u.first_name,
  last: u.last_name,
  email: u.verified_email ?? u.email ?? "",
  verified: u.verified_email ? u.verified_email.trim().toLowerCase() : null,
});

export async function teamSignupForgot(deps: Deps, cellInput: unknown): Promise<TeamStep> {
  const cell = typeof cellInput === "string" ? normalizeCell(cellInput) : null;
  if (!cell) return err("Enter your 10-digit cell number.");
  return withTx(deps.pool, async (q) => {
    await lockCell(q, cell);
    const user = (await q.query<CoachRow>("select * from users where cell = $1", [cell])).rows[0];
    if (!user) return { step: "form" as const, existing: false };
    if (!user.active) return err("That cell's account is deactivated. Please contact Scenic City.");
    if (!isVerified(user))
      return err("This login has no confirmed email to send a code to. Please contact Scenic City to reset the PIN.");
    const email = user.verified_email!.trim().toLowerCase();
    const fail = await issueCode(deps, q, cell, "reset", email);
    return (fail as TeamStep | null) ?? { step: "resetCode" as const, maskedEmail: maskEmail(email) };
  });
}

export async function teamSignupReset(
  deps: Deps,
  cellInput: unknown,
  code: unknown,
  pin1: unknown,
  pin2: unknown,
): Promise<TeamStep> {
  const cell = typeof cellInput === "string" ? normalizeCell(cellInput) : null;
  if (!cell) return err("Enter your 10-digit cell number.");
  const pinError = newPinError(pin1, pin2);
  if (pinError) return err(pinError);
  const pinHash = await hashPin(pin1 as string);
  return withTx(deps.pool, async (q) => {
    await lockCell(q, cell);
    const user = (await q.query<CoachRow>("select * from users where cell = $1", [cell])).rows[0];
    if (!user || !user.active || !isVerified(user)) return err("That code didn't work. Start again.");
    const c = await checkCode(deps, q, cell, "reset", code);
    if (!c.ok) return c.step as TeamStep;
    await q.query("update users set pin_hash = $2, updated_at = $3 where coach_id = $1", [user.coach_id, pinHash, deps.now()]);
    await q.query("delete from pin_lockouts where cell = $1", [cell]);
    const accounts = await myAccounts(q, user.coach_id, easternDate(deps.now()));
    return { step: "form" as const, existing: true, coach: coachInfo(user), accounts };
  });
}

type Head = "me" | { first: string; last: string; cell: string; email: string | null };
type SignupTeam = {
  alt: string | null; // its Alternate name (in its name in place of the organization's)
  gender: "Boys" | "Girls" | "Coed";
  low: number;
  grade: number;
  level: string;
  head: Head;
  myRole?: MyRole; // the person registering's role on it (older sign-ups: Head Coach when "me", else Org Director)
  staff: Staff[];
  choice: Choice | null;
};

// Each team, checked (gender and grade, its Head Coach, its other staff, and a League's choice); a message when wrong.
async function cleanTeams(
  deps: Deps,
  raw: unknown,
  program: OpenProgram,
  registrant: { cell: string },
): Promise<SignupTeam[] | string> {
  if (!Array.isArray(raw) || !raw.length) return "Add a team.";
  if (raw.length > MAX_SIGNUP_TEAMS) return `Register up to ${MAX_SIGNUP_TEAMS} teams at a time.`;
  const today = easternDate(deps.now());
  const out: SignupTeam[] = [];
  for (const [i, v] of (raw as Record<string, unknown>[]).entries()) {
    const label = raw.length > 1 ? `Team ${i + 1}: ` : "";
    const gender = v?.gender === "Boys" || v?.gender === "Girls" || v?.gender === "Coed" ? v.gender : null;
    if (!gender) return `${label}Pick Boys or Girls.`;
    const g = parseGrade(v.grade);
    if (!g) return `${label}Pick a grade.`;
    // Pre-K (ages 3 and 4) teams are Coed; Coed teams are Pre-K.
    if (g.grade === -1 && gender !== "Coed") return `${label}Pre-K teams are Coed.`;
    if (g.grade !== -1 && gender === "Coed") return `${label}Only Pre-K teams are Coed; pick Boys or Girls.`;
    const level = await levelIn(deps.pool, program.id, gender, g.grade);
    if (!level) return `${label}${program.name} has no group for ${gender} in this grade.`;
    if (level === "REC" && program.recLimited) return `${label}REC in ${program.name} is for invited organizations only.`;
    // Their role on it; not its Head Coach: the Head Coach's name and cell (their email is theirs to add and verify
    // when they first log in; given, it's kept).
    const picked = MY_ROLES.find((r) => r.key === v.myRole)?.key;
    let myRole: MyRole = picked ?? (v.head === "me" ? "HeadCoach" : "OrgDirector");
    let head: Head = "me";
    if (myRole !== "HeadCoach") {
      const h = v.head as Record<string, unknown> | null;
      const first = cleanName(h?.first);
      const last = cleanName(h?.last);
      if (!first || !last) return `${label}Enter the Head Coach's first and last name (letters only).`;
      const cell = typeof h?.cell === "string" ? normalizeCell(h.cell) : null;
      if (!cell) return `${label}Enter the Head Coach's 10-digit cell number.`;
      const given = typeof h?.email === "string" && h.email.trim() !== "";
      const email = given ? cleanEmail(h?.email) : null;
      if (given && !email) return `${label}Enter a valid email for the Head Coach, or leave it empty.`;
      if (cell !== registrant.cell) head = { first, last, cell, email };
      else if (picked) return `${label}That's your cell. Enter the Head Coach's own cell, or pick Head Coach as your role.`;
      else myRole = "HeadCoach"; // an older form: their own cell makes them its Head Coach
    }
    // Its optional Alternate name: in its name in place of the organization's ("8B Bolts Epps").
    const alt = typeof v.alt === "string" && v.alt.trim() ? cleanPlaceName(v.alt) : null;
    if (typeof v.alt === "string" && v.alt.trim() && !alt)
      return `${label}Alternate name: letters, numbers and simple punctuation, up to 60 characters.`;
    const staff = cleanStaff(v.staff);
    if (typeof staff === "string") return `${label}${staff}`;
    if (staff.some((x) => x.role === myRole))
      return `${label}You're its ${MY_ROLES.find((r) => r.key === myRole)?.label}: leave that one out of Other staff.`;
    let choice: Choice | null = null;
    if (program.league) {
      choice = parseChoice(v.choice);
      if (!choice || (!choice.allSeason && !choice.days.length)) return `${label}Pick ALL Season or at least one date.`;
      if (choice.days.some((d) => d.date < today)) return `${label}Past Game Days can't be picked.`;
      const none = { allSeason: false, days: [] };
      const plan = planChoice(program.league.options, program.league.gameDates, none, choice);
      if ("error" in plan) return `${label}${plan.error}`;
      const closed = closedReason(program.league.options, program.league.gameDates, none, choice, today);
      if (closed) return `${label}${closed}`;
    }
    out.push({ alt, gender, low: g.low, grade: g.grade, level, head, myRole, staff, choice });
  }
  return out;
}

// Step 2: check everything, then email the person registering a code. Nothing is saved until the code checks out. A
// login whose email is already verified (and unchanged) skips the code: registered right away, as after the code.
// `asCoach`: logged in (the session's person, read on the server): their own login needs no PIN.
export async function teamSignupStart(deps: Deps, input: TeamSignupInput, pay?: PayWith, asCoach?: string): Promise<Finished> {
  const orgName = cleanOrgName(input.orgName, 60);
  if (!orgName) return err(`Enter your ${input.single === true ? "team's" : "organization's"} name: letters, numbers and simple punctuation.`);
  const single = input.single === true;
  const orgShort =
    typeof input.orgShort === "string" && input.orgShort.trim() ? cleanOrgName(input.orgShort, 20) : orgName.length <= 20 ? orgName : null;
  if (!orgShort) return err(`Enter a short name for your ${single ? "team" : "organization"} (up to 20 characters), e.g. "Hixson Hoops".`);
  if (single) {
    if (!Array.isArray(input.teams) || input.teams.length !== 1) return err("One team: register just the one.");
    if ((input.teams[0] as Record<string, unknown>)?.myRole === "OrgDirector") return err("Pick Head Coach, Assistant Coach or Team Manager.");
  }
  const first = cleanName(input.first);
  const last = cleanName(input.last);
  if (!first || !last) return err("Enter your first and last name (letters only).");
  const cell = typeof input.cell === "string" ? normalizeCell(input.cell) : null;
  if (!cell) return err("Enter your 10-digit cell number.");
  const email = cleanEmail(input.email);
  if (!email) return err("Enter your email.");
  const program = (await openPrograms(deps.pool, deps.now())).find((x) => x.id === input.programId);
  if (!program) return err("Pick a program open for registration.");
  const teams = await cleanTeams(deps, input.teams, program, { cell });
  if (typeof teams === "string") return err(teams);
  if (await nameTaken(deps.pool, orgName, cell, deps.now())) // an organization, or someone else's new team waiting to be paid
    return err(`There's already ${single ? "a team or organization" : "an organization"} named ${orgName} on CourtCaptain.`);
  const s = await withTx(deps.pool, async (q): Promise<TeamStep | { step: "verified"; payload: Payload }> => {
    await lockCell(q, cell);
    const u = await q.query<
      Pick<UserRow, "coach_id" | "active" | "pin_hash" | "cell" | "first_name" | "last_name"> & { verified_email: string | null }
    >("select coach_id, active, pin_hash, cell, first_name, last_name, verified_email from users where cell = $1", [cell]);
    const user = u.rows[0];
    let pinHash: string | null = null;
    if (user) {
      if (!user.active) return err("That cell's account is deactivated. Please contact Scenic City.");
      if (asCoach !== user.coach_id) {
        if (asCoach) return err("That isn't your login's cell. Log in again.");
        const bad = await checkPin(deps, q, user as UserRow, input.pin);
        if (bad) return bad as TeamStep; // a wrong PIN or a lockout
      }
    } else if (asCoach) {
      return err("That isn't your login's cell. Log in again.");
    } else {
      const clash = await q.query("select 1 from users where coach_id = $1", [coachIdFromCell(cell)]);
      if (clash.rowCount) return err("That number is already in use. Please contact Scenic City.");
      const notTheirs = await parentEmailIssue(q, cell, email); // a parent's cell: the email on that registration
      if (notTheirs) return err(notTheirs);
      const pinError = newPinError(input.pin1, input.pin2);
      if (pinError) return err(pinError);
      pinHash = await hashPin(input.pin1 as string);
    }
    const payload: Payload = {
      programId: program.id,
      org: { name: orgName, short: orgShort },
      teams: single ? teams.map((t) => ({ ...t, alt: null })) : teams,
      single,
      first: user ? user.first_name : first, // a login keeps its own name
      last: user ? user.last_name : last,
      pinHash,
      existing: !!user,
      toCart: !!asCoach,
      source: cleanSource(input.source),
    };
    if (user?.verified_email && user.verified_email.trim().toLowerCase() === email) return { step: "verified", payload };
    const fail = await issueCode(deps, q, cell, "team", email, payload as unknown as Record<string, unknown>);
    return (fail as TeamStep | null) ?? { step: "code", maskedEmail: maskEmail(email) };
  });
  if (s.step !== "verified") return s;
  return finishSignup(deps, cell, s.payload, email, pay);
}

type Payload = {
  programId: string;
  org: { name: string; short: string };
  single?: boolean; // one team, named as the organization is (its own name in the League)
  teams: SignupTeam[];
  first: string;
  last: string;
  pinHash: string | null;
  existing: boolean;
  toCart?: boolean; // started from their login: the new teams go in their cart, paid with the rest (Earl, Dec 27)
  source?: string | null; // the tracked registration link they came through
};

// Step 3: the code. Makes the login (or confirms the email of the one there), the organization, its teams and their
// registrations; logs them in. When the League takes cards and the teams cost something (`pay`: Stripe and this site's
// address), the teams are registered once it's paid: `pay` in the answer is Stripe Checkout's address (one payment for
// all the teams). If Checkout can't open, they're logged in with their teams made but not registered (Register ALL Teams).
type PayWith = { stripe: StripeApi | null; base: string; inPage?: boolean };
// A Head Coach who isn't the person registering, for the steps to get them logged in (shown when it's done).
export type NewCoach = { team: string; name: string; cell: string };
type Finished =
  | TeamStep
  | {
      step: "loggedIn";
      token: string;
      expiresAt: Date;
      programId: string;
      slug: string;
      coaches: NewCoach[];
      pay?: string;
      payInPage?: InPage;
      inCart?: string; // in their cart (not paid or registered yet): the event's page, where the cart is
      back?: string; // nothing made until it's paid: Cancel goes back to the event's page
    };

export async function teamSignupComplete(deps: Deps, cellInput: unknown, code: unknown, pay?: PayWith): Promise<Finished> {
  const cell = typeof cellInput === "string" ? normalizeCell(cellInput) : null;
  if (!cell) return err("Enter your 10-digit cell number.");
  // The code is checked (and a wrong try counted) on its own; the rest goes in all at once or not at all.
  const c = await withTx(deps.pool, async (q) => {
    await lockCell(q, cell);
    return checkCode(deps, q, cell, "team", code);
  });
  if (!c.ok) return c.step as TeamStep; // a wrong or expired code
  const p = c.row.payload as unknown as Payload;
  if (!p?.org || !Array.isArray(p.teams)) return err("That registration is from before an update. Start again.");
  return finishSignup(deps, cell, p, c.row.email, pay);
}

// After the code (or right away for an email already verified). Costs something (and the League takes cards, or it's
// going in their cart): nothing is made yet (Earl, Dec 27): its details wait in pending_signups, then Stripe (or the
// cart); paying makes it all (makePending). Free, or no card payments: made and registered now, as before.
async function finishSignup(deps: Deps, cell: string, p: Payload, email: string, pay?: PayWith): Promise<Finished> {
  let done;
  try {
    done = await withTx(deps.pool, (q) => registerAll(deps, q, cell, p, email, pay?.stripe ?? null));
  } catch (e) {
    if (e instanceof Stop) return err(`${e.message} Start again.`);
    throw e;
  }
  const { paymentId, ...s } = done;
  if (!paymentId || !pay?.stripe) return s;
  try {
    // Cancel (Stripe's own page): back to the event's page; nothing was made, and it waits in their cart.
    const back = `${s.back ?? `/org/${encodeURIComponent(s.slug)}`}${(s.back ?? "").includes("?") ? "&" : "?"}paid=cancelled`;
    if (pay.inPage) return { ...s, payInPage: await openCheckoutInPage({ pool: deps.pool, stripe: pay.stripe, now: deps.now }, paymentId, pay.base) };
    const url = await openCheckout({ pool: deps.pool, stripe: pay.stripe, now: deps.now }, paymentId, pay.base, back);
    return { ...s, pay: url };
  } catch (e) {
    console.error("Stripe Checkout didn't open for a new registration:", e);
    return s; // logged in; it waits in their cart
  }
}

// A name free for a new organization: no organization has it, and nobody else's new team waiting to be paid holds it.
async function nameTaken(q: Pick<Queryable, "query">, name: string, cell: string, now: Date) {
  if (await orgNameTaken(q, name)) return true;
  const r = await q.query(
    `select 1 from pending_signups s join users u on u.coach_id = s.coach_id
      where lower(s.org_name) = lower($1) and s.made_at is null and s.expires_at > $2 and u.cell <> $3`,
    [name, now, cell],
  );
  return !!r.rowCount;
}

export const PENDING_DAYS = 7; // a new team waits this long in a cart, its name held
type PendingLine = { name: string; choice: Choice | null; cents: number; fullCents: number | null; discountPercent: number | null };

async function registerAll(deps: Deps, q: PoolClient, cell: string, p: Payload, email: string, stripe: StripeApi | null) {
  const now = deps.now();
  const to = await payee(q, stripe); // the League takes cards: register once it's paid
  await lockCell(q, cell);
  // One new organization name at a time.
  await q.query("select pg_advisory_xact_lock(hashtext('org-names'))");
  if (await nameTaken(q, p.org.name, cell, now)) throw new Stop(`There's already an organization named ${p.org.name}.`);
  const open = await q.query(
    "select 1 from scenic_programs where id = $1 and reg_opens <= $2::date and reg_closes >= $2::date for share",
    [p.programId, easternDate(now)],
  );
  if (!open.rowCount) throw new Stop("Registration for that program has closed.");
  const coachId = await headCoach(q, cell, p, email, now);
  if (!coachId) throw new Stop("That number is already in use. Please contact Scenic City.");
  const who = `${p.first} ${p.last}`;
  if (to || p.toCart) {
    const price = await priceSignup(q, p, coachId, now);
    if (price.lines.some((l) => l.cents > 0)) {
      // Started again with the same name: the newer one replaces theirs.
      await q.query("delete from pending_signups where coach_id = $1 and lower(org_name) = lower($2) and made_at is null", [coachId, p.org.name]);
      const { pinHash: _pin, ...keep } = p;
      void _pin;
      const id = (
        await q.query<{ id: string }>(
          `insert into pending_signups (coach_id, program_id, org_name, payload, lines, discount_label, created_at, expires_at)
           values ($1, $2, $3, $4, $5, $6, $7, $7::timestamptz + make_interval(days => $8)) returning id::text`,
          [coachId, p.programId, p.org.name, JSON.stringify(keep), JSON.stringify(price.lines), price.discount?.label.slice(0, 80) ?? null, now, PENDING_DAYS],
        )
      ).rows[0].id;
      const ev = (await q.query<{ name: string; starts: string | null }>("select name, starts_on::text as starts from scenic_programs where id = $1", [p.programId])).rows[0];
      const back = eventLink("scenic-city", { id: p.programId, name: ev.name, startsOn: ev.starts });
      let paymentId: string | null = null;
      if (!p.toCart && to) {
        paymentId = await insertPayment(q, to, { programId: p.programId, teamOrg: null, teams: price.lines.map(payLine), startedBy: who, now, discount: price.discount });
        await q.query("update registration_payments set signup_id = $2 where id = $1", [paymentId, id]);
      }
      const s = await startSession(deps, q, coachId);
      if (s.step !== "loggedIn") throw new Stop("Couldn't log in.");
      // The Head Coaches' login steps use Scenic City's page: their logins are made once it's paid.
      return { ...s, programId: p.programId, slug: "scenic-city", paymentId, coaches: price.coaches, back, inCart: p.toCart || !to ? back : undefined };
    }
  }
  // Free (or no card payments): made and registered now.
  const m = await makeAll(q, p, coachId, now);
  const placedNow: string[] = [];
  for (const [i, t] of m.made.entries()) {
    const placed = await saveChoice(q, p.programId, t.copy, t.choice ?? undefined, who, now);
    if ("error" in placed) throw new Stop(`${p.teams.length > 1 ? `Team ${i + 1}: ` : ""}${placed.error}`);
    placedNow.push(t.copy);
  }
  // Registration discounts: the teams in this one sign-up (the tier), the better one.
  await saveDiscount(q, p.programId, placedNow, pickDiscount(await discountRules(q, m.slug), placedNow.length));
  await tagRegSource(q, p.programId, placedNow, p.source);
  const s = await startSession(deps, q, coachId);
  if (s.step !== "loggedIn") throw new Stop("Couldn't log in.");
  return { ...s, programId: p.programId, slug: m.slug, paymentId: null as string | null, coaches: m.coaches, back: undefined as string | undefined, inCart: undefined as string | undefined };
}

const payLine = (l: PendingLine): PayTeam => ({
  teamId: "", // not made yet
  orgTeamId: null,
  name: l.name,
  choice: l.choice ?? undefined,
  cents: l.cents,
  fullCents: l.fullCents ?? undefined,
  discountPercent: l.discountPercent,
});

// The organization, its teams (with their staff) and each team's League copy, made (in the caller's transaction).
async function makeAll(q: PoolClient, p: Payload, coachId: string, now: Date) {
  const who = `${p.first} ${p.last}`;
  const slug = await insertOrganization(q, {
    name: p.org.name,
    short: p.org.short,
    kind: "Organization",
    color: ORG_COLORS[0],
    logo: null,
    byName: who,
    ownerId: coachId,
    now,
    on: ["court-club"],
  });
  const partner = await partnerFor(q, slug, who);
  const coaches: NewCoach[] = [];
  const made: { orgTeamId: string; copy: string; choice: Choice | null; name: string }[] = [];
  const person = async (x: { first: string; last: string; cell: string; email: string | null }) => {
    const m = await matchOrCreateUser(q, x, now);
    if ("error" in m) throw new Stop(m.error);
    return { coachId: m.coachId, lastName: m.lastName };
  };
  for (const t of p.teams) {
    const head = t.head === "me" ? { coachId, lastName: p.last } : await person(t.head);
    const staff: Parameters<typeof addSignupTeam>[3] = [{ ...head, role: "HeadCoach" }];
    // An Assistant Coach or Team Manager registering: on its staff in that role (an Org Director runs it from the organization).
    if (t.head !== "me" && (t.myRole === "AsstCoach" || t.myRole === "Manager")) staff.push({ coachId, lastName: p.last, role: t.myRole });
    for (const x of t.staff) staff.push({ ...(await person(x)), role: x.role as never });
    // In the event's Season (Dec 31), so it's offered that event.
    const season = (await q.query<{ s: string | null }>("select season_at(starts_on)::text as s from scenic_programs where id = $1", [p.programId])).rows[0]?.s ?? null;
    const team = await addSignupTeam(q, slug, { ...t, ownName: p.single ? p.org.name : null, season }, staff, who, now);
    if (t.head !== "me") coaches.push({ team: team.name, name: `${t.head.first} ${t.head.last}`, cell: t.head.cell });
    const copy = await copyOf(q, team.id, partner, who, now);
    const name = (await q.query<{ name: string }>("select name from scenic_teams where id = $1", [copy])).rows[0]?.name ?? team.name;
    made.push({ orgTeamId: team.id, copy, choice: t.choice, name });
  }
  return { slug, coaches, made };
}

// What a new sign-up costs: made in a dry run (undone), each team priced, and the tier's discount for them together.
async function priceSignup(q: PoolClient, p: Payload, coachId: string, now: Date) {
  const who = `${p.first} ${p.last}`;
  await q.query("savepoint price");
  try {
    const m = await makeAll(q, p, coachId, now);
    const teams: PayTeam[] = [];
    const names = new Map<string, string>();
    for (const [i, t] of m.made.entries()) {
      const cost = await owed(q, p.programId, t.copy, t.choice ?? undefined, who, now);
      if ("error" in cost) throw new Stop(`${p.teams.length > 1 ? `Team ${i + 1}: ` : ""}${cost.error}`);
      teams.push({ teamId: t.copy, orgTeamId: null, choice: t.choice, cents: cost.cents });
      names.set(t.copy, t.name);
    }
    const cut = applyDiscount(teams, pickDiscount(await discountRules(q, m.slug), teams.filter((t) => t.cents > 0).length));
    const lines: PendingLine[] = cut.lines.map((l) => ({
      name: names.get(l.teamId!) ?? "Team",
      choice: (l.choice as Choice | null | undefined) ?? null,
      cents: l.cents,
      fullCents: l.fullCents ?? null,
      discountPercent: l.discountPercent ?? null,
    }));
    return { lines, discount: cut.discount, coaches: m.coaches };
  } finally {
    await q.query("rollback to savepoint price");
  }
}

// A held sign-up, priced again for paying (its name still free, registration still open): its lines and discount.
export async function repricePending(q: PoolClient, id: string, coachId: string, now: Date) {
  const r = (
    await q.query<{ payload: Payload; org_name: string; cell: string }>(
      `select s.payload, s.org_name, u.cell from pending_signups s join users u on u.coach_id = s.coach_id
        where s.id = $1 and s.coach_id = $2 and s.made_at is null and s.expires_at > $3 for update of s`,
      [id, coachId, now],
    )
  ).rows[0];
  if (!r) throw new Stop("That new team is no longer in your cart.");
  await q.query("select pg_advisory_xact_lock(hashtext('org-names'))");
  if (await nameTaken(q, r.org_name, r.cell, now)) throw new Stop(`There's already an organization named ${r.org_name}: remove it and register it again with another name.`);
  const open = await q.query("select 1 from scenic_programs where id = $1 and reg_opens <= $2::date and reg_closes >= $2::date", [r.payload.programId, easternDate(now)]);
  if (!open.rowCount) throw new Stop("Registration for that program has closed.");
  const price = await priceSignup(q, r.payload, coachId, now);
  await q.query("update pending_signups set lines = $2, discount_label = $3 where id = $1", [id, JSON.stringify(price.lines), price.discount?.label.slice(0, 80) ?? null]);
  return { teams: price.lines.map(payLine), discount: price.discount, startedBy: `${r.payload.first} ${r.payload.last}`, programId: r.payload.programId };
}

// Paid: the held sign-up made (the organization, its teams and staff, their League copies), for confirmPayment to
// register. Its name taken meanwhile, or a person who can't be added: why, and nothing is made (refunded by the League).
export async function makePending(q: PoolClient, id: string, now: Date): Promise<{ slug: string; teams: { orgTeamId: string; copy: string; name: string }[] } | { error: string }> {
  const r = (
    await q.query<{ payload: Payload; org_name: string; coach_id: string; made_org: string | null }>(
      "select payload, org_name, coach_id, made_org from pending_signups where id = $1 for update",
      [id],
    )
  ).rows[0];
  if (!r) return { error: "Its new team's details are gone." };
  await q.query("select pg_advisory_xact_lock(hashtext('org-names'))");
  if (await orgNameTaken(q, r.org_name)) return { error: `There's already an organization named ${r.org_name}.` };
  await q.query("savepoint make");
  try {
    const m = await makeAll(q, r.payload, r.coach_id, now);
    await q.query("update pending_signups set made_org = $2, made_at = $3 where id = $1", [id, m.slug, now]);
    return { slug: m.slug, teams: m.made };
  } catch (e) {
    await q.query("rollback to savepoint make");
    if (e instanceof Stop) return { error: e.message };
    throw e;
  }
}

// The person registering's login: a new one with their PIN and verified email, or the one there with this email now verified.
async function headCoach(q: PoolClient, cell: string, p: Payload, email: string, now: Date): Promise<string | null> {
  if (p.existing) {
    const r = await q.query<{ coach_id: string }>(
      "update users set email = $2, verified_email = $2, updated_at = $3 where cell = $1 and active returning coach_id",
      [cell, email, now],
    );
    return r.rows[0]?.coach_id ?? null;
  }
  const coachId = coachIdFromCell(cell);
  const r = await q.query(
    `insert into users (coach_id, first_name, last_name, active, pin_hash, cell, email, verified_email, created_at, updated_at)
     values ($1, $2, $3, true, $4, $5, $6, $6, $7, $7) on conflict do nothing`,
    [coachId, p.first, p.last, p.pinHash, cell, email, now],
  );
  return r.rowCount ? coachId : null;
}

// A team's other staff (Assistant Coach, Manager, Team Parent), for its card on the Teams page (never public).
export async function teamStaff(q: Pick<Queryable, "query">, teamIds: string[]) {
  const r = await q.query<{ teamId: string; role: StaffRole; first: string; last: string; cell: string; email: string | null }>(
    `select team_id::text as "teamId", case when role = 'AsstCoach2' then 'AsstCoach' else role end as role, first_name as first, last_name as last, cell, email from scenic_team_staff
      where team_id = any($1::bigint[]) order by array_position(array['AsstCoach', 'AsstCoach2', 'Manager', 'TeamParent'], role)`,
    [teamIds],
  );
  const out: Record<string, typeof r.rows> = {};
  for (const s of r.rows) (out[s.teamId] ??= []).push(s);
  return out;
}

// A returning coach (after their PIN) picks what they came to do instead of a new team: register their CourtSolo team
// (its Register tab), add teams to their organization (its Teams tab), or switch their CourtSolo account to CourtOrg
// (with the organization's name) and bring the team along. The PIN is checked again; then they're logged in.
export type GoTarget =
  | { to: "register"; slug: string }
  | { to: "org"; slug: string }
  | { to: "switch"; slug: string; name: string; short: string }
  | { to: "event"; slug: string; program: string; team: string }; // One team: one of their teams, for this event

export async function teamSignupGo(
  deps: Deps,
  cellInput: unknown,
  pin: unknown,
  target: GoTarget,
): Promise<TeamStep | { step: "loggedIn"; token: string; expiresAt: Date; slug: string; next: string }> {
  const cell = typeof cellInput === "string" ? normalizeCell(cellInput) : null;
  if (!cell) return err("Enter your 10-digit cell number.");
  const t = target as Partial<GoTarget>;
  const s = await withTx(deps.pool, async (q) => {
    await lockCell(q, cell);
    const user = (await q.query<CoachRow>("select * from users where cell = $1", [cell])).rows[0];
    if (!user?.active) return err("That login isn't active.");
    const bad = await checkPin(deps, q, user, pin);
    if (bad) return bad as TeamStep;
    if (t.to === "event") {
      // A team of an organization where they run the teams, not yet in this event.
      const mine = typeof t.program === "string" ? await myTeamsFor({ pool: q as never }, user.coach_id, t.program) : [];
      if (!mine.some((x) => x.org === t.slug && x.id === t.team && x.canRegister)) return err("Pick one of your teams.");
      return startSession(deps, q, user.coach_id);
    }
    const acc = await myAccounts(q, user.coach_id, easternDate(deps.now()));
    const ok = t.to === "org" ? acc.orgs.some((o) => o.slug === t.slug) : acc.solo.some((a) => a.slug === t.slug);
    if (!ok || typeof t.slug !== "string") return err("Pick one of your accounts.");
    return startSession(deps, q, user.coach_id);
  });
  if (s.step !== "loggedIn") return s as TeamStep;
  let slug = t.slug as string;
  if (t.to === "switch") {
    const viewer = await getSessionUser(deps, s.token);
    if (!viewer) return err("Couldn't log in.");
    const r = await switchSoloToOrg(deps, viewer, slug, { name: t.name, short: t.short });
    if (!r.ok) return err(r.message);
    slug = r.slug;
  }
  const next =
    t.to === "event"
      ? `/register-team/scenic-city?program=${encodeURIComponent(t.program as string)}&team=${encodeURIComponent(t.team as string)}`
      : t.to === "register"
        ? `/org/${slug}?open=register#teams`
        : `/org/${slug}?open=teams#teams`;
  return { step: "loggedIn", token: s.token, expiresAt: s.expiresAt, slug, next };
}
