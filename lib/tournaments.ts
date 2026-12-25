import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { isOrgStaff } from "./org-admin";
import type { OrgSlug } from "./orgs";
import type { Queryable } from "./sql";
import { GRADES, LEVELS, creditsOf, type Level, type Tournament, type TournamentInput } from "./tournament-rules";

export * from "./tournament-rules";

// CourtCredit, step 1 (Earl, Dec 25, 2026; 294_court_credit_tournaments.sql): each organization's list of tournaments its
// teams can pick for their Spring schedule. Its staff (Owners, Admins, Directors) add, change, approve and remove them; its
// coaches suggest one, which waits for staff to approve (the coach can take back their own while it waits). Credits are the
// entry fee ÷ 100. A tournament's grades are set for Boys and Girls separately.
// Who can play (step 2 uses it): a National team plays National, Regional and Local events; Regional plays Regional and
// Local; Local plays Local; and the event must have the team's gender at the team's grade.

type Deps = { pool: Pool; now: () => Date };
type Viewer = Pick<SessionUser, "coachId" | "firstName" | "lastName" | "actingBy">;
export type Result = { ok: true; id?: string; status?: "approved" | "pending" } | { ok: false; message: string; similar?: string };

// "manage" (the organization's staff), "suggest" (its coaches) or null.
export async function tournamentRole(q: Pick<Queryable, "query">, viewer: Pick<SessionUser, "coachId">, org: OrgSlug): Promise<"manage" | "suggest" | null> {
  if (await isOrgStaff(q, viewer.coachId, org)) return "manage";
  const r = await q.query(
    `select 1 where exists (select 1 from org_roles where coach_id = $1 and org = $2 and role = 'Coach')
        or exists (select 1 from org_team_coaches c join org_teams t on t.id = c.team_id where c.coach_id = $1 and t.org = $2 and t.archived_at is null)
        or ($2 = 'thunder' and exists (select 1 from team_staff s where s.coach_id = $1 and s.role in ('HeadCoach', 'AsstCoach')))`,
    [viewer.coachId, org],
  );
  return r.rowCount ? "suggest" : null;
}

// The list, by date: staff see every one; coaches see the approved ones and their own waiting suggestions.
export async function listTournaments(q: Pick<Queryable, "query">, viewer: Pick<SessionUser, "coachId">, org: OrgSlug): Promise<Tournament[]> {
  const role = await tournamentRole(q, viewer, org);
  if (!role) return [];
  const r = await q.query<{
    id: string;
    name: string;
    starts_on: string;
    ends_on: string;
    location: string;
    level: Level;
    boys_grades: string[];
    girls_grades: string[];
    fee_cents: number;
    link: string | null;
    status: "approved" | "pending";
    added_by: string;
    added_by_id: string;
    added_at: Date;
    approved_by: string | null;
  }>(
    `select id::text, name, to_char(starts_on, 'YYYY-MM-DD') as starts_on, to_char(ends_on, 'YYYY-MM-DD') as ends_on, location, level,
            boys_grades, girls_grades, fee_cents, link, status, added_by, added_by_id, added_at, approved_by
       from tournaments
      where org = $1 and (status = 'approved' or $3 or added_by_id = $2)
      order by starts_on, ends_on, lower(name), id`,
    [org, viewer.coachId, role === "manage"],
  );
  const order = (g: string[]) => [...g].sort((a, b) => GRADES.indexOf(a as never) - GRADES.indexOf(b as never));
  return r.rows.map((x) => ({
    id: x.id,
    name: x.name,
    startsOn: x.starts_on,
    endsOn: x.ends_on,
    location: x.location,
    level: x.level,
    boysGrades: order(x.boys_grades),
    girlsGrades: order(x.girls_grades),
    feeCents: x.fee_cents,
    credits: creditsOf(x.fee_cents),
    link: x.link,
    status: x.status,
    addedBy: x.added_by,
    mine: x.added_by_id === viewer.coachId,
    addedAt: x.added_at.toISOString(),
    approvedBy: x.approved_by,
  }));
}

const text = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max + 1) : "";
const isoDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) ? v : null);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const gradesOf = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((g): g is string => typeof g === "string" && (GRADES as readonly string[]).includes(g)))] : null);
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

type Clean = { name: string; startsOn: string; endsOn: string; location: string; level: Level; boys: string[]; girls: string[]; feeCents: number; link: string | null };

function clean(input: TournamentInput): Clean | { message: string } {
  const name = text(input.name, 120);
  if (name.length < 2 || name.length > 120) return { message: "Enter the tournament's name." };
  if (/^[=+\-@]/.test(name)) return { message: "The name can't start with = + - or @." };
  const startsOn = isoDay(input.startsOn);
  if (!startsOn) return { message: "Pick the start date." };
  const endsOn = input.endsOn === undefined || input.endsOn === "" || input.endsOn === null ? addDays(startsOn, 2) : isoDay(input.endsOn);
  if (!endsOn) return { message: "Pick the end date, or leave it blank for 2 days after the start." };
  if (endsOn < startsOn) return { message: "The end date can't be before the start." };
  if (endsOn > addDays(startsOn, 14)) return { message: "A tournament can last at most 2 weeks." };
  const location = text(input.location, 120);
  if (location.length < 2 || location.length > 120) return { message: "Enter where it is (for example Atlanta, GA)." };
  if (/^[=+\-@]/.test(location)) return { message: "The location can't start with = + - or @." };
  if (!LEVELS.includes(input.level as Level)) return { message: "Pick the level: Local, Regional or National." };
  const boys = gradesOf(input.boysGrades);
  const girls = gradesOf(input.girlsGrades);
  if (!boys || !girls) return { message: "Pick the grades." };
  if (!boys.length && !girls.length) return { message: "Pick at least one Boys or Girls grade." };
  const feeText = typeof input.fee === "number" ? String(input.fee) : typeof input.fee === "string" ? input.fee.replace(/[$,\s]/g, "") : "";
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(feeText)) return { message: "Enter the entry fee in dollars (for example 300)." };
  const feeCents = Math.round(Number(feeText) * 100);
  let link: string | null = text(input.link, 300) || null;
  if (link && !/^https?:\/\//i.test(link)) link = `https://${link}`;
  if (link && (link.length > 300 || !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(link))) return { message: "That website link doesn't look right." };
  return { name, startsOn, endsOn, location, level: input.level as Level, boys, girls, feeCents, link };
}

// Another tournament that weekend (starting within 4 days) with a name like this one, unless it's this one.
async function similarTo(q: Pick<Queryable, "query">, org: string, c: Clean, except: string | null) {
  const typed = squash(c.name);
  if (typed.length < 3) return null;
  const r = await q.query<{ name: string }>(
    "select name from tournaments where org = $1 and abs(starts_on - $2::date) <= 4 and ($3::bigint is null or id <> $3::bigint) order by starts_on, id",
    [org, c.startsOn, except],
  );
  return r.rows.find((x) => {
    const other = squash(x.name);
    return other.length >= 3 && (other.includes(typed) || typed.includes(other));
  })?.name ?? null;
}

const who = (v: Viewer) => `${v.firstName} ${v.lastName}`.trim();

// Add one: approved right away from staff, waiting for approval from a coach.
export async function addTournament(deps: Deps, viewer: Viewer, org: OrgSlug, input: TournamentInput): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "You're viewing as someone else." };
  const role = await tournamentRole(deps.pool, viewer, org);
  if (!role) return { ok: false, message: "Only the organization's staff and coaches can add tournaments." };
  const c = clean(input);
  if ("message" in c) return { ok: false, message: c.message };
  const similar = await similarTo(deps.pool, org, c, null);
  if (similar && input.confirmDifferent !== true) return { ok: false, similar, message: `${similar} is that weekend too. Is this a different event?` };
  const status = role === "manage" ? "approved" : "pending";
  const now = deps.now();
  const r = await deps.pool.query<{ id: string }>(
    `insert into tournaments (org, name, starts_on, ends_on, location, level, boys_grades, girls_grades, fee_cents, link, status,
                              added_by, added_by_id, added_at, approved_by, approved_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning id::text`,
    [org, c.name, c.startsOn, c.endsOn, c.location, c.level, c.boys, c.girls, c.feeCents, c.link, status, who(viewer), viewer.coachId, now,
      status === "approved" ? who(viewer) : null, status === "approved" ? now : null],
  );
  return { ok: true, id: r.rows[0].id, status };
}

// Change one (staff).
export async function updateTournament(deps: Deps, viewer: Viewer, org: OrgSlug, id: unknown, input: TournamentInput): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "You're viewing as someone else." };
  if ((await tournamentRole(deps.pool, viewer, org)) !== "manage") return { ok: false, message: "Only the organization's staff can change tournaments." };
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) return { ok: false, message: "That tournament isn't there anymore." };
  const c = clean(input);
  if ("message" in c) return { ok: false, message: c.message };
  const similar = await similarTo(deps.pool, org, c, id);
  if (similar && input.confirmDifferent !== true) return { ok: false, similar, message: `${similar} is that weekend too. Is this a different event?` };
  const r = await deps.pool.query(
    `update tournaments set name = $3, starts_on = $4, ends_on = $5, location = $6, level = $7, boys_grades = $8, girls_grades = $9,
            fee_cents = $10, link = $11
      where id = $1 and org = $2`,
    [id, org, c.name, c.startsOn, c.endsOn, c.location, c.level, c.boys, c.girls, c.feeCents, c.link],
  );
  return r.rowCount ? { ok: true, id } : { ok: false, message: "That tournament isn't there anymore." };
}

// Approve a coach's suggestion (staff).
export async function approveTournament(deps: Deps, viewer: Viewer, org: OrgSlug, id: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "You're viewing as someone else." };
  if ((await tournamentRole(deps.pool, viewer, org)) !== "manage") return { ok: false, message: "Only the organization's staff can approve tournaments." };
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) return { ok: false, message: "That tournament isn't there anymore." };
  const r = await deps.pool.query(
    "update tournaments set status = 'approved', approved_by = $3, approved_at = $4 where id = $1 and org = $2 and status = 'pending'",
    [id, org, who(viewer), deps.now()],
  );
  return r.rowCount ? { ok: true, id } : { ok: false, message: "It's already approved, or no longer there." };
}

// Remove one: staff any; a coach only their own suggestion while it waits.
export async function removeTournament(deps: Deps, viewer: Viewer, org: OrgSlug, id: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "You're viewing as someone else." };
  const role = await tournamentRole(deps.pool, viewer, org);
  if (!role) return { ok: false, message: "Only the organization's staff can remove tournaments." };
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) return { ok: false, message: "That tournament isn't there anymore." };
  const r = await deps.pool.query(
    "delete from tournaments where id = $1 and org = $2 and ($3 or (added_by_id = $4 and status = 'pending'))",
    [id, org, role === "manage", viewer.coachId],
  );
  return r.rowCount ? { ok: true, id } : { ok: false, message: role === "manage" ? "That tournament isn't there anymore." : "You can only take back your own suggestion while it waits." };
}

// Waiting suggestions (the card's red count for staff).
export async function pendingTournaments(q: Pick<Queryable, "query">, org: OrgSlug): Promise<number> {
  return (await q.query<{ n: number }>("select count(*)::int as n from tournaments where org = $1 and status = 'pending'", [org])).rows[0].n;
}
