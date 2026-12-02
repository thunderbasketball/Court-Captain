// Unused gyms (SPEC.md section 13, step 7): a Scheduler switches a gym off the Grid for one Game Day, when it has no
// games placed then; it's listed under Unused gyms (Scheduler View's lists, and below the Grid) to switch on again.
// Who did it, and when, is kept. Only how the Grid shows that day: the gym's hours stay as its host set them.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { dayGrid } from "./scenic-grid";
import { isScheduler, seesSchedule } from "./scenic-programs";
import { withTx, type Queryable } from "./sql";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;

export type UnusedGym = { key: string; by: string; at: string };

// A Game Day's unused gyms (those who see the schedule; empty for anyone else).
export async function unusedGyms(q: Pick<Queryable, "query">, viewer: SessionUser, day: string): Promise<UnusedGym[]> {
  if (!isDate(day) || !(await seesSchedule(q, viewer))) return [];
  const r = await q.query<{ key: string; by: string; at: Date }>(
    "select gym_key as key, set_by as by, set_at as at from scheduler_unused_gyms where day = $1::date order by gym_key",
    [day],
  );
  return r.rows.map((x) => ({ key: x.key, by: x.by, at: x.at.toISOString() }));
}

// Switch a gym off the Grid for a day (`unused` true) or back on. Schedulers only; a gym on that day's Grid; off only
// while none of its courts has a game placed that day.
export async function setGymUnused(deps: Deps, viewer: SessionUser, day: unknown, gymKey: unknown, unused: boolean): Promise<Result> {
  if (!isDate(day) || typeof gymKey !== "string" || !/^[op]\d{1,18}$/.test(gymKey)) return { ok: false, message: "Pick a gym." };
  if (viewer.actingBy || !(await isScheduler(deps.pool, viewer))) return { ok: false, message: "Only a Scheduler can do that." };
  if (!unused) {
    await deps.pool.query("delete from scheduler_unused_gyms where day = $1::date and gym_key = $2", [day, gymKey]);
    return { ok: true };
  }
  const grid = await dayGrid(deps, viewer, day);
  const gym = grid?.gyms.find((g) => g.key === gymKey);
  if (!gym) return { ok: false, message: "That gym isn't open that day." };
  return withTx(deps.pool, async (q) => {
    await q.query("select pg_advisory_xact_lock(hashtext('unused-gym:' || $1 || ':' || $2))", [day, gymKey]);
    const placed = await q.query("select 1 from scenic_matchups where day = $1::date and court_key = any($2::text[]) limit 1", [
      day,
      gym.courts.map((c) => c.id),
    ]);
    if (placed.rowCount) return { ok: false as const, message: `${gym.name} has games placed that day: unschedule them first.` };
    await q.query(
      `insert into scheduler_unused_gyms (day, gym_key, set_by, set_at) values ($1::date, $2, $3, $4)
       on conflict (day, gym_key) do update set set_by = excluded.set_by, set_at = excluded.set_at`,
      [day, gymKey, by(viewer), deps.now()],
    );
    return { ok: true as const };
  });
}
