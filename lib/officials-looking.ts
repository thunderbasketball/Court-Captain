import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { schedulesOfficials, type OfficialLevel } from "./officials";

// 📣 Looking for officials (Earl, Dec 31): on the Scheduler View, the officials to text about a Game Day's open spots —
// the group's active officials (not Recruits, not Inactive, with a cell) who aren't on a game that day and haven't said
// they can't work it, the ones who've worked the most of the group's games first (the card texts 20 at a time: the most
// games, or one Level's most). Null for anyone who doesn't assign the group's officials.
export type LookingOfficial = { id: string; name: string; cell: string; games: number; level: OfficialLevel | null };

export async function lookingForOfficials(
  deps: { pool: Pick<Pool, "query">; now: () => Date },
  viewer: SessionUser,
  org: string,
  day: string,
): Promise<LookingOfficial[] | null> {
  if (!(await schedulesOfficials(deps.pool, viewer, org))) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
  const r = await deps.pool.query<LookingOfficial>(
    `select u.coach_id as id, u.first_name || ' ' || u.last_name as name, u.cell, o.level,
            (select count(*) from game_officials x join officiated_games g on g.key = x.game_key and g.officials_org = x.officials_org
              where x.coach_id = u.coach_id and x.officials_org = $1 and g.starts_at < $3)::int as games
       from org_officials o join users u on u.coach_id = o.coach_id
      where o.org = $1 and u.active and o.inactive_at is null and o.level is distinct from 'Recruit'
        and coalesce(u.cell, '') <> ''
        and not exists (select 1 from game_officials x join officiated_games g on g.key = x.game_key and g.officials_org = x.officials_org
                         where x.coach_id = u.coach_id and x.officials_org = $1
                           and (g.starts_at at time zone 'America/New_York')::date = $2::date)
        and not exists (select 1 from official_availability a join game_days d on d.id = a.game_day_id
                         where a.org = $1 and a.coach_id = u.coach_id and d.day = $2::date
                           and not a.all_day and coalesce(cardinality(a.hours), 0) = 0)
      order by games desc, lower(u.last_name), lower(u.first_name)`,
    [org, day, deps.now()],
  );
  return r.rows;
}
