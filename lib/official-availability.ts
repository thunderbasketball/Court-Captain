// Officials' availability (SPEC.md section 14, Officials): on their officials group's Home, a referee marks, for each
// upcoming Game Day, the hours they can work: All day, or single hours from 9 AM to 9 PM (each the hour starting then:
// 9 = 9–10 AM … 20 = 8–9 PM). Saved at once; by the official for themselves, or by the group's Admins and Officials
// Assigners for any of its officials (Nov 30); never while viewing as someone; only a referee on the group's list with a
// level. Who set it is kept. Checked here, on the server.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { managesOfficials, schedulesOfficials } from "./officials";
import { easternDate } from "./time";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };

export const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const;
export type DayAvailability = { date: string; allDay: boolean; hours: number[]; setAt: string | null; setBy?: string | null };

const isOfficial = async (q: Pick<Pool, "query">, coachId: string, org: string) =>
  !!(await q.query("select 1 from org_officials where org = $1 and coach_id = $2 and level is not null", [org, coachId])).rowCount;

// The upcoming Game Days (any current League's), each with what they've said (nothing yet: not all day, no hours).
export async function myAvailability(q: Pick<Pool, "query">, viewer: SessionUser, org: string, now: Date): Promise<DayAvailability[] | null> {
  if (!(await isOfficial(q, viewer.coachId, org))) return null;
  return daysOf(q, org, viewer.coachId, now);
}

// The group's staff (Admins and Directors of Officials): every official's upcoming Game Days, by official.
export async function officialsAvailability(q: Pick<Pool, "query">, viewer: SessionUser, org: string, now: Date): Promise<Record<string, DayAvailability[]> | null> {
  if (!(await schedulesOfficials(q, viewer, org))) return null; // Schedulers see it too (they assign by it)
  // One query: every official with a level × every upcoming League Game Day, with what was said.
  const r = await q.query<{ id: string; date: string; all_day: boolean | null; hours: number[] | null; set_at: Date | null; set_by: string | null }>(
    `select o.coach_id as id, g.day::text as date, a.all_day, a.hours, a.set_at, a.set_by
       from org_officials o cross join game_days g
       left join official_availability a on a.game_day_id = g.id and a.org = o.org and a.coach_id = o.coach_id
      where o.org = $1 and o.level is not null and g.day >= $2::date
        and exists (select 1 from program_game_days pg join scenic_programs p on p.id = pg.program_id where pg.game_day_id = g.id and p.kind = 'League')
      order by o.coach_id, g.day`,
    [org, easternDate(now)],
  );
  const out: Record<string, DayAvailability[]> = {};
  for (const x of r.rows)
    (out[x.id] ??= []).push({ date: x.date, allDay: !!x.all_day, hours: x.hours ?? [], setAt: x.set_at?.toISOString() ?? null, setBy: x.set_by });
  return out;
}

async function daysOf(q: Pick<Pool, "query">, org: string, coachId: string, now: Date): Promise<DayAvailability[]> {
  const r = await q.query<{ date: string; all_day: boolean | null; hours: number[] | null; set_at: Date | null; set_by: string | null }>(
    `select g.day::text as date, a.all_day, a.hours, a.set_at, a.set_by
       from game_days g left join official_availability a on a.game_day_id = g.id and a.org = $1 and a.coach_id = $2
      where g.day >= $3::date and exists (select 1 from program_game_days pg join scenic_programs p on p.id = pg.program_id
                                            where pg.game_day_id = g.id and p.kind = 'League')
      order by g.day`,
    [org, coachId, easternDate(now)],
  );
  return r.rows.map((x) => ({ date: x.date, allDay: !!x.all_day, hours: x.hours ?? [], setAt: x.set_at?.toISOString() ?? null, setBy: x.set_by }));
}

// Save one Game Day: All day (every hour), or the hours picked (none: not available that day).
// `coachId`: for another official (the group's Admins and Directors of Officials only); left out, for the viewer.
export async function setAvailability(
  deps: Deps,
  viewer: SessionUser,
  input: { org: unknown; date: unknown; allDay: unknown; hours: unknown; coachId?: unknown },
): Promise<Result> {
  const { org, date } = input;
  if (typeof org !== "string" || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, message: "Pick a Game Day." };
  const allDay = input.allDay === true;
  const hours = Array.isArray(input.hours) ? [...new Set(input.hours)] : null;
  if (!hours || !hours.every((h) => (HOURS as readonly unknown[]).includes(h))) return { ok: false, message: "Pick hours from 9 AM to 9 PM." };
  if (viewer.actingBy) return { ok: false, message: "View only: only the official sets their availability." };
  const forOther = typeof input.coachId === "string" && input.coachId !== viewer.coachId;
  if (input.coachId != null && typeof input.coachId !== "string") return { ok: false, message: "That official wasn't found." };
  const coachId = forOther ? (input.coachId as string) : viewer.coachId;
  if (forOther && !(await managesOfficials(deps.pool, viewer, org)))
    return { ok: false, message: "Only this group's Admins and Directors of Officials set an official's availability." };
  if (!(await isOfficial(deps.pool, coachId, org)))
    return { ok: false, message: forOther ? "That official isn't on this group's list." : "Only this group's officials set availability here." };
  if (date < easternDate(deps.now())) return { ok: false, message: "That Game Day has passed." };
  const day = await deps.pool.query<{ id: string }>(
    `select g.id::text from game_days g where g.day = $1::date
        and exists (select 1 from program_game_days pg join scenic_programs p on p.id = pg.program_id where pg.game_day_id = g.id and p.kind = 'League')`,
    [date],
  );
  if (!day.rows[0]) return { ok: false, message: "That isn't a Game Day." };
  await deps.pool.query(
    `insert into official_availability (org, coach_id, game_day_id, all_day, hours, set_at, set_by) values ($1, $2, $3, $4, $5::smallint[], $6, $7)
     on conflict (org, coach_id, game_day_id) do update set all_day = excluded.all_day, hours = excluded.hours, set_at = excluded.set_at, set_by = excluded.set_by`,
    [org, coachId, day.rows[0].id, allDay, allDay ? [...HOURS] : (hours as number[]).sort((a, b) => a - b), deps.now(), `${viewer.firstName} ${viewer.lastName}`],
  );
  return { ok: true };
}

// For whoever schedules the group's officials (call only after `officialsBoard` said yes): what each official said for
// these days, by official then date. Nothing said: not in the map.
export type GroupAvailability = Record<string, Record<string, { allDay: boolean; hours: number[] }>>;
export async function groupAvailability(q: Pick<Pool, "query">, org: string, dates: string[]): Promise<GroupAvailability> {
  if (!dates.length) return {};
  const r = await q.query<{ coach_id: string; date: string; all_day: boolean; hours: number[] }>(
    `select a.coach_id, g.day::text as date, a.all_day, a.hours
       from official_availability a join game_days g on g.id = a.game_day_id
      where a.org = $1 and g.day = any($2::date[])`,
    [org, dates],
  );
  const out: GroupAvailability = {};
  for (const x of r.rows) (out[x.coach_id] ??= {})[x.date] = { allDay: x.all_day, hours: x.hours ?? [] };
  return out;
}
