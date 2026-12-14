// Text the coaches practicing at a gym: on one day, or every day of a week (Master Practice Schedule, Directors).
// The server finds the people from the gym and the dates; the phone's Messages app sends the text.
import type { Pool } from "pg";
import type { SessionUser } from "../auth/service";
import { hasArea } from "../org-admin";
import { zonedTime } from "../time";

export type PracticeCoach = { name: string; cell: string; teams: string[] };
type Result = { ok: true; people: PracticeCoach[] } | { ok: false; message: string };

const isoDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const startOf = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return zonedTime(y, m, d);
};

// Staff (Head Coach, Assistant, Manager) of every team with a practice booked at the gym from `from` through `to`
// (Eastern days, at most 7). One line per person (every account has a cell), with their teams.
export async function practiceCoaches(
  deps: { pool: Pick<Pool, "query"> },
  viewer: SessionUser,
  input: { gym: unknown; from: unknown; to: unknown },
): Promise<Result> {
  if (!hasArea(viewer, "practices")) return { ok: false, message: "Only a Director of Events can text practicing coaches." };
  const gym = typeof input.gym === "string" ? input.gym.trim().slice(0, 120) : "";
  const from = isoDay(input.from);
  const to = isoDay(input.to);
  if (!gym || !from || !to || to < from) return { ok: false, message: "Pick a gym and a day." };
  const start = startOf(from);
  const [y, m, d] = to.split("-").map(Number);
  const after = new Date(Date.UTC(y, m - 1, d + 1)); // the day after `to`
  const endDay = zonedTime(after.getUTCFullYear(), after.getUTCMonth() + 1, after.getUTCDate());
  if (endDay.getTime() - start.getTime() > 8 * 24 * 3600_000) return { ok: false, message: "Pick a day or one week." };
  const r = await deps.pool.query<PracticeCoach>(
    `select u.first_name || ' ' || u.last_name as name, u.cell,
            array_agg(distinct t.name order by t.name) as teams
       from slots sl
       join courts c on c.id = sl.court_id
       join gyms g on g.id = c.gym_id
       join teams t on t.id = sl.team_id
       join team_staff s on s.team_id = t.id and s.role in ('HeadCoach', 'AsstCoach', 'Manager')
       join users u on u.coach_id = s.coach_id and u.active
      where g.name = $1 and sl.starts_at >= $2 and sl.starts_at < $3
      group by u.coach_id, u.first_name, u.last_name, u.cell
      order by lower(u.last_name), lower(u.first_name)`,
    [gym, start, endDay],
  );
  return { ok: true, people: r.rows };
}
