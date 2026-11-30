// Officials' availability (SPEC.md section 14, Officials): on their officials group's Home, a referee marks, for each
// upcoming Game Day, the hours they can work: All day, or single hours from 9 AM to 9 PM (each the hour starting then:
// 9 = 9–10 AM … 20 = 8–9 PM). Saved at once; only for themselves (never while someone views as them); only a referee on
// the group's list with a level. Checked here, on the server.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { easternDate } from "./time";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };

export const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const;
export type DayAvailability = { date: string; allDay: boolean; hours: number[]; setAt: string | null };

const isOfficial = async (q: Pick<Pool, "query">, coachId: string, org: string) =>
  !!(await q.query("select 1 from org_officials where org = $1 and coach_id = $2 and level is not null", [org, coachId])).rowCount;

// The upcoming Game Days (any current League's), each with what they've said (nothing yet: not all day, no hours).
export async function myAvailability(q: Pick<Pool, "query">, viewer: SessionUser, org: string, now: Date): Promise<DayAvailability[] | null> {
  if (!(await isOfficial(q, viewer.coachId, org))) return null;
  const r = await q.query<{ date: string; all_day: boolean | null; hours: number[] | null; set_at: Date | null }>(
    `select g.day::text as date, a.all_day, a.hours, a.set_at
       from game_days g left join official_availability a on a.game_day_id = g.id and a.org = $1 and a.coach_id = $2
      where g.day >= $3::date and exists (select 1 from program_game_days pg join scenic_programs p on p.id = pg.program_id
                                            where pg.game_day_id = g.id and p.kind = 'League')
      order by g.day`,
    [org, viewer.coachId, easternDate(now)],
  );
  return r.rows.map((x) => ({ date: x.date, allDay: !!x.all_day, hours: x.hours ?? [], setAt: x.set_at?.toISOString() ?? null }));
}

// Save one Game Day: All day (every hour), or the hours picked (none: not available that day).
export async function setAvailability(deps: Deps, viewer: SessionUser, input: { org: unknown; date: unknown; allDay: unknown; hours: unknown }): Promise<Result> {
  const { org, date } = input;
  if (typeof org !== "string" || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, message: "Pick a Game Day." };
  const allDay = input.allDay === true;
  const hours = Array.isArray(input.hours) ? [...new Set(input.hours)] : null;
  if (!hours || !hours.every((h) => (HOURS as readonly unknown[]).includes(h))) return { ok: false, message: "Pick hours from 9 AM to 9 PM." };
  if (viewer.actingBy) return { ok: false, message: "View only: only the official sets their availability." };
  if (!(await isOfficial(deps.pool, viewer.coachId, org))) return { ok: false, message: "Only this group's officials set availability here." };
  if (date < easternDate(deps.now())) return { ok: false, message: "That Game Day has passed." };
  const day = await deps.pool.query<{ id: string }>(
    `select g.id::text from game_days g where g.day = $1::date
        and exists (select 1 from program_game_days pg join scenic_programs p on p.id = pg.program_id where pg.game_day_id = g.id and p.kind = 'League')`,
    [date],
  );
  if (!day.rows[0]) return { ok: false, message: "That isn't a Game Day." };
  await deps.pool.query(
    `insert into official_availability (org, coach_id, game_day_id, all_day, hours, set_at) values ($1, $2, $3, $4, $5::smallint[], $6)
     on conflict (org, coach_id, game_day_id) do update set all_day = excluded.all_day, hours = excluded.hours, set_at = excluded.set_at`,
    [org, viewer.coachId, day.rows[0].id, allDay, allDay ? [...HOURS] : (hours as number[]).sort((a, b) => a - b), deps.now()],
  );
  return { ok: true };
}
