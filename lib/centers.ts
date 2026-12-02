// Centers (SPEC.md section 14, CourtCenters): an organization with several sites under it (City of Chattanooga's
// community centers). Each of its teams belongs to a Center; the City is the umbrella. A Director of Centers (area
// 'centers'; Owners have it too) adds, renames and removes Centers and puts teams in them. A team's Center is guessed
// from its name ("5B Ramsey CC Panthers" → Chris L. Ramsey Community Center) and can always be changed by hand.
import type { Pool, PoolClient } from "pg";
import type { SessionUser } from "./auth/service";
import { hasFeature } from "./features";
import { orgHasArea } from "./org-admin";
import { isOrgSlug, type OrgSlug } from "./orgs";
import { cleanName } from "./auth/validate";
import { normalizeCell } from "./phone";
import { memo } from "./request-memo";
import { matchOrCreateUser } from "./user-match";
import { cleanPlaceName } from "./scenic-partners";
import { withTx, type Queryable } from "./sql";

type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

export type CenterTeam = { id: string; name: string; gender: string; by: string | null };
export type CenterDirector = { id: string; name: string; cell: string; by: string };
export type CenterGym = { id: string; name: string };
import { CENTER_ROLES, type CenterRole } from "./center-names";
export { CENTER_ROLES, type CenterRole };
export type CenterStaff = { id: string; name: string; role: CenterRole; by: string };
// `people`: who to pick from for its Directors, Scorer and Gate Staff: those connected to it (its teams' staff, its
// Directors, Scorer and Gate Staff), active logins, by name. Anyone else: New person (matched by cell).
export type CenterView = {
  id: string;
  name: string;
  teams: CenterTeam[];
  directors: CenterDirector[];
  gyms: CenterGym[];
  staff: CenterStaff[];
  people: { id: string; name: string }[];
};
// `manage`: the Director of Centers (or an Owner) sees every Center and changes them; a Center Director sees only theirs,
// and adds its Scorer and Gate Staff. `gymChoices`: the organization's gyms (to link one to a Center).
// `staffing`: may add Scorer and Gate Staff (the Director of Centers, or a Center Director for theirs). Whoever runs all
// teams (Directors of Programs) sees every Center too, to read (its teams live there).
export type CentersView = { manage: boolean; staffing: boolean; centers: CenterView[]; unplaced: CenterTeam[]; gymChoices: CenterGym[] };

const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const NOT_ALLOWED = "Only the Director of Centers can change Centers.";
const NOT_STAFFER = "Only this Center's Director or the Director of Centers can change its Game Day staff.";
const isRole = (v: unknown): v is CenterRole => v === "scores" || v === "gate";

// The words that name a Center in a team's name: its name without "Community Center", "CC" or "Center".
const core = (name: string) =>
  name
    .toLowerCase()
    .replace(/\b(community center|community centre|rec(reation)? center|center|cc)\b/g, " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const words = (s: string) =>
  ` ${s
    .toLowerCase()
    .replace(/\bw\.\s*/g, "washington ") // "W. Hills"
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;

// The Center a team's name points to, or null. A Center matches by its whole name ("east chattanooga"), or by its last
// word when no other Center shares that word ("ramsey" for Chris L. Ramsey, but never "chattanooga"); the longest match wins.
export function guessCenter<C extends { name: string }>(teamName: string, centers: readonly C[]): C | null {
  const team = words(teamName);
  const last = (c: C) => core(c.name).split(" ").at(-1) ?? "";
  const lastCount = new Map<string, number>();
  for (const c of centers) lastCount.set(last(c), (lastCount.get(last(c)) ?? 0) + 1);
  let best: { c: C; len: number } | null = null;
  for (const c of centers) {
    const full = core(c.name);
    if (!full) continue;
    const hit = team.includes(` ${full} `) ? full.length : lastCount.get(last(c)) === 1 && team.includes(` ${last(c)} `) ? last(c).length : 0;
    if (hit && (!best || hit > best.len)) best = { c, len: hit };
  }
  return best?.c ?? null;
}

// May this person keep this organization's Centers? CourtCenters on, and a Director of Centers (Owners and CourtCaptain staff too).
export async function canManageCenters(q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug): Promise<boolean> {
  return (await hasFeature(q, org, "centers")) && (await orgHasArea(q, viewer.coachId, org, "centers"));
}

async function allowed(q: Pick<Queryable, "query">, viewer: SessionUser, org: unknown): Promise<OrgSlug | null> {
  if (viewer.actingBy) return null; // View As is view only
  return isOrgSlug(org) && (await canManageCenters(q, viewer, org)) ? org : null;
}

// The Centers card: each Center (by name) with its gyms, Directors, Game Day staff and teams, then the teams in no Center.
// A Center Director sees only their Centers. Null: not theirs to see.
export async function centersView(q: Pick<Queryable, "query">, viewer: SessionUser, org: unknown): Promise<CentersView | null> {
  if (!isOrgSlug(org)) return null;
  if (!(await hasFeature(q, org, "centers"))) return null;
  const manage = await canManageCenters(q, viewer, org);
  const directs = manage ? [] : await centersDirectedBy(q, viewer.coachId, org);
  const runsAll = !manage && !directs.length && (await orgHasArea(q, viewer.coachId, org, "teams"));
  if (!manage && !directs.length && !runsAll) return null;
  const mine = manage || runsAll ? null : directs;
  const [c, t, d, g, s, p] = await Promise.all([
    q.query<{ id: string; name: string }>(
      "select id::text, name from org_centers where org = $1 and ($2::bigint[] is null or id = any($2::bigint[])) order by lower(name)",
      [org, mine],
    ),
    q.query<{ id: string; name: string; gender: string; center: string | null; by: string | null }>(
      `select id::text, name, gender, center_id::text as center, center_by as by from org_teams
        where org = $1 and archived_at is null order by grade, gender, lower(name)`,
      [org],
    ),
    q.query<CenterDirector & { center: string }>(
      `select d.center_id::text as center, u.coach_id as id, u.first_name || ' ' || u.last_name as name, u.cell, d.granted_by as by
         from org_center_directors d join org_centers c on c.id = d.center_id join users u on u.coach_id = d.coach_id
        where c.org = $1 order by lower(u.last_name), lower(u.first_name)`,
      [org],
    ),
    q.query<{ id: string; name: string; center: string | null }>("select id::text, name, center_id::text as center from gyms where org = $1 order by lower(name)", [org]),
    q.query<CenterStaff & { center: string }>(
      `select s.center_id::text as center, u.coach_id as id, u.first_name || ' ' || u.last_name as name, s.role, s.granted_by as by
         from org_center_staff s join org_centers c on c.id = s.center_id join users u on u.coach_id = s.coach_id
        where c.org = $1 order by lower(u.last_name), lower(u.first_name), s.role desc`,
      [org],
    ),
    q.query<{ center: string; id: string; name: string }>(
      `select distinct x.center::text as center, u.coach_id as id, u.first_name || ' ' || u.last_name as name, lower(u.last_name), lower(u.first_name)
         from (select t.center_id as center, k.coach_id from org_team_coaches k join org_teams t on t.id = k.team_id
                where t.org = $1 and t.archived_at is null and t.center_id is not null
               union select d.center_id, d.coach_id from org_center_directors d join org_centers c on c.id = d.center_id where c.org = $1
               union select s.center_id, s.coach_id from org_center_staff s join org_centers c on c.id = s.center_id where c.org = $1) x
         join users u on u.coach_id = x.coach_id and u.active
        order by lower(u.last_name), lower(u.first_name)`,
      [org],
    ),
  ]);
  const team = (x: (typeof t.rows)[number]): CenterTeam => ({ id: x.id, name: x.name, gender: x.gender, by: x.by });
  return {
    manage,
    staffing: manage || directs.length > 0,
    centers: c.rows.map((x) => ({
      ...x,
      teams: t.rows.filter((r) => r.center === x.id).map(team),
      directors: d.rows.filter((r) => r.center === x.id).map((r) => ({ id: r.id, name: r.name, cell: r.cell, by: r.by })),
      gyms: g.rows.filter((r) => r.center === x.id).map((r) => ({ id: r.id, name: r.name })),
      staff: s.rows.filter((r) => r.center === x.id).map((r) => ({ id: r.id, name: r.name, role: r.role, by: r.by })),
      people: p.rows.filter((r) => r.center === x.id).map((r) => ({ id: `user:${r.id}`, name: r.name })),
    })),
    unplaced: manage || runsAll ? t.rows.filter((r) => !r.center).map(team) : [],
    gymChoices: manage ? g.rows.map((r) => ({ id: r.id, name: r.name })) : [],
  };
}

// Put each team in no Center into the Center its name points to. Returns how many were placed.
async function placeUnplaced(q: Pick<Queryable, "query">, org: OrgSlug, who: string, now: Date): Promise<number> {
  const [c, t] = await Promise.all([
    q.query<{ id: string; name: string }>("select id::text, name from org_centers where org = $1", [org]),
    q.query<{ id: string; name: string }>("select id::text, name from org_teams where org = $1 and archived_at is null and center_id is null", [org]),
  ]);
  let n = 0;
  for (const team of t.rows) {
    const center = guessCenter(team.name, c.rows);
    if (!center) continue;
    await q.query("update org_teams set center_id = $1, center_by = $2, center_at = $3 where id = $4 and center_id is null", [
      center.id,
      `${who} (by name)`,
      now,
      team.id,
    ]);
    n++;
  }
  return n;
}

export async function addCenter(deps: Deps, viewer: SessionUser, org: unknown, name: unknown): Promise<Result<{ placed: number }>> {
  const o = await allowed(deps.pool, viewer, org);
  if (!o) return { ok: false, message: NOT_ALLOWED };
  const n = cleanPlaceName(name);
  if (!n || n.length < 2) return { ok: false, message: "Type the Center's name (2–60 letters, numbers and . ' & - , ( ) # /)." };
  return withTx(deps.pool, async (q) => {
    const r = await q.query(
      "insert into org_centers (org, name, created_by) values ($1, $2, $3) on conflict do nothing returning id",
      [o, n, by(viewer)],
    );
    if (!r.rowCount) return { ok: false as const, message: `There's already a Center named ${n}.` };
    return { ok: true as const, placed: await placeUnplaced(q, o, by(viewer), deps.now()) };
  });
}

export async function renameCenter(deps: Deps, viewer: SessionUser, org: unknown, id: unknown, name: unknown): Promise<Result> {
  const o = await allowed(deps.pool, viewer, org);
  if (!o) return { ok: false, message: NOT_ALLOWED };
  const n = cleanPlaceName(name);
  if (!isId(id) || !n || n.length < 2) return { ok: false, message: "Type the Center's name (2–60 letters, numbers and . ' & - , ( ) # /)." };
  try {
    const r = await deps.pool.query("update org_centers set name = $1, updated_by = $2, updated_at = $3 where id = $4 and org = $5", [
      n,
      by(viewer),
      deps.now(),
      id,
      o,
    ]);
    return r.rowCount ? { ok: true } : { ok: false, message: "That Center is gone. Reload the page." };
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { ok: false, message: `There's already a Center named ${n}.` };
    throw e;
  }
}

// Its teams go back to No Center (nothing else about them changes).
export async function removeCenter(deps: Deps, viewer: SessionUser, org: unknown, id: unknown): Promise<Result> {
  const o = await allowed(deps.pool, viewer, org);
  if (!o) return { ok: false, message: NOT_ALLOWED };
  if (!isId(id)) return { ok: false, message: "That Center is gone. Reload the page." };
  return withTx(deps.pool, async (q) => {
    await q.query("update org_teams set center_id = null, center_by = $1, center_at = $2 where center_id = $3 and org = $4", [
      by(viewer),
      deps.now(),
      id,
      o,
    ]);
    const r = await q.query("delete from org_centers where id = $1 and org = $2", [id, o]);
    return r.rowCount ? { ok: true as const } : { ok: false as const, message: "That Center is gone. Reload the page." };
  });
}

// Move a team to a Center, or to No Center (`center` empty).
export async function setTeamCenter(deps: Deps, viewer: SessionUser, org: unknown, teamId: unknown, center: unknown): Promise<Result> {
  const o = await allowed(deps.pool, viewer, org);
  if (!o) return { ok: false, message: NOT_ALLOWED };
  const none = center === "" || center === null;
  if (!isId(teamId) || (!none && !isId(center))) return { ok: false, message: "Pick a Center." };
  if (!none) {
    const c = await deps.pool.query("select 1 from org_centers where id = $1 and org = $2", [center, o]);
    if (!c.rowCount) return { ok: false, message: "That Center is gone. Reload the page." };
  }
  const r = await deps.pool.query(
    "update org_teams set center_id = $1, center_by = $2, center_at = $3 where id = $4 and org = $5 and archived_at is null",
    [none ? null : center, by(viewer), deps.now(), teamId, o],
  );
  return r.rowCount ? { ok: true } : { ok: false, message: "That team is gone. Reload the page." };
}

// "Place by name": every team in no Center goes to the Center its name points to (teams already placed stay put).
export async function placeTeamsByName(deps: Deps, viewer: SessionUser, org: unknown): Promise<Result<{ placed: number }>> {
  const o = await allowed(deps.pool, viewer, org);
  if (!o) return { ok: false, message: NOT_ALLOWED };
  return withTx(deps.pool, async (q) => ({ ok: true as const, placed: await placeUnplaced(q, o, by(viewer), deps.now()) }));
}

// The Centers this person directs in this organization (ids), with CourtCenters on; read once per page.
export async function centersDirectedBy(q: Pick<Queryable, "query">, coachId: string, org: OrgSlug): Promise<string[]> {
  return memo(q, `centers:${coachId}:${org}`, async () => {
    if (!(await hasFeature(q, org, "centers"))) return [];
    const r = await q.query<{ id: string }>(
      `select c.id::text from org_center_directors d join org_centers c on c.id = d.center_id
        where d.coach_id = $1 and c.org = $2 order by lower(c.name)`,
      [coachId, org],
    );
    return r.rows.map((x) => x.id);
  });
}

// Add a Center Director: someone already here ("user:<id>"), or a new person by first, last and cell (their login is
// made if new, starter PIN like every new login). They run only that Center's teams.
export async function addCenterDirector(deps: Deps, viewer: SessionUser, org: unknown, centerId: unknown, person: unknown): Promise<Result<{ name: string }>> {
  const o = await allowed(deps.pool, viewer, org);
  if (!o) return { ok: false, message: NOT_ALLOWED };
  if (!isId(centerId)) return { ok: false, message: "That Center is gone. Reload the page." };
  return withTx(deps.pool, async (q) => {
    const c = await q.query<{ name: string }>("select name from org_centers where id = $1 and org = $2 for update", [centerId, o]);
    if (!c.rows[0]) return { ok: false as const, message: "That Center is gone. Reload the page." };
    const who = await resolvePerson(q, person, deps.now());
    if ("message" in who) return { ok: false as const, message: who.message };
    const r = await q.query(
      "insert into org_center_directors (center_id, coach_id, granted_by, granted_at) values ($1, $2, $3, $4) on conflict do nothing",
      [centerId, who.coachId, by(viewer), deps.now()],
    );
    if (!r.rowCount) return { ok: false as const, message: `${who.name} is already a Director of ${c.rows[0].name}.` };
    return { ok: true as const, name: who.name };
  });
}

// Someone already here ("user:<id>"), or a new person by first, last and cell (their login is made if new).
async function resolvePerson(q: PoolClient, person: unknown, now: Date): Promise<{ coachId: string; name: string } | { message: string }> {
  if (typeof person === "string" && /^user:\d{7}$/.test(person)) {
    const u = await q.query<{ name: string }>("select first_name || ' ' || last_name as name from users where coach_id = $1 and active", [person.slice(5)]);
    return u.rows[0] ? { coachId: person.slice(5), name: u.rows[0].name } : { message: "That person isn't an active user." };
  }
  const p = person as { first?: unknown; last?: unknown; cell?: unknown } | null;
  const first = cleanName(p?.first);
  const last = cleanName(p?.last);
  const cell = typeof p?.cell === "string" ? normalizeCell(p.cell) : null;
  if (!first || !last || !cell) return { message: "Enter their first name, last name and a 10-digit cell." };
  const m = await matchOrCreateUser(q, { first, last, cell, email: null }, now);
  if ("error" in m) return { message: m.error };
  return { coachId: m.coachId, name: `${first} ${m.lastName}` };
}

export async function removeCenterDirector(deps: Deps, viewer: SessionUser, org: unknown, centerId: unknown, coachId: unknown): Promise<Result> {
  const o = await allowed(deps.pool, viewer, org);
  if (!o) return { ok: false, message: NOT_ALLOWED };
  if (!isId(centerId) || typeof coachId !== "string" || !/^\d{7}$/.test(coachId)) return { ok: false, message: "Reload the page and try again." };
  const r = await deps.pool.query(
    "delete from org_center_directors d using org_centers c where c.id = d.center_id and d.center_id = $1 and d.coach_id = $2 and c.org = $3",
    [centerId, coachId, o],
  );
  return r.rowCount ? { ok: true } : { ok: false, message: "They're no longer a Director there. Reload the page." };
}


// Link a gym to a Center (`on`), or unlink it. A gym is in one Center at most: linking moves it. Director of Centers only.
export async function setCenterGym(deps: Deps, viewer: SessionUser, org: unknown, centerId: unknown, gymId: unknown, on: unknown): Promise<Result> {
  const o = await allowed(deps.pool, viewer, org);
  if (!o) return { ok: false, message: NOT_ALLOWED };
  if (!isId(centerId) || !isId(gymId)) return { ok: false, message: "Pick a gym." };
  const c = await deps.pool.query("select 1 from org_centers where id = $1 and org = $2", [centerId, o]);
  if (!c.rowCount) return { ok: false, message: "That Center is gone. Reload the page." };
  const r = on
    ? await deps.pool.query("update gyms set center_id = $1, center_by = $2, center_at = $3 where id = $4 and org = $5", [centerId, by(viewer), deps.now(), gymId, o])
    : await deps.pool.query("update gyms set center_id = null, center_by = $2, center_at = $3 where id = $4 and org = $5 and center_id = $1", [centerId, by(viewer), deps.now(), gymId, o]);
  return r.rowCount ? { ok: true } : { ok: false, message: "That gym is gone. Reload the page." };
}

// May this person change this Center's Game Day staff? The Director of Centers (or an Owner), or this Center's Director.
async function mayStaff(q: Pick<Queryable, "query">, viewer: SessionUser, org: unknown, centerId: unknown): Promise<OrgSlug | null> {
  if (viewer.actingBy || !isOrgSlug(org) || !isId(centerId)) return null;
  if (await canManageCenters(q, viewer, org)) return org;
  return (await centersDirectedBy(q, viewer.coachId, org)).includes(centerId) ? org : null;
}

// Add a Center's Scorer or Gate Staff (someone here, or a new person by name and cell).
export async function addCenterStaff(
  deps: Deps,
  viewer: SessionUser,
  org: unknown,
  centerId: unknown,
  role: unknown,
  person: unknown,
): Promise<Result<{ name: string }>> {
  const o = await mayStaff(deps.pool, viewer, org, centerId);
  if (!o) return { ok: false, message: NOT_STAFFER };
  if (!isRole(role)) return { ok: false, message: "Pick Scorer or Gate Staff." };
  return withTx(deps.pool, async (q) => {
    const c = await q.query<{ name: string }>("select name from org_centers where id = $1 and org = $2 for update", [centerId, o]);
    if (!c.rows[0]) return { ok: false as const, message: "That Center is gone. Reload the page." };
    const who = await resolvePerson(q, person, deps.now());
    if ("message" in who) return { ok: false as const, message: who.message };
    const r = await q.query(
      "insert into org_center_staff (center_id, coach_id, role, granted_by, granted_at) values ($1, $2, $3, $4, $5) on conflict do nothing",
      [centerId, who.coachId, role, by(viewer), deps.now()],
    );
    if (!r.rowCount) return { ok: false as const, message: `${who.name} is already ${c.rows[0].name}'s ${CENTER_ROLES[role]}.` };
    return { ok: true as const, name: who.name };
  });
}

export async function removeCenterStaff(deps: Deps, viewer: SessionUser, org: unknown, centerId: unknown, role: unknown, coachId: unknown): Promise<Result> {
  const o = await mayStaff(deps.pool, viewer, org, centerId);
  if (!o) return { ok: false, message: NOT_STAFFER };
  if (!isRole(role) || typeof coachId !== "string" || !/^\d{7}$/.test(coachId)) return { ok: false, message: "Reload the page and try again." };
  const r = await deps.pool.query(
    "delete from org_center_staff s using org_centers c where c.id = s.center_id and s.center_id = $1 and s.role = $2 and s.coach_id = $3 and c.org = $4",
    [centerId, role, coachId, o],
  );
  return r.rowCount ? { ok: true } : { ok: false, message: "They no longer have that role. Reload the page." };
}

// The gyms where this person works Game Day for a Center (as its Scorer or Gate Staff, or as its Director, who covers
// both): gym ids, with CourtCenters on. Read once per page.
export async function centerGymsFor(q: Pick<Queryable, "query">, coachId: string, org: OrgSlug, role: CenterRole): Promise<string[]> {
  return memo(q, `center-gyms:${coachId}:${org}:${role}`, async () => {
    if (!(await hasFeature(q, org, "centers"))) return [];
    const r = await q.query<{ id: string }>(
      `select g.id::text from gyms g join org_centers c on c.id = g.center_id
        where c.org = $2 and (exists (select 1 from org_center_directors d where d.center_id = c.id and d.coach_id = $1)
                           or exists (select 1 from org_center_staff s where s.center_id = c.id and s.coach_id = $1 and s.role = $3))
        order by g.id`,
      [coachId, org, role],
    );
    return r.rows.map((x) => x.id);
  });
}
