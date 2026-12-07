// CourtSync officiating (SPEC.md section 14, step 4c): an Officials Group (CourtOfficials + CourtSync) asks a league (a
// CourtSync Scheduler: CourtEvents + CourtSync) to officiate its games. The group's Admins and Directors of Officials ask;
// the league's Admins and Schedulers or Programs approve or decline. Next: the league assigns an approved
// group to each gym of a program.
import { isLeagueColor, type LeagueColor } from "./league-colors";
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { orgFeatureKeys, orgFeatures, syncPart } from "./features";
import { orgHasArea } from "./org-admin";
import { isOrgSlug, type OrgSlug } from "./orgs";
import { listOrgs, orgName, orgShort } from "./org-registry";
import { withTx, type Queryable } from "./sql";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };
export type OfficiatingStatus = "none" | "pending" | "approved" | "declined";

const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

// An Officials Group with CourtSync on (its part is Officials).
export async function officiatesGames(q: Pick<Queryable, "query">, org: OrgSlug): Promise<boolean> {
  const has = await orgFeatureKeys(q, org);
  return has.has("court-sync") && syncPart(has) === "Officials";
}
// Schedules officials on games: an Officials Group, or an organization with CourtOfficials that a League picked as the
// officials group of one of its gyms (the City of Chattanooga: a League that also officiates its own gyms). Its Games to
// officiate card (and Played games) shows on Home.
export async function schedulesGames(q: Pick<Queryable, "query">, org: OrgSlug): Promise<boolean> {
  if (await officiatesGames(q, org)) return true;
  if (!(await orgFeatureKeys(q, org)).has("court-officials")) return false;
  return !!(await q.query("select 1 from gym_officials where officials_org = $1 limit 1", [org])).rowCount;
}
// A league that schedules its games (CourtSync Scheduler).
const isLeague = async (q: Pick<Queryable, "query">, org: OrgSlug) => (await orgFeatures(q, org)).has("hosting-partners");
const groupSide = (q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug) => orgHasArea(q, viewer.coachId, org, "officials");
const leagueSide = (q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug) =>
  orgHasArea(q, viewer.coachId, org, "scheduling", "programs");

export type OfficiatingOffer = { org: OrgSlug; name: string; status: OfficiatingStatus; requestedBy: string | null; decidedBy: string | null; color: LeagueColor | null };

// For the Officials Group: every league, and where things stand with each.
export async function officiatingOffers(deps: Pick<Deps, "pool">, viewer: SessionUser, officialsOrg: OrgSlug): Promise<OfficiatingOffer[] | null> {
  if (!(await officiatesGames(deps.pool, officialsOrg)) || !(await groupSide(deps.pool, viewer, officialsOrg))) return null;
  const r = await deps.pool.query<{ for_org: OrgSlug; status: OfficiatingStatus; requested_by: string; decided_by: string | null; color: LeagueColor | null }>(
    "select for_org, status, requested_by, decided_by, color from officiating_partnerships where officials_org = $1",
    [officialsOrg],
  );
  const out: OfficiatingOffer[] = [];
  for (const { slug: org, name } of await listOrgs(deps.pool)) {
    if (org === officialsOrg || !(await isLeague(deps.pool, org))) continue;
    const p = r.rows.find((x) => x.for_org === org);
    out.push({ org, name, status: p?.status ?? "none", requestedBy: p?.requested_by ?? null, decidedBy: p?.decided_by ?? null, color: p?.color ?? null });
  }
  return out;
}

// Ask a league to officiate its games (again, after a decline).
export async function requestOfficiating(deps: Deps, viewer: SessionUser, officialsOrg: unknown, forOrg: unknown): Promise<Result> {
  if (!isOrgSlug(officialsOrg) || !isOrgSlug(forOrg) || officialsOrg === forOrg) return { ok: false, message: "Pick a league." };
  return withTx(deps.pool, async (q) => {
    if (!(await groupSide(q, viewer, officialsOrg)))
      return { ok: false as const, message: `Only a ${await orgShort(q, officialsOrg)} Admin or Director of Officials can do that.` };
    if (!(await officiatesGames(q, officialsOrg)))
      return { ok: false as const, message: "CourtSync has to be on to work leagues' games. Ask CourtCaptain in Support." };
    if (!(await isLeague(q, forOrg))) return { ok: false as const, message: `${await orgName(q, forOrg)} doesn't schedule games on CourtCaptain.` };
    const r = await q.query(
      `insert into officiating_partnerships (officials_org, for_org, status, requested_by, requested_at) values ($1, $2, 'pending', $3, $4)
       on conflict (officials_org, for_org) do update
         set status = 'pending', requested_by = $3, requested_at = $4, decided_by = null, decided_at = null
         where officiating_partnerships.status = 'declined'`,
      [officialsOrg, forOrg, by(viewer), deps.now()],
    );
    if (!r.rowCount) return { ok: false as const, message: `You've already asked ${await orgName(q, forOrg)}.` };
    return { ok: true as const };
  });
}

export type OfficiatingRequest = {
  id: string;
  officialsOrg: OrgSlug;
  name: string;
  status: Exclude<OfficiatingStatus, "none">;
  requestedBy: string;
  requestedAt: Date;
  decidedBy: string | null;
  color?: LeagueColor | null; // the officials group's pick for this organization's games on its board (gamesAsks)
};

// For the league: the officials groups that asked, waiting ones first; null for anyone who doesn't decide.
export async function officiatingRequests(deps: Pick<Deps, "pool">, viewer: SessionUser, forOrg: OrgSlug): Promise<OfficiatingRequest[] | null> {
  if (!(await isLeague(deps.pool, forOrg)) || !(await leagueSide(deps.pool, viewer, forOrg))) return null;
  const r = await deps.pool.query<OfficiatingRequest>(
    `select p.id::text, p.officials_org as "officialsOrg", o.name, p.status, p.requested_by as "requestedBy",
            p.requested_at as "requestedAt", p.decided_by as "decidedBy"
       from officiating_partnerships p join organizations o on o.slug = p.officials_org
      where p.for_org = $1
      order by array_position(array['pending', 'approved', 'declined'], p.status), lower(o.name)`,
    [forOrg],
  );
  return r.rows;
}

// Approve or decline a waiting request.
export async function decideOfficiating(deps: Deps, viewer: SessionUser, id: unknown, approve: boolean): Promise<Result> {
  if (!isId(id)) return { ok: false, message: "That request no longer exists." };
  return withTx(deps.pool, async (q) => {
    const r = await q.query<{ for_org: OrgSlug; officials_org: OrgSlug; status: string; asked_by_side: "officials" | "org" }>(
      "select for_org, officials_org, status, asked_by_side from officiating_partnerships where id = $1 for update",
      [id],
    );
    const p = r.rows[0];
    if (!p) return { ok: false as const, message: "That request no longer exists." };
    // A CourtGames organization asked (lib/outside-games): the officials group decides; else the League does.
    if (p.asked_by_side === "org") {
      if (!(await groupSide(q, viewer, p.officials_org)))
        return { ok: false as const, message: `Only a ${await orgShort(q, p.officials_org)} Admin or Director of Officials can do that.` };
    } else if (!(await leagueSide(q, viewer, p.for_org)))
      return { ok: false as const, message: `Only a ${await orgShort(q, p.for_org)} Admin or Scheduler or Programs can do that.` };
    if (p.status !== "pending") return { ok: false as const, message: "That request was already answered." };
    await q.query("update officiating_partnerships set status = $2, decided_by = $3, decided_at = $4 where id = $1", [
      id,
      approve ? "approved" : "declined",
      by(viewer),
      deps.now(),
    ]);
    return { ok: true as const };
  });
}

// ---- Which approved officials group schedules officials at each hosting gym ----

const GYM_KEY = /^[op]\d{1,18}$/;
const assigns = (q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug) =>
  orgHasArea(q, viewer.coachId, org, "scheduling", "programs", "facilities");

// May this person pick a gym's officials group (Admins and Schedulers, Programs or Facilities)?
export async function assignsGymOfficials(q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug): Promise<boolean> {
  return (await isLeague(q, org)) && (await assigns(q, viewer, org));
}

// The officials groups approved to officiate this league's games, by name.
export async function approvedGroups(q: Pick<Queryable, "query">, org: OrgSlug): Promise<{ org: OrgSlug; name: string }[]> {
  const r = await q.query<{ org: OrgSlug; name: string }>(
    `select p.officials_org as org, o.name from officiating_partnerships p join organizations o on o.slug = p.officials_org
      where p.for_org = $1 and p.status = 'approved' order by lower(o.name)`,
    [org],
  );
  return r.rows;
}

// Each gym's officials group in this league: gym key → the group and who set it.
export async function gymOfficials(q: Pick<Queryable, "query">, org: OrgSlug): Promise<Map<string, { org: OrgSlug; name: string; setBy: string }>> {
  const r = await q.query<{ gym_key: string; org: OrgSlug; name: string; set_by: string }>(
    `select g.gym_key, g.officials_org as org, o.name, g.set_by from gym_officials g join organizations o on o.slug = g.officials_org
      where g.org = $1`,
    [org],
  );
  return new Map(r.rows.map((x) => [x.gym_key, { org: x.org, name: x.name, setBy: x.set_by }]));
}

// Set (an approved group) or clear (null) the officials group for one of the league's hosting gyms.
export async function setGymOfficials(deps: Deps, viewer: SessionUser, org: unknown, gymKey: unknown, officialsOrg: unknown): Promise<Result> {
  if (!isOrgSlug(org) || !(await assignsGymOfficials(deps.pool, viewer, org)))
    return { ok: false, message: "Only an Admin or Scheduler, Programs or Facilities can do that." };
  if (typeof gymKey !== "string" || !GYM_KEY.test(gymKey)) return { ok: false, message: "That gym no longer exists." };
  const id = gymKey.slice(1);
  const gym = gymKey.startsWith("o")
    ? await deps.pool.query(
        `select 1 from gyms g join org_partnerships p on p.host_org = g.org and p.for_org = $2 and p.status = 'approved'
          where g.id = $1 and g.active`,
        [id, org],
      )
    : await deps.pool.query("select 1 from partner_gyms where id = $1", [id]);
  if (!gym.rowCount) return { ok: false, message: "That gym no longer exists." };
  if (officialsOrg === null) {
    await deps.pool.query("delete from gym_officials where org = $1 and gym_key = $2", [org, gymKey]);
    return { ok: true };
  }
  if (!isOrgSlug(officialsOrg) || !(await approvedGroups(deps.pool, org)).some((g) => g.org === officialsOrg))
    return { ok: false, message: "Pick an officials group you've approved." };
  await deps.pool.query(
    `insert into gym_officials (org, gym_key, officials_org, set_by, set_at) values ($1, $2, $3, $4, $5)
     on conflict (org, gym_key) do update set officials_org = $3, set_by = $4, set_at = $5`,
    [org, gymKey, officialsOrg, by(viewer), deps.now()],
  );
  return { ok: true };
}

// How many of the league's hosting gyms have no officials group yet: the active gyms of approved hosting organizations,
// and the gyms it typed in for partners that host games.
export async function gymsWithoutOfficials(q: Pick<Queryable, "query">, org: OrgSlug): Promise<number> {
  const r = await q.query<{ n: number }>(
    `select count(*)::int as n from (
       select 'o' || g.id as key from gyms g
         join org_partnerships p on p.host_org = g.org and p.for_org = $1 and p.status = 'approved'
        where g.active
       union all
       select 'p' || g.id from partner_gyms g join partners pa on pa.id = g.partner_id
        where pa.hosts_games and pa.org_slug is null
     ) x where not exists (select 1 from gym_officials o where o.org = $1 and o.gym_key = x.key)`,
    [org],
  );
  return r.rows[0].n;
}

// ---- CourtGames organizations ask an officials group (Earl, Dec 6; lib/outside-games) ----

export type GroupAsk = { org: OrgSlug; name: string; status: OfficiatingStatus; requestedBy: string | null; decidedBy: string | null };

// For a CourtGames organization: every officials group working games on CourtCaptain, and where things stand with each.
export async function groupsToAsk(q: Pick<Queryable, "query">, org: OrgSlug): Promise<GroupAsk[]> {
  const r = await q.query<{ officials_org: OrgSlug; status: OfficiatingStatus; requested_by: string; decided_by: string | null }>(
    "select officials_org, status, requested_by, decided_by from officiating_partnerships where for_org = $1",
    [org],
  );
  const out: GroupAsk[] = [];
  for (const { slug, name } of await listOrgs(q)) {
    if (slug === org || !(await officiatesGames(q, slug))) continue;
    const p = r.rows.find((x) => x.officials_org === slug);
    out.push({ org: slug, name, status: p?.status ?? "none", requestedBy: p?.requested_by ?? null, decidedBy: p?.decided_by ?? null });
  }
  return out;
}

// A CourtGames organization asks an officials group to officiate its games (again, after a decline). `mayAsk`: its
// Owners, Admins and Directors (lib/outside-games mayEnter), checked by the caller.
export async function askOfficialsGroup(deps: Deps, viewer: SessionUser, org: OrgSlug, officialsOrg: unknown): Promise<Result> {
  if (!isOrgSlug(officialsOrg) || officialsOrg === org) return { ok: false, message: "Pick an officials group." };
  return withTx(deps.pool, async (q) => {
    if (!(await officiatesGames(q, officialsOrg))) return { ok: false as const, message: "That isn't an officials group on CourtCaptain." };
    const r = await q.query(
      `insert into officiating_partnerships (officials_org, for_org, status, requested_by, requested_at, asked_by_side) values ($1, $2, 'pending', $3, $4, 'org')
       on conflict (officials_org, for_org) do update
         set status = 'pending', requested_by = $3, requested_at = $4, decided_by = null, decided_at = null, asked_by_side = 'org'
         where officiating_partnerships.status = 'declined'`,
      [officialsOrg, org, by(viewer), deps.now()],
    );
    if (!r.rowCount) return { ok: false as const, message: `You've already asked ${await orgName(q, officialsOrg)}.` };
    return { ok: true as const };
  });
}

// For the officials group: the organizations that asked it (CourtGames), waiting ones first; null for anyone who doesn't decide.
export async function gamesAsks(deps: Pick<Deps, "pool">, viewer: SessionUser, officialsOrg: OrgSlug): Promise<OfficiatingRequest[] | null> {
  if (!(await officiatesGames(deps.pool, officialsOrg)) || !(await groupSide(deps.pool, viewer, officialsOrg))) return null;
  const r = await deps.pool.query<OfficiatingRequest>(
    `select p.id::text, p.for_org as "officialsOrg", o.name, p.status, p.requested_by as "requestedBy",
            p.requested_at as "requestedAt", p.decided_by as "decidedBy", p.color
       from officiating_partnerships p join organizations o on o.slug = p.for_org
      where p.officials_org = $1 and p.asked_by_side = 'org'
      order by array_position(array['pending', 'approved', 'declined'], p.status), lower(o.name)`,
    [officialsOrg],
  );
  return r.rows;
}

// The officials group picks a league's (or a CourtGames organization's) slot color on its Games to officiate board
// (Earl, Dec 6); null goes back to the board's pick. Only the group's deciders, and only for one it officiates.
export async function setLeagueColor(deps: Pick<Deps, "pool">, viewer: SessionUser, officialsOrg: unknown, forOrg: unknown, color: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "View only." };
  if (typeof officialsOrg !== "string" || typeof forOrg !== "string") return { ok: false, message: "Not found." };
  if (color !== null && !isLeagueColor(color)) return { ok: false, message: "Pick one of the colors." };
  if (!(await officiatesGames(deps.pool, officialsOrg as OrgSlug)) || !(await groupSide(deps.pool, viewer, officialsOrg as OrgSlug)))
    return { ok: false, message: "Only the officials group's Admins or Director of Officials can do that." };
  const r = await deps.pool.query(
    "update officiating_partnerships set color = $3, color_set_by = $4 where officials_org = $1 and for_org = $2 and status = 'approved'",
    [officialsOrg, forOrg, color, by(viewer)],
  );
  return r.rowCount ? { ok: true } : { ok: false, message: "Only for a league you officiate." };
}
