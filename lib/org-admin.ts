// Organization Owners, Admins and Director areas (SPEC.md section 14).
// An Owner (set on the CourtCaptain page) chooses the organization's Admins. An Admin runs the organization: every area,
// and they choose its Directors and each Director's areas. Owners are also Admins; Admins are also Directors.
// A Director has one or more areas; each area covers some features. Admins also hold the Director role.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { FEATURES, GIVES, REQUIRES, orgFeatureKeys, orgFeatures, syncPart, type Feature } from "./features";
import { isOrgSlug, type OrgSlug } from "./orgs";
import { orgShort } from "./org-registry";
import { withTx, type Queryable } from "./sql";
import { memo } from "./request-memo";
import { cleanName } from "./auth/validate";
import { normalizeCell } from "./phone";
import { matchOrCreateUser } from "./user-match";

type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

// The areas a person can hold, each brought by features (none: every organization has it). How they're named and grouped
// under the four Directors (Support, Programs, Officials, Events) is in lib/staff-roles.ts.
export const AREAS = [
  { key: "teams", name: "Rosters", covers: "Teams, coaches & rosters", features: ["team-building", "team-registration"] },
  { key: "players", name: "Registration", covers: "Player registrations & families", features: ["player-registration"] },
  { key: "uniforms", name: "Uniforms", covers: "Uniform numbers, sizes & orders", features: ["uniforms"] },
  {
    key: "facilities",
    name: "Facilities",
    covers: "Gyms, courts & hosting sites",
    features: ["practice", "hosting-available", "hosting-partners"],
  },
  // Development: practices, and the open gyms, tryouts & trainings (the old Events area, Dec 1).
  { key: "practices", name: "Development", covers: "Practices, open gyms, tryouts & trainings", features: ["practice", "events"] },
  { key: "programs", name: "Registration", covers: "Leagues, circuits & tournaments", features: ["programs"] },
  { key: "scheduling", name: "Scheduler", covers: "Game days: who plays when", features: ["programs"] },
  // Director of Officials: the officials list (levels, badges, availability) and assigning; Scheduler: assigning only.
  { key: "officials", name: "Director of Officials", covers: "Officials, their levels & availability; assigns games", features: ["officials"] },
  { key: "assign", name: "Scheduler", covers: "Assigns officials to games", features: ["officials"] },
  { key: "support", name: "Director of Support", covers: "Answer Support chats", features: [] },
  // Director of Centers (CourtCenters): the organization's Centers and which teams are in each.
  { key: "centers", name: "Director of Centers", covers: "Centers and which teams are in each", features: ["centers"] },
  // Scores: the League games played at the organization's gyms (a host), or every game of its Leagues (the League).
  { key: "scores", name: "Scorer", covers: "Enter scores for games at your gyms", features: ["programs", "hosting-available", "practice"] },
  // Gate Staff: checks coaches in at the organization's gyms on Game Days (the 4-digit code on each coach's phone).
  { key: "gate", name: "Gate Staff", covers: "Check coaches in at your gyms on Game Days", features: ["programs", "hosting-available", "practice"] },
] as const satisfies readonly { key: string; name: string; covers: string; features: readonly Feature[] }[];

export type Area = (typeof AREAS)[number]["key"];
const isArea = (v: unknown): v is Area => AREAS.some((a) => a.key === v);
const isCoachId = (v: unknown): v is string => typeof v === "string" && /^\d{7}$/.test(v);
const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;

// Can this person manage any of these Thunder areas? A Director with one of them, or an Admin (who has them all).
// A session built outside login (tests) without areas counts as having every area.
export function hasArea(viewer: Pick<SessionUser, "isDirector" | "thunderAreas">, ...areas: Area[]): boolean {
  const mine = viewer.thunderAreas ?? AREAS.map((a) => a.key);
  return viewer.isDirector && areas.some((a) => mine.includes(a));
}

// Thunder Admin (Users, view as someone). A session built outside login (tests) without areas counts as an Admin.
export function isThunderAdmin(viewer: Pick<SessionUser, "isDirector" | "isAdmin" | "thunderAreas">): boolean {
  return viewer.isDirector && (viewer.isAdmin ?? viewer.thunderAreas === undefined);
}

export async function isOrgOwner(pool: Pick<Queryable, "query">, coachId: string, org: OrgSlug): Promise<boolean> {
  // CourtCaptain staff pass too (Owner-level access to every organization, in the background).
  return memo(pool, `owner:${coachId}:${org}`, async () => {
    const r = await pool.query<{ ok: boolean }>("select acts_as($1, $2, 'Owner') as ok", [coachId, org]);
    return r.rows[0].ok;
  });
}

export async function isOrgAdmin(pool: Pick<Queryable, "query">, coachId: string, org: OrgSlug): Promise<boolean> {
  return memo(pool, `admin:${coachId}:${org}`, async () => {
    const r = await pool.query<{ ok: boolean }>("select acts_as($1, $2, 'Admin') as ok", [coachId, org]);
    return r.rows[0].ok;
  });
}

// Anyone on the organization's staff: its Owners, Admins and Directors (whatever their staff roles: Scorer, Gate Staff…);
// CourtCaptain staff pass too. Coaches, parents and officials aren't.
export async function isOrgStaff(pool: Pick<Queryable, "query">, coachId: string, org: OrgSlug): Promise<boolean> {
  return memo(pool, `staff:${coachId}:${org}`, async () => {
    const r = await pool.query<{ ok: boolean }>("select acts_as($1, $2, 'Owner') or acts_as($1, $2, 'Admin') or acts_as($1, $2, 'Director') as ok", [coachId, org]);
    return r.rows[0].ok;
  });
}

// Who did it (Added by, Rostered by, Set by, Booked by, changed by…) shows only to the organization's Owners and Admins
// (Owners also hold Admin; CourtCaptain staff pass too). It's still recorded for everyone.
export async function seesWho(
  pool: Pick<Queryable, "query">,
  viewer: Pick<SessionUser, "coachId">,
  org: OrgSlug,
): Promise<boolean> {
  return isOrgAdmin(pool, viewer.coachId, org);
}

// The areas this organization offers: those whose features it has, and that it hasn't switched off.
export async function orgAreas(pool: Pick<Queryable, "query">, org: OrgSlug) {
  const [all, off] = await Promise.all([featureAreas(pool, org), offAreas(pool, org)]);
  return all.filter((a) => !off.has(a.key));
}

// Every area its features bring, switched off or not (Admins always cover them all).
async function featureAreas(pool: Pick<Queryable, "query">, org: OrgSlug) {
  const has = await orgFeatures(pool, org);
  return AREAS.filter((a) => !a.features.length || a.features.some((f) => has.has(f)));
}

// The Director roles an organization has switched off (its gear).
async function offAreas(q: Pick<Queryable, "query">, org: OrgSlug): Promise<Set<string>> {
  const r = await q.query<{ area: string }>("select area from org_area_settings where org = $1 and not active", [org]);
  return new Set(r.rows.map((x) => x.area));
}

// Director roles, built into features: each feature the organization has, with the Director roles it brings (a role
// that more than one feature brings is listed under the first), then the roles every organization has. Each with
// whether it's Active, who switched it, and how many Directors hold it. For its Admins (the gear).
export type DirectorRole = { key: Area; name: string; covers: string; active: boolean; setBy: string | null; holders: number };
export async function directorRoles(
  pool: Pick<Queryable, "query">,
  viewer: SessionUser,
  org: OrgSlug,
): Promise<{ feature: string; roles: DirectorRole[] }[] | null> {
  if (!(await isOrgAdmin(pool, viewer.coachId, org))) return null;
  const [keys, settings, holders] = await Promise.all([
    orgFeatureKeys(pool, org),
    pool.query<{ area: string; active: boolean; set_by: string }>("select area, active, set_by from org_area_settings where org = $1", [org]),
    pool.query<{ area: string; n: number }>(
      `select a.area, count(*)::int as n from director_areas a join users u on u.coach_id = a.coach_id and u.active
        where a.org = $1 and has_role(a.coach_id, a.org, 'Director') group by a.area`,
      [org],
    ),
  ]);
  const set = new Map(settings.rows.map((r) => [r.area, r]));
  const held = new Map(holders.rows.map((r) => [r.area, r.n]));
  const role = (a: (typeof AREAS)[number]): DirectorRole => ({
    key: a.key,
    name: a.name,
    covers: a.covers,
    active: set.get(a.key)?.active ?? true,
    setBy: set.get(a.key)?.set_by ?? null,
    holders: held.get(a.key) ?? 0,
  });
  const listed = new Set<string>();
  const out: { feature: string; roles: DirectorRole[] }[] = [];
  for (const f of FEATURES) {
    if (!keys.has(f.key)) continue;
    // What this feature brings (a feature that needs another, like CourtUniforms with CourtPlayers, only with that one on).
    const need = REQUIRES[f.key];
    const gives = new Set<string>(need && !keys.has(need) ? [] : GIVES[f.key]);
    // CourtSync's part decides what it brings: hosting (Host) or a League's hosting organizations (Schedule).
    if (f.key === "court-sync") {
      const part = syncPart(keys);
      if (part === "Host") gives.add("hosting-available");
      if (part === "Schedule") gives.add("hosting-partners");
    }
    const roles = AREAS.filter((a) => !listed.has(a.key) && a.features.some((x) => gives.has(x)));
    roles.forEach((a) => listed.add(a.key));
    if (roles.length) out.push({ feature: f.name, roles: roles.map(role) });
  }
  const everyone = AREAS.filter((a) => !a.features.length);
  if (everyone.length) out.push({ feature: "Every organization", roles: everyone.map(role) });
  return out;
}

// Switch one of the organization's Director roles Active or off (its Admins). Off: not offered for new Directors and
// no access for the Directors who hold it (kept on record for when it's back on).
export async function setDirectorRoleActive(deps: Deps, viewer: SessionUser, org: unknown, area: unknown, active: unknown): Promise<Result> {
  if (!isOrgSlug(org) || !isArea(area) || typeof active !== "boolean") return { ok: false, message: "Pick a Director role." };
  if (!(await isOrgAdmin(deps.pool, viewer.coachId, org))) return { ok: false, message: "Only an Admin can change the organization's Director roles." };
  const roles = await directorRoles(deps.pool, viewer, org);
  if (!roles?.some((g) => g.roles.some((r) => r.key === area))) return { ok: false, message: "Your organization's features don't include that role." };
  await withTx(deps.pool, async (q) => {
    await q.query(
      `insert into org_area_settings (org, area, active, set_by, set_at) values ($1, $2, $3, $4, $5)
       on conflict (org, area) do update set active = excluded.active, set_by = excluded.set_by, set_at = excluded.set_at`,
      [org, area, active, by(viewer), deps.now()],
    );
  });
  return { ok: true };
}

// Every organization whose features bring any staff role (Teams, Support; a hosting site's Facilities, Scorer and Gate
// Staff…) has Directors and staff roles (Dec 3; before, only CourtPlayers, CourtEvents and CourtOfficials did). Every
// organization has Owners and Admins.
export async function hasDirectors(pool: Pick<Queryable, "query">, org: OrgSlug): Promise<boolean> {
  return (await orgAreas(pool, org)).length > 0;
}

// CourtOfficials needs at least one Assigner (the officials area, given to a Director or an Admin by name). How many the
// organization has; null when it doesn't have CourtOfficials. No Assigner: Members and Staff warn.
export async function assignerCount(q: Pick<Queryable, "query">, org: OrgSlug): Promise<number | null> {
  if (!(await orgFeatureKeys(q, org)).has("court-officials") || (await offAreas(q, org)).has("officials")) return null;
  const r = await q.query<{ n: number }>(
    `select count(*)::int as n from active_director_areas a join users u on u.coach_id = a.coach_id and u.active
      where a.org = $1 and a.area = 'officials'
        and (has_role(a.coach_id, a.org, 'Director') or has_role(a.coach_id, a.org, 'Admin'))`,
    [org],
  );
  return r.rows[0].n;
}

// An organization that can host games (CourtSync Host) with gyms of its own needs at least one Scorer, named (a
// Director, or an Owner or Admin given it by name). How many it has; null when it doesn't host or has no gyms. Switched off
// (its gear) counts as none. None: Home's To Do warns its Owners and Admins.
export async function scorerCount(q: Pick<Queryable, "query">, org: OrgSlug): Promise<number | null> {
  if (!(await orgFeatures(q, org)).has("hosting-available")) return null;
  // Only when League games (scheduled in CourtCaptain) are placed at its gyms, recently or coming (Earl, Dec 31: a host with
  // only other leagues' games, like Chickamauga Recreation's, enters no scores).
  const games = await q.query(
    `select 1 from scenic_matchups m join gyms g on m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)
      where g.org = $1 and g.active and m.day >= current_date - 14 limit 1`,
    [org],
  );
  return games.rowCount ? namedCount(q, org, "scores") : null;
}

// CourtEvents needs at least one Scheduler, named the same way. Null without CourtEvents.
export async function schedulerCount(q: Pick<Queryable, "query">, org: OrgSlug): Promise<number | null> {
  return (await orgFeatures(q, org)).has("programs") ? namedCount(q, org, "scheduling") : null;
}

async function namedCount(q: Pick<Queryable, "query">, org: OrgSlug, area: "scores" | "scheduling"): Promise<number> {
  const r = await q.query<{ n: number }>(
    `select count(*)::int as n from active_director_areas a join users u on u.coach_id = a.coach_id and u.active
      where a.org = $1 and a.area = $2 and (has_role(a.coach_id, a.org, 'Director') or has_role(a.coach_id, a.org, 'Admin'))`,
    [org, area],
  );
  return r.rows[0].n;
}

// The roles given by name to anyone on staff, Owners and Admins too: the Director of Officials (CourtOfficials), the Director of
// Scores (an organization that hosts games or runs Leagues) and the Scheduler (CourtEvents).
const NAMED = {
  officials: { offered: async (q: Pick<Queryable, "query">, org: OrgSlug) => (await orgFeatureKeys(q, org)).has("court-officials"), no: "Assigners come with CourtOfficials." },
  scores: { offered: async (q: Pick<Queryable, "query">, org: OrgSlug) => (await orgAreas(q, org)).some((a) => a.key === "scores"), no: "Your organization doesn't have a Scorer (or it's switched off in Feature Settings)." },
  scheduling: { offered: async (q: Pick<Queryable, "query">, org: OrgSlug) => (await orgAreas(q, org)).some((a) => a.key === "scheduling"), no: "Your organization doesn't have a Scheduler (or it's switched off in Feature Settings)." },
} as const;
export type NamedArea = keyof typeof NAMED;

// Admins: make someone (a Director, or an Admin or Owner too) an Assigner, Scorer or Scheduler, or not. A Director left with no areas stops
// being a Director; an Admin keeps every area either way.
export async function setAssigner(deps: Deps, viewer: SessionUser, org: unknown, coachId: unknown, on: boolean, area: unknown = "officials"): Promise<Result> {
  if (!isOrgSlug(org) || !isCoachId(coachId) || (area !== "officials" && area !== "scores" && area !== "scheduling")) return { ok: false, message: "Pick a person." };
  return withTx(deps.pool, async (q) => {
    if (!(await isOrgAdmin(q, viewer.coachId, org)))
      return { ok: false as const, message: `Only a ${await orgShort(q, org)} Admin can do that.` };
    if (!(await NAMED[area].offered(q, org))) return { ok: false as const, message: NAMED[area].no };
    const u = await q.query("select 1 from users where coach_id = $1 and active for update", [coachId]);
    if (!u.rowCount) return { ok: false as const, message: "That person isn't an active user." };
    const admin = await isOrgAdmin(q, coachId, org);
    if (on) {
      await q.query(
        `insert into director_areas (coach_id, org, area, granted_by, granted_at) values ($1, $2, $5, $3, $4)
         on conflict do nothing`,
        [coachId, org, by(viewer), deps.now(), area],
      );
      if (!admin)
        await q.query("select set_role($1, $2, 'Director', true, $3), set_role($1, $2, 'Request', false, $3)", [coachId, org, by(viewer)]);
      return { ok: true as const };
    }
    await q.query("delete from director_areas where coach_id = $1 and org = $2 and area = $3", [coachId, org, area]);
    if (!admin) {
      const left = await q.query("select 1 from director_areas where coach_id = $1 and org = $2", [coachId, org]);
      if (!left.rowCount) await q.query("select set_role($1, $2, 'Director', false, $3)", [coachId, org, by(viewer)]);
    }
    return { ok: true as const };
  });
}

// Does this person manage any of these areas in an organization (read from the database; used for Scenic City)?
// Admins have every area; a Director needs one of them.
export async function orgHasArea(q: Pick<Queryable, "query">, coachId: string, org: OrgSlug, ...areas: Area[]): Promise<boolean> {
  const mine = await areasIn(q, coachId, org);
  return mine.admin || (mine.director && areas.some((a) => mine.areas.includes(a)));
}

// A Director of that area themselves (an Admin or Owner only when also a Director with it): who may change, not just see.
export async function orgHasOwnArea(q: Pick<Queryable, "query">, coachId: string, org: OrgSlug, area: Area): Promise<boolean> {
  const mine = await areasIn(q, coachId, org);
  return mine.director && mine.areas.includes(area);
}

// Whether a person is an Admin there (CourtCaptain staff too), a Director, and their active areas: one question,
// read once per page however many areas the page asks about (lib/request-memo.ts).
function areasIn(q: Pick<Queryable, "query">, coachId: string, org: OrgSlug) {
  return memo(q, `areas:${coachId}:${org}`, async () => {
    const r = await q.query<{ admin: boolean; director: boolean; areas: string[] }>(
      `select acts_as($1, $2, 'Admin') as admin, has_role($1, $2, 'Director') as director,
              array(select area from active_director_areas where coach_id = $1 and org = $2) as areas`,
      [coachId, org],
    );
    return r.rows[0];
  });
}

// A person's areas in an organization. Admins have every area the organization offers.
export async function directorAreas(pool: Pick<Queryable, "query">, coachId: string, org: OrgSlug): Promise<Area[]> {
  if (await isOrgAdmin(pool, coachId, org)) return (await featureAreas(pool, org)).map((a) => a.key);
  const r = await pool.query<{ area: Area }>(
    `select a.area from active_director_areas a where a.coach_id = $1 and a.org = $2 and has_role(a.coach_id, a.org, 'Director')`,
    [coachId, org],
  );
  return AREAS.map((a) => a.key).filter((k) => r.rows.some((x) => x.area === k));
}

export type DirectorRow = { id: string; name: string; cell: string; owner: boolean; admin: boolean; areas: Area[] };

// An organization's Admins and Directors (by last name) with their areas.
// `me` (CourtCaptain staff who hold a role here themselves) sees their own row; nobody else does.
export async function listDirectors(pool: Pick<Queryable, "query">, org: OrgSlug, me: string | null = null): Promise<DirectorRow[]> {
  const r = await pool.query<DirectorRow>(
    `select u.coach_id as id, u.first_name || ' ' || u.last_name as name, u.cell,
            has_role(u.coach_id, $1, 'Owner') as owner, has_role(u.coach_id, $1, 'Admin') as admin,
            array(select area from director_areas a where a.coach_id = u.coach_id and a.org = $1) as areas
     from users u
     -- From the organization's roles, not every user (Dec 10: it read every login, ~45 ms each time).
     where u.coach_id in (select x.coach_id from org_roles x where x.org = $1 and x.role in ('Director', 'Admin'))
       and (u.coach_id = $2 or not exists (select 1 from platform_admins p where p.coach_id = u.coach_id)) -- CourtCaptain staff stay in the background
     order by lower(u.last_name), lower(u.first_name)`,
    [org, me],
  );
  return r.rows;
}

// What an organization's Users page shows to its Admins: Directors, the areas on offer, and who can be added.
export async function directorsPanel(deps: { pool: Pick<Queryable, "query">; now?: () => Date }, viewer: SessionUser, org: OrgSlug) {
  if (!(await isOrgAdmin(deps.pool, viewer.coachId, org))) return null;
  const [directors, areas, people, owner, directorsOn, removals] = await Promise.all([
    listDirectors(deps.pool, org, viewer.coachId),
    orgAreas(deps.pool, org),
    deps.pool.query<{ id: string; name: string }>(
      `select coach_id as id, first_name || ' ' || last_name as name from users
       where active and not has_role(coach_id, $1, 'Director') and not has_role(coach_id, $1, 'Admin')
         and not exists (select 1 from platform_admins p where p.coach_id = users.coach_id)
         -- Only this organization's people: a role there (a request too), or a place on one of its teams.
         and (exists (select 1 from org_roles r where r.coach_id = users.coach_id and r.org = $1)
              or ($1 = 'thunder' and exists (select 1 from team_staff s where s.coach_id = users.coach_id))
              or exists (select 1 from org_team_coaches c join org_teams t on t.id = c.team_id
                         where c.coach_id = users.coach_id and t.org = $1))
       order by lower(last_name), lower(first_name)`,
      [org],
    ),
    isOrgOwner(deps.pool, viewer.coachId, org),
    hasDirectors(deps.pool, org),
    deps.pool.query<{ id: string; coach: string }>("select id::text, coach_id as coach from owner_removals where org = $1 and decision is null", [org]),
  ]);
  // Only areas this organization offers (an old area that moved to a new one isn't shown).
  const offered = new Set<string>(areas.map((a) => a.key));
  return {
    // removal: an Owner asked to step down, waiting for their approval (its request).
    directors: directors.map((d) => ({
      ...d,
      areas: d.areas.filter((a) => offered.has(a)),
      removal: removals.rows.find((x) => x.coach === d.id)?.id ?? null,
      me: d.id === viewer.coachId,
    })),
    areas: areas.map((a) => ({ key: a.key, name: a.name, covers: a.covers })),
    options: people.rows,
    directorsOn, // CourtPlayers or CourtEvents: Admins add Directors
    // Owners also choose Admins (anyone active who isn't one yet, Directors included) and other Owners (Admins too).
    canManageAdmins: owner,
    ownerOptions: owner
      ? [...people.rows, ...directors.filter((d) => !d.owner).map((d) => ({ id: d.id, name: d.name }))].sort((a, b) =>
          a.name.localeCompare(b.name),
        )
      : [],
    adminOptions: owner
      ? [...people.rows, ...directors.filter((d) => !d.admin).map((d) => ({ id: d.id, name: d.name }))].sort((a, b) =>
          a.name.localeCompare(b.name),
        )
      : [],
  };
}

// Owners: make someone another Owner (also Admin and Director, every area), or take Owner away (Admin with it: they keep
// only the Director and staff roles they hold).
// Every organization keeps at least one Owner.
export async function setOwner(deps: Deps, viewer: SessionUser, org: unknown, coachId: unknown, on: boolean): Promise<Result> {
  if (!isOrgSlug(org) || !isCoachId(coachId)) return { ok: false, message: "Pick a person." };
  return withTx(deps.pool, async (q) => {
    // One change per organization at a time, so two removals can't leave it with no Owner.
    if (!(await q.query("select 1 from organizations where slug = $1 for update", [org])).rowCount)
      return { ok: false as const, message: "That organization no longer exists." };
    if (!(await isOrgOwner(q, viewer.coachId, org)))
      return { ok: false as const, message: `Only a ${await orgShort(q, org)} Owner can do that.` };
    const u = await q.query("select 1 from users where coach_id = $1 and active", [coachId]);
    if (!u.rowCount) return { ok: false as const, message: "That person isn't an active user." };
    if (on) {
      await q.query(
        `select set_role($1, $2, 'Owner', true, $3), set_role($1, $2, 'Admin', true, $3), set_role($1, $2, 'Director', true, $3),
                set_role($1, $2, 'Request', false, $3)`,
        [coachId, org, by(viewer)],
      );
      return { ok: true as const };
    }
    // Removing an Owner (themselves or another) takes effect at once (Dec 3: no approval); any request waiting for their
    // approval (lib/owner-removal) is closed as approved.
    // Anyone who holds the Owner role counts, CourtCaptain staff too when they were made its Owner (their background
    // access to every organization isn't a role and doesn't count).
    const others = await q.query<{ n: number }>(
      "select count(*)::int as n from org_roles r where r.org = $1 and r.role = 'Owner' and r.coach_id <> $2",
      [org, coachId],
    );
    if (others.rows[0].n === 0) return { ok: false as const, message: `${await orgShort(q, org)} needs at least one Owner.` };
    await q.query("select set_role($1, $2, 'Owner', false, $3), set_role($1, $2, 'Admin', false, $3)", [coachId, org, by(viewer)]);
    await q.query(
      "update owner_removals set decision = 'approved', decided_by = $3, decided_at = $4 where org = $1 and coach_id = $2 and decision is null",
      [org, coachId, by(viewer), deps.now()],
    );
    return { ok: true as const };
  });
}

// Admins only: give a person the Director role with these areas, or (no areas) take the Director role away.
// An Admin's Director role and areas aren't changed here (Admins have every area; Owners manage Admins).
export async function setDirectorAreas(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  coachId: unknown,
  areas: unknown,
): Promise<Result> {
  if (!isOrgSlug(org) || !isCoachId(coachId)) return { ok: false, message: "Pick a person." };
  const want = Array.isArray(areas) ? [...new Set(areas)] : [];
  if (!want.every(isArea)) return { ok: false, message: "Pick areas from the list." };
  return withTx(deps.pool, async (q) => {
    if (!(await isOrgAdmin(q, viewer.coachId, org)))
      return { ok: false as const, message: `Only a ${await orgShort(q, org)} Admin can do that.` };
    const u = await q.query("select 1 from users where coach_id = $1 and active for update", [coachId]);
    if (!u.rowCount) return { ok: false as const, message: "That person isn't an active user." };
    if (await isOrgAdmin(q, coachId, org)) return { ok: false as const, message: "Owners have every role." };
    if (want.length && !(await hasDirectors(q, org)))
      return { ok: false as const, message: "Directors come with CourtPlayers, CourtEvents or CourtOfficials. Your Owners and Admins run everything." };
    const offered = new Set<string>((await orgAreas(q, org)).map((a) => a.key));
    if (!want.every((a) => offered.has(a)))
      return { ok: false as const, message: `${await orgShort(q, org)} doesn't have that area.` };
    // Only the roles on offer change; a switched-off role they hold stays on record for when it's back on.
    await q.query("delete from director_areas where coach_id = $1 and org = $2 and area = any($3::text[])", [coachId, org, [...offered]]);
    for (const area of want)
      await q.query("insert into director_areas (coach_id, org, area, granted_by, granted_at) values ($1, $2, $3, $4, $5)", [
        coachId,
        org,
        area,
        by(viewer),
        deps.now(),
      ]);
    await q.query("select set_role($1, $2, 'Director', $3, $4)", [coachId, org, want.length > 0, by(viewer)]);
    if (want.length) await q.query("select set_role($1, $2, 'Request', false, $3)", [coachId, org, by(viewer)]);
    return { ok: true as const };
  });
}

// Admins (Dec 3): everything an Owner does except adding or removing Owners and removing Admins. Owners and Admins make
// someone an Admin (they also get Director; their Request there is cleared); only Owners take Admin away (they stay a
// Director, with no areas until an Admin gives them some). An Owner is always an Admin.
export async function setAdmin(deps: Deps, viewer: SessionUser, org: unknown, coachId: unknown, on: boolean): Promise<Result> {
  if (!isOrgSlug(org) || !isCoachId(coachId)) return { ok: false, message: "Pick a person." };
  return withTx(deps.pool, async (q) => {
    // Owners and Admins make Admins; only Owners take Admin away (Dec 3).
    if (on ? !(await isOrgAdmin(q, viewer.coachId, org)) : !(await isOrgOwner(q, viewer.coachId, org)))
      return { ok: false as const, message: `Only a ${await orgShort(q, org)} ${on ? "Owner or Admin" : "Owner"} can do that.` };
    const u = await q.query("select 1 from users where coach_id = $1 and active for update", [coachId]);
    if (!u.rowCount) return { ok: false as const, message: "That person isn't an active user." };
    if (await isOrgOwner(q, coachId, org)) return { ok: false as const, message: "Owners are always Admins." };
    if (on) {
      await q.query("select set_role($1, $2, 'Admin', true, $3), set_role($1, $2, 'Director', true, $3), set_role($1, $2, 'Request', false, $3)", [
        coachId,
        org,
        by(viewer),
      ]);
      return { ok: true as const };
    }
    await q.query("select set_role($1, $2, 'Admin', false, $3)", [coachId, org, by(viewer)]);
    return { ok: true as const };
  });
}

// Admins: a new person to make an Owner, Admin or Director (first, last, cell): their login is found by cell or made
// (starter PIN 1234). The role itself is then given with setOwner, setAdmin or setDirectorAreas.
export async function addPersonFor(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  input: { first: unknown; last: unknown; cell: unknown },
): Promise<Result<{ coachId: string; name: string; newLogin: boolean }>> {
  if (!isOrgSlug(org) || !(await isOrgAdmin(deps.pool, viewer.coachId, org)))
    return { ok: false, message: "Only an Admin of this organization can add people." };
  const first = cleanName(input.first);
  const last = cleanName(input.last);
  const cell = typeof input.cell === "string" ? normalizeCell(input.cell) : null;
  if (!first || !last) return { ok: false, message: "Enter a first and last name (letters only)." };
  if (!cell) return { ok: false, message: "Enter a 10-digit cell number." };
  return withTx(deps.pool, async (q) => {
    const m = await matchOrCreateUser(q, { first, last, cell, email: null }, deps.now());
    if ("error" in m) return { ok: false as const, message: m.error };
    return { ok: true as const, coachId: m.coachId, name: m.who, newLogin: m.newLogin };
  });
}
