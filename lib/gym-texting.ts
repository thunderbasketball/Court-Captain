// Text the Head Coaches playing at a gym on a Game Day (Scheduler View, Earl Dec 17). The server finds them from the
// gym's courts and that day's games; the phone's Messages app sends the text.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { COACHES_SQL } from "./coach-checkin";
import { dayGrid } from "./scenic-grid";
import { isScheduler } from "./scenic-programs";

export type GymCoach = { name: string; cell: string; teams: string[] };
type Result = { ok: true; gym: string; people: GymCoach[] } | { ok: false; message: string };

// Head Coaches of every team with a game on one of the gym's courts that day (Schedulers only). One line per
// person, with their teams.
export async function gymHeadCoaches(
  deps: { pool: Pool; now: () => Date },
  viewer: SessionUser,
  day: unknown,
  gymKey: unknown,
): Promise<Result> {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || typeof gymKey !== "string" || !/^[op]\d{1,18}$/.test(gymKey))
    return { ok: false, message: "Pick a gym." };
  if (!(await isScheduler(deps.pool, viewer))) return { ok: false, message: "Only a Scheduler can text coaches." };
  const grid = await dayGrid(deps, viewer, day);
  const gym = grid?.gyms.find((g) => g.key === gymKey);
  if (!gym) return { ok: false, message: "That gym isn't open that day." };
  const r = await deps.pool.query<GymCoach>(
    `with games as (
       select unnest(array[m.team_a, m.team_b]) as team from scenic_matchups m
        where m.day = $1::date and m.court_key = any($2::text[])
     ), heads as (${COACHES_SQL})
     select u.first_name || ' ' || u.last_name as name, u.cell,
            array_agg(distinct st.name order by st.name) as teams
       from games g
       join scenic_teams st on st.id = g.team
       join heads h on h.team = st.id and h.role = 'HeadCoach'
       join users u on u.coach_id = h.coach and u.active
      group by u.coach_id, u.first_name, u.last_name, u.cell
      order by lower(u.last_name), lower(u.first_name)`,
    [day, gym.courts.map((c) => c.id)],
  );
  return { ok: true, gym: gym.name, people: r.rows };
}
