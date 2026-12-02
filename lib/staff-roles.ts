// How an organization's staff roles are named and grouped (SPEC.md section 13): four Directors, each covering the staff
// roles under it. Each role is one or more of the areas a person holds (director_areas, lib/org-admin.ts AREAS); a
// Director holds every area of their group the organization offers. Plain data, safe in the browser.
//
//   Director of Support
//   Director of Programs   ── Registration · Development · Rosters · Uniforms
//   Director of Officials  ── Scheduler
//   Director of Events     ── Registration · Scheduler · Scorer · Gate Staff · Facilities
//   Director of Centers    (CourtCenters: an organization's Centers and their teams)

export type StaffRole = { key: string; name: string; areas: readonly string[] };
export type StaffGroup = { key: string; director: string; own: readonly string[]; roles: readonly StaffRole[] };

export const STAFF_GROUPS: readonly StaffGroup[] = [
  { key: "support", director: "Director of Support", own: ["support"], roles: [] },
  {
    key: "programs",
    director: "Director of Programs",
    own: [],
    roles: [
      { key: "players", name: "Registration", areas: ["players"] },
      { key: "practices", name: "Development", areas: ["practices"] },
      { key: "teams", name: "Rosters", areas: ["teams"] },
      { key: "uniforms", name: "Uniforms", areas: ["uniforms"] },
    ],
  },
  // The Director runs the officials list (levels, badges, availability) and assigns; a Scheduler only assigns games.
  { key: "officials", director: "Director of Officials", own: ["officials"], roles: [{ key: "assign", name: "Scheduler", areas: ["assign"] }] },
  {
    key: "events",
    director: "Director of Events",
    own: [],
    roles: [
      { key: "programs", name: "Registration", areas: ["programs"] },
      { key: "scheduling", name: "Scheduler", areas: ["scheduling"] },
      { key: "scores", name: "Scorer", areas: ["scores"] },
      { key: "gate", name: "Gate Staff", areas: ["gate"] },
      { key: "facilities", name: "Facilities", areas: ["facilities"] },
    ],
  },
  { key: "centers", director: "Director of Centers", own: ["centers"], roles: [] },
];

// Every area of a group (its own and its roles').
export const groupAreas = (g: StaffGroup): string[] => [...g.own, ...g.roles.flatMap((r) => r.areas)];

// The group an area belongs to, and its role there (none: the Director's own area).
export function placeOf(area: string): { group: StaffGroup; role: StaffRole | null } | null {
  for (const group of STAFF_GROUPS) {
    if (group.own.includes(area)) return { group, role: null };
    const role = group.roles.find((r) => r.areas.includes(area));
    if (role) return { group, role };
  }
  return null;
}

// A role's full name, e.g. "Scorer" or "Director of Support" (one of the Director's own areas).
export function areaTitle(area: string): string {
  const p = placeOf(area);
  return !p ? area : p.role ? p.role.name : p.group.director;
}

// The titles a person holds, from their areas, out of those the organization offers: a Director when they hold every
// area of the group it offers, else each staff role they hold ("Director of Events", "Scorer · Gate Staff").
export function staffTitles(held: readonly string[], offered: readonly string[]): string[] {
  const has = new Set(held);
  const out: string[] = [];
  for (const g of STAFF_GROUPS) {
    const here = groupAreas(g).filter((a) => offered.includes(a));
    if (!here.length || !here.some((a) => has.has(a))) continue;
    if (here.every((a) => has.has(a))) {
      out.push(g.director);
      continue;
    }
    if (g.own.some((a) => has.has(a))) out.push(g.director); // the Director's own part (e.g. the officials list)
    for (const r of g.roles) if (r.areas.some((a) => has.has(a))) out.push(r.name);
  }
  return out;
}
