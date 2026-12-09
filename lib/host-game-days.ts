// Hosting sites (the League page's At a Glance, preview D; Earl, Dec 8): the organizations whose gyms host a League's
// games, for its 🏟️ Game Days card (the app's GameDaysCard, one per site this person runs).
import type { Queryable } from "./sql";

// The organizations whose gyms host this League's games and where this person is an Owner or Admin (the real person,
// never someone viewed with View as: the caller passes who to check).
export async function hostOrgsFor(q: Pick<Queryable, "query">, coachId: string, programId: string): Promise<string[]> {
  const r = await q.query<{ org: string }>(
    `select distinct gy.org from scenic_matchups m join gyms gy on m.court_key like 'o%' and gy.id::text = split_part(substr(m.court_key, 2), '-', 1)
      where m.program_id = $1 and acts_as($2, gy.org, 'Admin')
      order by gy.org`,
    [programId, coachId],
  );
  return r.rows.map((x) => x.org);
}
