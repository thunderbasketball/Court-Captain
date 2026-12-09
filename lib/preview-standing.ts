// The League page preview's See it as (Earl, Dec 9): each organization where this person runs something, with only their
// highest role there (an Owner holds Admin and Director too, so Owner covers it all). The League itself (Scenic City):
// Owner, Admin or Director; any other organization (a hosting site): Owner or Admin (its gyms' Game Days need Admin).
import type { Queryable } from "./sql";

export type StaffRole = "owner" | "admin" | "director";
export type Standing = { slug: string; name: string; role: StaffRole };

const RANK: Record<string, number> = { Owner: 3, Admin: 2, Director: 1 };

// The League's organization first, then the others by name.
export async function staffStanding(
  q: Pick<Queryable, "query">,
  coachId: string,
  league: string,
): Promise<Standing[]> {
  const r = await q.query<{ org: string; name: string | null; role: string }>(
    `select x.org, o.name, x.role
       from org_roles x left join organizations o on o.slug = x.org
      where x.coach_id = $1 and x.role in ('Owner', 'Admin', 'Director')`,
    [coachId],
  );
  return highestPerOrg(r.rows, league);
}

export function highestPerOrg(
  rows: { org: string; name: string | null; role: string }[],
  league: string,
): Standing[] {
  const best = new Map<string, { name: string; rank: number }>();
  for (const x of rows) {
    const rank = RANK[x.role] ?? 0;
    if (!rank || (x.org !== league && rank < RANK.Admin)) continue;
    const had = best.get(x.org);
    if (!had || rank > had.rank)
      best.set(x.org, { name: x.name ?? x.org, rank });
  }
  const role = (rank: number): StaffRole =>
    rank === 3 ? "owner" : rank === 2 ? "admin" : "director";
  return [...best]
    .map(([slug, b]) => ({ slug, name: b.name, role: role(b.rank) }))
    .sort((a, b) =>
      a.slug === league
        ? -1
        : b.slug === league
          ? 1
          : a.name.localeCompare(b.name),
    );
}
