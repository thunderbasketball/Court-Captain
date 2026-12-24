// 👁 Visible to (the League page preview, for development; Earl, Dec 8): the actual people who can see each card, read
// from their roles. Only for the preview (its page and actions check who may open it); never shown to the public.
import type { Queryable } from "./sql";

// A person on a list: their login id (for 👁 View as; null where the viewer may not use it) and name.
export type Named = { id: string | null; name: string };
export type Who = { label: string; names: Named[] };

type Person = {
  id: string;
  name: string;
  owner: boolean;
  admin: boolean;
  director: boolean;
  areas: string[];
};

const NAME = "trim(u.first_name || ' ' || u.last_name)";

// An organization's Owners, Admins and Directors (with their areas), by last name.
export async function orgPeople(
  q: Pick<Queryable, "query">,
  org: string,
): Promise<Person[]> {
  const r = await q.query<Person>(
    `select u.coach_id as id, ${NAME} as name,
            bool_or(o.role = 'Owner') as owner, bool_or(o.role = 'Admin') as admin, bool_or(o.role = 'Director') as director,
            array(select a.area from active_director_areas a where a.coach_id = u.coach_id and a.org = $1) as areas
       from org_roles o join users u on u.coach_id = o.coach_id and u.active
      where o.org = $1 and o.role in ('Owner', 'Admin', 'Director')
      group by u.coach_id, u.first_name, u.last_name
      order by lower(u.last_name), lower(u.first_name)`,
    [org],
  );
  return r.rows;
}

// CourtCaptain staff: Owner-level access to every organization, in the background.
export async function platformStaff(
  q: Pick<Queryable, "query">,
): Promise<Named[]> {
  const r = await q.query<Named>(
    `select u.coach_id as id, ${NAME} as name from platform_admins p join users u on u.coach_id = p.coach_id order by lower(u.last_name), lower(u.first_name)`,
  );
  return r.rows;
}

// Every organization whose gyms host this League's games, with its name.
export async function leagueHosts(
  q: Pick<Queryable, "query">,
  programId: string,
): Promise<{ org: string; name: string }[]> {
  const r = await q.query<{ org: string; name: string }>(
    `select distinct gy.org, coalesce(o.name, gy.org) as name
       from scenic_matchups m join gyms gy on m.court_key like 'o%' and gy.id::text = split_part(substr(m.court_key, 2), '-', 1)
       left join organizations o on o.slug = gy.org
      where m.program_id = $1
      order by 2`,
    [programId],
  );
  return r.rows;
}

// A League team's coaches with a login (Thunder's team staff, an organization's team coaches, or its own coach/owner)
// and its players' parents the app recognizes (Thunder: their cell on the registration and their email verified).
export async function teamPeople(
  q: Pick<Queryable, "query">,
  teamId: string,
): Promise<{ coaches: Named[]; parents: Named[]; thunder: boolean }> {
  const r = await q.query<{ id: string; name: string; kind: string }>(
    `select distinct u.coach_id as id, ${NAME} as name, x.kind from (
       select s.coach_id, 'coach' as kind from scenic_teams t join team_staff s on s.team_id = t.thunder_team_id where t.id = $1
       union
       select c.coach_id, 'coach' from scenic_teams t join org_team_coaches c on c.team_id = t.org_team_id where t.id = $1
       union
       select unnest(array[t.coach_id, t.owner_coach_id]), 'coach' from scenic_teams t where t.id = $1 and t.org_team_id is null and t.thunder_team_id is null
       union
       select u.coach_id, 'parent' from scenic_teams t join team_players p on p.team_id = t.thunder_team_id
         join registrations g on g.registrant_id = p.registrant_id
         join users u on u.active and u.cell in (g.parent1_cell, g.parent2_cell)
        where t.id = $1 and u.email is not null and lower(trim(u.email)) = lower(trim(coalesce(u.verified_email, '')))
     ) x join users u on u.coach_id = x.coach_id and u.active
     order by 2`,
    [teamId],
  );
  const t = await q.query<{ thunder: boolean }>(
    "select thunder_team_id is not null as thunder from scenic_teams where id = $1",
    [teamId],
  );
  return {
    coaches: r.rows
      .filter((x) => x.kind === "coach")
      .map(({ id, name }) => ({ id, name })),
    parents: r.rows
      .filter((x) => x.kind === "parent")
      .map(({ id, name }) => ({ id, name })),
    thunder: !!t.rows[0]?.thunder,
  };
}

export const pick = (people: Person[], f: (p: Person) => boolean) =>
  people.filter(f).map((p) => ({ id: p.id, name: p.name }));

// 👁 View as only for the real person, never while viewing as someone, and never on themselves.
export const forViewer = (who: Who[], me: string, acting: boolean): Who[] =>
  who.map((w) => ({
    ...w,
    names: w.names.map((n) => ({
      ...n,
      id: acting || n.id === me ? null : n.id,
    })),
  }));

// Who sees each card of the preview, by name. Public cards: everyone, no list.
export async function previewVisibility(
  q: Pick<Queryable, "query">,
  org: string,
  programId: string,
): Promise<Record<string, Who[]>> {
  // One after another (few connections: the page builds much else at once; Supabase's pooler times out logins when
  // too many open together).
  const people = await orgPeople(q, org);
  const staff = await platformStaff(q);
  const hosts = await leagueHosts(q, programId);
  const owners = pick(people, (p) => p.owner);
  const admins = pick(people, (p) => p.admin && !p.owner);
  const area = (a: string) =>
    pick(
      people,
      (p) => p.director && !p.admin && !p.owner && p.areas.includes(a),
    );
  const others = hosts.filter((h) => h.org !== org);
  // Every hosting site's Owners and Admins in one query.
  const r = await q.query<Named & { org: string }>(
    `select distinct o.org, u.coach_id as id, ${NAME} as name, lower(u.last_name), lower(u.first_name)
       from org_roles o join users u on u.coach_id = o.coach_id and u.active
      where o.org = any($1::text[]) and o.role in ('Owner', 'Admin')
      order by lower(u.last_name), lower(u.first_name)`,
    [others.map((h) => h.org)],
  );
  const hostAdmins: Who[] = others.map((h) => ({
    label: `${h.name} Owners and Admins (hosting site)`,
    names: r.rows
      .filter((x) => x.org === h.org)
      .map(({ id, name }) => ({ id, name })),
  }));
  const league: Who[] = [
    { label: "Owners", names: owners },
    { label: "Admins", names: admins },
    { label: "CourtCaptain staff", names: staff },
  ];
  return {
    teams: league,
    // A hosting site's Owners and Admins: their gyms' Game Days here, with their organization picked in See it as (Dec 9).
    gameDays: [...league, ...hostAdmins],
    owner: [
      { label: "Owners", names: owners },
      { label: "CourtCaptain staff", names: staff },
    ],
    admin: league,
    // See it as Director (Earl, Dec 9): a Director of the League who isn't its Owner or Admin; each sees their areas' cards.
    director: [
      {
        label: "Directors (each: the Manage cards of their areas)",
        names: [
          ...new Map(
            [
              "programs",
              "scheduling",
              "facilities",
              "teams",
              "officials",
              "scores",
              "gate",
            ]
              .flatMap((k) => area(k))
              .map((n) => [n.id, n]),
          ).values(),
        ],
      },
    ],
    reports: [
      ...league,
      {
        label: "Directors with Programs (Game Day Report)",
        names: area("programs"),
      },
    ],
    programs: [
      ...league,
      {
        label: "Directors with Scheduling (its Scheduler parts)",
        names: area("scheduling"),
      },
    ],
    facilities: [
      ...league,
      { label: "Directors with Facilities", names: area("facilities") },
    ],
    scheduler: [
      ...league,
      { label: "Directors with Scheduling", names: area("scheduling") },
    ],
    manageTeams: [
      ...league,
      { label: "Directors with Teams", names: area("teams") },
    ],
    members: [
      ...league,
      {
        label: "Directors with Teams or Programs (Coaches)",
        names: [
          ...new Map(
            [...area("teams"), ...area("programs")].map((n) => [n.id, n]),
          ).values(),
        ],
      },
      {
        label: "Directors with Officials (Officials)",
        names: area("officials"),
      },
    ],
    financials: [
      { label: "Owners", names: owners },
      { label: "CourtCaptain staff", names: staff },
    ],
  };
}

// 👤 A person's roles (the League page preview's name, tapped open; for troubleshooting): CourtCaptain staff, then each
// organization's roles (a Director's areas beside it), by organization name.
export async function rolesHeld(
  q: Pick<Queryable, "query">,
  coachId: string,
): Promise<{ label: string; slug: string | null; items: { name: string; role: string }[] }[]> {
  const staff = await q.query<{ role: string }>(
    "select role from platform_admins where coach_id = $1",
    [coachId],
  );
  const r = await q.query<{ slug: string; org: string; roles: string[]; areas: string[] }>(
    `select x.org as slug, coalesce(o.name, x.org) as org, x.roles,
            array(select a.area from active_director_areas a where a.coach_id = $1 and a.org = x.org order by 1) as areas
       from (select org, array_agg(role order by array_position(array['Owner','Admin','Director','Coach','Family','Partner','Solo','Request'], role)) as roles
               from org_roles where coach_id = $1 group by org) x
       left join organizations o on o.slug = x.org
      order by 1`,
    [coachId],
  );
  // Owner holds Admin and Director too (the app grants all three; Admin holds Director): only the highest shows.
  const shown = (roles: string[]) =>
    roles.filter(
      (x) =>
        !(x === "Admin" && roles.includes("Owner")) &&
        !(
          x === "Director" &&
          (roles.includes("Owner") || roles.includes("Admin"))
        ),
    );
  const name = (role: string, areas: string[]) =>
    role === "Director" && areas.length
      ? `Director (${areas.join(", ")})`
      : role === "Request"
        ? "Asked to join"
        : role;
  return [
    // CourtCaptain staff (Earl, Dec 20): just their role there (Owner), opened from CourtCaptain's own page; the Owner
    // roles they hold in the background elsewhere never show.
    ...staff.rows.map((s) => ({
      label: "CourtCaptain",
      slug: null,
      items: [{ name: s.role, role: s.role }],
    })),
    ...r.rows.map((x) => ({
      label: x.org,
      slug: x.slug,
      items: shown(x.roles).map((role) => ({ name: name(role, x.areas), role })),
    })),
  ];
}

// 👁 Visible to on an organization's Home cards in the new view (Earl, Dec 24: names, to get the roles right), by
// `org-<card>`. 💳 Fee payments: its Owners (they also Refund), Admins and Directors with Rosters (the Teams area), and
// CourtCaptain staff. Any other card: the organization's role holders, each Director with their areas (the card's
// own rules, checked on the server, decide which of them see it).
export async function orgCardVisibility(q: Pick<Queryable, "query">, org: string, areaName: (key: string) => string): Promise<Record<string, Who[]>> {
  const people = await orgPeople(q, org);
  const staff = await platformStaff(q);
  const owners = pick(people, (p) => p.owner);
  const admins = pick(people, (p) => p.admin && !p.owner);
  const directors = people.filter((p) => p.director && !p.admin && !p.owner);
  const byArea = new Map<string, Named[]>();
  for (const p of directors)
    for (const a of p.areas.length ? p.areas : ["(no areas)"]) {
      const label = a === "(no areas)" ? "no areas" : areaName(a);
      byArea.set(label, [...(byArea.get(label) ?? []), { id: p.id, name: p.name }]);
    }
  const everyone: Who[] = [
    { label: "Owners", names: owners },
    { label: "Admins", names: admins },
    ...[...byArea].sort(([a], [b]) => a.localeCompare(b)).map(([label, names]) => ({ label: `Directors with ${label}`, names })),
    { label: "CourtCaptain staff", names: staff },
  ];
  return {
    "org-*": everyone,
    "org-fee-payments": [
      { label: "Owners (see it and Refund)", names: owners },
      { label: "Admins (see it)", names: admins },
      { label: `Directors with ${areaName("teams")} (see it; Cash, Check, Waive)`, names: pick(directors, (p) => p.areas.includes("teams")) },
      { label: "CourtCaptain staff (as Owners)", names: staff },
    ],
  };
}
