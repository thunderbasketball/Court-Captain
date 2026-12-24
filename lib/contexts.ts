// The roles a person can switch between: Thunder Director, one per Thunder team they're on, one per Scenic City role,
// and CourtCaptain Admin (the platform itself, SPEC section 14).
// Read from the database on every request, so a removed role disappears at once.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { BUILT_IN, SCENIC_ROLES, type OrgSlug, type ScenicRole } from "./orgs";
import { isPlatformAdmin } from "./platform";
import type { Role } from "./teams";

export type RoleContext =
  | { key: "director"; org: OrgSlug; label: string; href: string }
  | { key: `team:${string}`; org: OrgSlug; label: string; href: string; teamId: string; teamName: string; role: Role }
  | { key: `scenic:${ScenicRole}`; org: OrgSlug; label: string; href: string; role: ScenicRole }
  | { key: "platform"; org: typeof PLATFORM; label: string; href: string }
  // A registered organization (not Thunder or Scenic City): one chip with the person's top role there.
  | { key: `org:${string}`; org: OrgSlug; label: string; href: string }
  // A registered organization's team they're on the staff of: its page, like a Thunder team chip.
  | { key: `orgteam:${string}`; org: OrgSlug; label: string; href: string; teamId: string; teamName: string; role: Role };

// The platform's own "organization" in the switcher: CourtCaptain Admins only.
export const PLATFORM = "courtcaptain";

export const CONTEXT_COOKIE = "thunder_context";

// A season's short name for a chip: "Winter 26/27" → Winter, "Spring 2027" → Spring; another name as it is.
export const seasonWord = (name: string) => /^(winter|spring|summer|fall)\b/i.exec(name.trim())?.[1].replace(/^./, (c) => c.toUpperCase()) ?? name.trim();

const ROLE_LABEL: Record<Role, string> = {
  HeadCoach: "Head Coach",
  AsstCoach: "Asst Coach",
  Manager: "Manager",
  TeamParent: "Team Parent",
};

export async function userContexts(pool: Pick<Pool, "query">, viewer: SessionUser): Promise<RoleContext[]> {
  const out: RoleContext[] = [];
  // Everything is read side by side (this runs on every page); each piece is explained where it's used.
  const [staff, admins, r, sc, onStaff, others, refs, league] = await Promise.all([
    // CourtCaptain staff: Owner-level access to every organization, in the background (a way into each one).
    isPlatformAdmin(pool, viewer.coachId),
    // Owners and Admins (who also hold the Director role) see "Owner" or "Admin" on their Director chip.
    pool.query<{ org: string; role: string }>("select org, role from org_roles where coach_id = $1 and role in ('Admin', 'Owner')", [viewer.coachId]),
    // Thunder's teams they're on the staff of, with their highest role on each.
    // With its season (Earl, Dec 24: the same team name in Winter and Spring needs telling apart).
    pool.query<{ id: string; name: string; role: Role; season: string | null; starts: string | null }>(
      `select distinct on (t.id) t.id::text, t.name, s.role, p.name as season, coalesce(p.starts_on, p.reg_opens)::text as starts
       from team_staff s join teams t on t.id = s.team_id left join player_programs p on p.id = t.program_id
       where s.coach_id = $1
       order by t.id, array_position(array['HeadCoach','AsstCoach','Manager','TeamParent'], s.role)`,
      [viewer.coachId],
    ),
    pool.query<{ role: ScenicRole }>(
      `select role from org_roles where coach_id = $1 and org = 'scenic-city' and role = any($2::text[])
       order by array_position($2::text[], role)`,
      [viewer.coachId, SCENIC_ROLES],
    ),
    // Registered organizations' teams they're on the staff of.
    pool.query<{ org: string; id: string; name: string; role: Role }>(
      `select distinct on (t.id) t.org, t.id::text, t.name, c.role from org_team_coaches c join org_teams t on t.id = c.team_id
        where c.coach_id = $1 and t.org <> all($2::text[]) and t.archived_at is null
        order by t.id, array_position(array['HeadCoach','AsstCoach','Manager','TeamParent'], c.role)`,
      [viewer.coachId, BUILT_IN],
    ),
    pool.query<{ org: string; name: string; role: string }>(
      `select * from (
         select r.org, o.short_name as name, r.role from org_roles r join organizations o on o.slug = r.org
          where r.coach_id = $1 and r.org <> all($2::text[]) and r.role in ('Owner', 'Admin', 'Director', 'Coach')
         union all -- a Center's Director (CourtCenters): their Center's teams
         select distinct c.org, o.short_name, 'Center Director' from org_center_directors d join org_centers c on c.id = d.center_id
           join organizations o on o.slug = c.org
          where d.coach_id = $1 and c.org <> all($2::text[])
            and exists (select 1 from org_features f where f.org = c.org and f.feature = 'court-centers')
         union all -- a Center's Scorer or Gate Staff: Game Day at its gym
         select distinct c.org, o.short_name, case s.role when 'scores' then 'Scorer' else 'Gate Staff' end
           from org_center_staff s join org_centers c on c.id = s.center_id join organizations o on o.slug = c.org
          where s.coach_id = $1 and c.org <> all($2::text[])
            and exists (select 1 from org_features f where f.org = c.org and f.feature = 'court-centers')) x
       order by lower(x.name), array_position(array['Owner', 'Admin', 'Director', 'Center Director', 'Scorer', 'Gate Staff', 'Coach'], x.role)`,
      [viewer.coachId, BUILT_IN],
    ),
    // Officials groups they referee for: their level there (Certified, Experienced, Student, Recruit) is their role.
    pool.query<{ org: string; level: string }>(
      `select o.org, o.level from org_officials o join organizations g on g.slug = o.org
        where o.coach_id = $1 and o.level is not null order by lower(g.short_name)`,
      [viewer.coachId],
    ),
    // League teams kept in Scenic City (Solo and outside clubs' teams) they're on the staff of: Head Coach, Assistant
    // Coach, Manager or Team Parent (the highest), like an organization's team.
    pool.query<{ id: string; name: string; role: Role }>(
      `select distinct on (x.id) x.id::text, x.name, x.role from (
         select t.id, t.name, 'HeadCoach' as role from scenic_teams t where t.coach_id = $1
         union all
         select t.id, t.name, case when s.role = 'AsstCoach2' then 'AsstCoach' else s.role end
           from scenic_team_staff s join scenic_teams t on t.id = s.team_id where s.coach_id = $1) x
       join scenic_teams t on t.id = x.id
      where t.org_team_id is null and t.thunder_team_id is null and t.name not like '%(DEV)'
      order by x.id, array_position(array['HeadCoach','AsstCoach','Manager','TeamParent'], x.role)`,
      [viewer.coachId],
    ),
  ]);
  const top = (org: string) =>
    staff || admins.rows.some((r) => r.org === org && r.role === "Owner")
      ? "Owner"
      : admins.rows.some((r) => r.org === org)
        ? "Admin"
        : "Director";
  // The Director chip opens Thunder's Home (a card for each part they can open), like every organization's.
  if (viewer.isDirector) out.push({ key: "director", org: "thunder", label: top("thunder"), href: "/org/thunder" });
  // One chip per team, showing the person's highest role there.
  // By season (earliest first), then name; each chip names its season: Winter, Spring, Summer or Fall (else the season's
  // own name).
  const teams = r.rows.sort(
    (a, b) => (a.starts ?? "").localeCompare(b.starts ?? "") || a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  for (const t of teams)
    out.push({
      key: `team:${t.id}`,
      org: "thunder",
      label: `${t.name}${t.season ? ` · ${seasonWord(t.season)}` : ""} · ${ROLE_LABEL[t.role]}`,
      href: `/org/thunder/teams/${t.id}`,
      teamId: t.id,
      teamName: t.name,
      role: t.role,
    });
  // One Scenic City chip per role (Director, Partner, Solo, Coach): each shows Scenic City as that role sees it.
  const scenicRoles = sc.rows.map((r) => r.role);
  if (staff && !scenicRoles.includes("Director")) scenicRoles.unshift("Director");
  // A League coach's way in is their team chips (below), so no separate Coach chip once they have one.
  for (const role of scenicRoles.filter((r) => r !== "Coach" || !league.rows.length))
    out.push({
      key: `scenic:${role}`,
      org: "scenic-city",
      label: role === "Director" ? top("scenic-city") : role,
      href: "/org/scenic-city",
      role,
    });
  // Scenic City's League teams: one chip per team (its page), showing their role there.
  for (const t of league.rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })))
    out.push({
      key: `orgteam:scenic-city:${t.id}`,
      org: "scenic-city",
      label: `${t.name} · ${ROLE_LABEL[t.role] ?? "Team staff"}`,
      href: `/org/scenic-city/teams/${t.id}`,
      teamId: t.id,
      teamName: t.name,
      role: t.role,
    });
  // Registered organizations' team staff: one chip per team (its page), showing their highest role there, like Thunder's.
  const staffTeams = onStaff.rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  // Registered organizations: a chip with the person's top role (Owner, Admin, Director; Coach only when they're on no
  // team's staff there, else their team chips are their way in).
  for (const r of others.rows)
    if (!out.some((c) => c.key === `org:${r.org}`) && !(r.role === "Coach" && staffTeams.some((t) => t.org === r.org)))
      out.push({ key: `org:${r.org}`, org: r.org, label: r.role, href: `/org/${r.org}` });
  // CourtCaptain staff are every organization's Owner by default, without a role listed there: a way into each one.
  if (staff) {
    const all = await pool.query<{ slug: string }>("select slug from organizations where slug not in ('thunder', 'scenic-city') order by lower(name)");
    for (const o of all.rows)
      if (!out.some((c) => c.key === `org:${o.slug}`)) out.push({ key: `org:${o.slug}`, org: o.slug as OrgSlug, label: "Owner", href: `/org/${o.slug}` });
  }
  for (const t of staffTeams)
    out.push({
      key: `orgteam:${t.org}:${t.id}`,
      org: t.org,
      label: `${t.name} · ${ROLE_LABEL[t.role] ?? "Team staff"}`,
      href: `/org/${t.org}/teams/${t.id}`,
      teamId: t.id,
      teamName: t.name,
      role: t.role,
    });
  // An officials group they referee for (no other role there): its Home, shown as their level.
  for (const x of refs.rows)
    if (!out.some((c) => c.org === x.org)) out.push({ key: `org:${x.org}`, org: x.org as OrgSlug, label: x.level, href: `/org/${x.org}` });
  if (staff) {
    const all = await pool.query<{ slug: string }>(
      "select slug from organizations where slug <> all($1::text[]) order by lower(short_name)",
      [BUILT_IN],
    );
    for (const { slug } of all.rows)
      if (!out.some((c) => c.key === `org:${slug}`))
        out.push({ key: `org:${slug}`, org: slug, label: "Owner", href: `/org/${slug}` });
  }
  // Last, so an organization stays the default for admins who haven't picked yet.
  if (staff) out.push({ key: "platform", org: PLATFORM, label: "Admin", href: "/platform" });
  return out;
}

// The remembered context if the person still holds it, otherwise their first one.
export function pickContext(contexts: RoleContext[], remembered: string | undefined): RoleContext | null {
  return contexts.find((c) => c.key === remembered) ?? contexts[0] ?? null;
}
