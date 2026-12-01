// CourtCaptain's People list (SPEC.md section 14): every login in the app, with its type in each organization it's part
// of (Owner, Admin, Director and their areas, Coach, Family, Official, team spots, parent of a registered player) and that
// organization's features, so staff can answer a Support chat ("I made my account wrong") at a glance. CourtCaptain staff
// only; read-only.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { FEATURES } from "./features";
import { AREAS } from "./org-admin";
import { staffTitles } from "./staff-roles";
import { isPlatformAdmin } from "./platform";
import { withTx, type Queryable } from "./sql";

type Q = Pick<Queryable, "query">;
export type PersonOrg = { org: string; name: string; types: string[]; features: string[] };
export type Person = {
  id: string;
  name: string;
  cell: string;
  email: string | null;
  verified: boolean;
  created: string; // ISO
  lastSeen: string | null; // ISO: the last hour they opened a page
  lastLogin: string | null; // ISO: when they last logged in
  blocker: string | null; // why they can't be deleted (null: they can)
  staff: boolean; // CourtCaptain staff
  kind: string; // the main type: Staff, Owner, Admin, Director, Coach, Official, Parent, Login only
  orgs: PersonOrg[];
};

const ROLE_NAME: Record<string, string> = { Owner: "Owner", Admin: "Admin", Director: "Director", Coach: "Coach", Family: "Family", Request: "Asked to join" };
const ALL_AREAS = AREAS.map((a) => a.key);
const FEATURE_NAME = new Map<string, string>(FEATURES.map((f) => [f.key, f.name]));
const STAFF_ROLE: Record<string, string> = { HeadCoach: "Head Coach", AsstCoach: "Assistant Coach", Manager: "Team Manager", TeamParent: "Team Parent" };
const RANK = ["Staff", "Owner", "Admin", "Director", "Coach", "Official", "Parent", "Family", "Login only"];

// Why a login can't be deleted (SQL on `u`, null: it can). Deleting removes everything kept with it (its chats, Support
// chats, sessions), so only a login with no part anywhere that matters: no role but Family or Asked to join (Family comes
// back from registrations), no team or League team, not an official or on a game, no payments, not CourtCaptain staff.
const BLOCKER = `case
  when exists (select 1 from platform_admins x where x.coach_id = u.coach_id) then 'CourtCaptain staff: remove them from Staff first.'
  when exists (select 1 from org_roles x where x.coach_id = u.coach_id and x.role not in ('Family', 'Request')) then 'They have a role in an organization: remove it there first (its Members → Staff).'
  when exists (select 1 from team_staff x where x.coach_id = u.coach_id) or exists (select 1 from org_team_coaches x where x.coach_id = u.coach_id)
    or exists (select 1 from scenic_team_staff x where x.coach_id = u.coach_id) or exists (select 1 from event_staff x where x.coach_id = u.coach_id)
    then 'They''re on a team: take them off it first.'
  when exists (select 1 from scenic_teams x where u.coach_id in (x.coach_id, x.owner_coach_id)) then 'They coach or own a League team.'
  when exists (select 1 from org_officials x where x.coach_id = u.coach_id) or exists (select 1 from game_officials x where x.coach_id = u.coach_id)
    then 'They''re an official (or on a game): remove them from their officials group first.'
  when exists (select 1 from cart_invoices x where x.coach_id = u.coach_id) then 'They have payments: those are kept with their login.'
  when exists (select 1 from announcements x where x.sent_by_id = u.coach_id) then 'They sent announcements.'
  end`;

// Delete a login for good (asked first in the list): CourtCaptain staff only, never themselves, and only when nothing
// above blocks it. In a transaction, so it's read again as it's deleted.
export async function deletePerson(deps: { pool: Pool }, viewer: SessionUser, coachId: unknown): Promise<{ ok: true; name: string } | { ok: false; message: string }> {
  if (!(await isPlatformAdmin(deps.pool, viewer.coachId))) return { ok: false, message: "Only CourtCaptain staff can do that." };
  if (typeof coachId !== "string" || !/^\d{7}$/.test(coachId)) return { ok: false, message: "That login no longer exists." };
  if (coachId === viewer.coachId) return { ok: false, message: "You can't delete yourself." };
  return withTx(deps.pool, async (q) => {
    const r = await q.query<{ name: string; blocker: string | null }>(
      `select u.first_name || ' ' || u.last_name as name, ${BLOCKER} as blocker from users u where u.coach_id = $1 for update`,
      [coachId],
    );
    const u = r.rows[0];
    if (!u) return { ok: false as const, message: "That login no longer exists." };
    if (u.blocker) return { ok: false as const, message: u.blocker };
    await q.query("delete from users where coach_id = $1", [coachId]);
    return { ok: true as const, name: u.name };
  });
}

export async function people(q: Q, viewer: SessionUser): Promise<Person[] | null> {
  if (!(await isPlatformAdmin(q, viewer.coachId))) return null;
  const [users, orgs, roles, areas, thunderStaff, league, officials, parents, staff] = await Promise.all([
    q.query<{ id: string; first: string; last: string; cell: string; email: string | null; verified: boolean; created: Date; seen: Date | null; login: Date | null; blocker: string | null }>(
      `select u.coach_id as id, u.first_name as first, u.last_name as last, u.cell, u.email, u.last_login_at as login, ${BLOCKER} as blocker,
              (u.email is not null and lower(trim(u.email)) = lower(trim(coalesce(u.verified_email, '')))) as verified, u.created_at as created,
              (select max(v.hour) from site_visits v where v.coach_id = u.coach_id) as seen
         from users u order by lower(u.last_name), lower(u.first_name)`,
    ),
    q.query<{ slug: string; name: string; features: string[] }>(
      `select o.slug, coalesce(nullif(o.short_name, ''), o.name) as name,
              coalesce((select array_agg(f.feature order by f.feature) from org_features f where f.org = o.slug), '{}') as features
         from organizations o`,
    ),
    q.query<{ id: string; org: string; role: string }>("select coach_id as id, org, role from org_roles"),
    q.query<{ id: string; org: string; area: string }>("select coach_id as id, org, area from active_director_areas"),
    q.query<{ id: string; role: string; team: string }>("select s.coach_id as id, s.role, t.name as team from team_staff s join teams t on t.id = s.team_id"),
    // League teams: as coach or owner (a stand-alone team), or on its staff; under the organization it comes from.
    q.query<{ id: string; team: string; org: string | null; role: string }>(
      `select x.id, t.name as team, coalesce(ot.org, p.org_slug, case when t.thunder_team_id is not null then 'thunder' end) as org, x.role
         from (select coach_id as id, id as team_id, 'Coach' as role from scenic_teams where coach_id is not null
               union select owner_coach_id, id, 'Owner' from scenic_teams where owner_coach_id is not null and owner_coach_id is distinct from coach_id
               union select coach_id, team_id, case when role = 'AsstCoach2' then 'AsstCoach' else role end from scenic_team_staff where coach_id is not null) x
         join scenic_teams t on t.id = x.team_id left join org_teams ot on ot.id = t.org_team_id left join partners p on p.id = t.partner_id`,
    ),
    q.query<{ id: string; org: string }>("select coach_id as id, org from org_officials"),
    q.query<{ id: string; n: number }>(
      "select u.coach_id as id, count(*)::int as n from users u join registrations g on u.cell in (g.parent1_cell, g.parent2_cell) group by u.coach_id",
    ),
    q.query<{ id: string }>("select coach_id as id from platform_admins"),
  ]);
  const orgOf = new Map(orgs.rows.map((o) => [o.slug, o]));
  const staffIds = new Set(staff.rows.map((r) => r.id));
  const byPerson = new Map<string, Map<string, Set<string>>>();
  const add = (id: string, org: string | null, type: string) => {
    const key = org ?? "scenic-city";
    const m = byPerson.get(id) ?? new Map<string, Set<string>>();
    byPerson.set(id, m);
    const s = m.get(key) ?? new Set<string>();
    m.set(key, s);
    s.add(type);
  };
  for (const r of roles.rows) if (r.role !== "Director") add(r.id, r.org, ROLE_NAME[r.role] ?? r.role);
  const dirAreas = new Map<string, string[]>();
  for (const a of areas.rows) dirAreas.set(`${a.id} ${a.org}`, [...(dirAreas.get(`${a.id} ${a.org}`) ?? []), a.area]);
  for (const r of roles.rows.filter((x) => x.role === "Director")) {
    const list = dirAreas.get(`${r.id} ${r.org}`);
    add(r.id, r.org, list?.length ? staffTitles(list, ALL_AREAS).join(", ") || "Director" : "Director");
  }
  for (const r of thunderStaff.rows) add(r.id, "thunder", `${STAFF_ROLE[r.role] ?? r.role} · ${r.team}`);
  for (const r of league.rows) add(r.id, r.org, `${r.role === "Owner" ? "Team owner" : (STAFF_ROLE[r.role] ?? r.role)} · ${r.team}`);
  for (const r of officials.rows) add(r.id, r.org, "Official");
  for (const r of parents.rows) add(r.id, "thunder", `Parent of ${r.n === 1 ? "a registered player" : `${r.n} registered players`}`);

  return users.rows.map((u) => {
    const m = byPerson.get(u.id) ?? new Map();
    const list: PersonOrg[] = [...m.entries()]
      .map(([org, types]) => {
        const o = orgOf.get(org);
        return { org, name: o?.name ?? org, types: [...types].sort(), features: (o?.features ?? []).flatMap((f) => FEATURE_NAME.get(f) ?? []) }; // its products (CourtPlayers…), not the switches inside them
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const all = list.flatMap((o) => o.types);
    const has = (w: string) => all.some((t) => t === w || t.startsWith(`${w} `));
    const kind = staffIds.has(u.id)
      ? "Staff"
      : has("Owner")
        ? "Owner"
        : has("Admin")
          ? "Admin"
          : has("Director")
            ? "Director"
            : all.some((t) => /^(Coach|Head Coach|Assistant Coach|Team Manager|Team owner)/.test(t))
              ? "Coach"
              : has("Official")
                ? "Official"
                : has("Parent")
                  ? "Parent"
                  : all.length
                    ? "Family"
                    : "Login only";
    return {
      id: u.id,
      name: `${u.first} ${u.last}`,
      cell: u.cell,
      email: u.email,
      verified: u.verified,
      created: u.created.toISOString(),
      lastSeen: u.seen?.toISOString() ?? null,
      lastLogin: u.login?.toISOString() ?? null,
      blocker: u.id === viewer.coachId ? "You can't delete yourself." : u.blocker,
      staff: staffIds.has(u.id),
      kind,
      orgs: list,
    };
  });
}

export const KINDS = RANK;
