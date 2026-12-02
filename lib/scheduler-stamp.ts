// The Scheduler's fingerprint (SPEC.md section 13): one short string that changes whenever anything its Matchups or Grid
// show changes (games, teams taken out or moved, publishing, court hours, bindings), in any current League from today on.
// The open Scheduler page asks for it every few seconds and refreshes itself when it changes (app/LiveRefresh.tsx), so a
// change made in another tab or by another Director shows without reloading. Only those who see the Scheduler.
import type { SessionUser } from "./auth/service";
import { seesSchedule } from "./scenic-programs";
import type { Queryable } from "./sql";
import { easternDate } from "./time";

export async function schedulerStamp(q: Pick<Queryable, "query">, viewer: SessionUser, now: Date): Promise<string | null> {
  if (!(await seesSchedule(q, viewer))) return null;
  const r = await q.query<{ stamp: string }>(
    `with p as (select id from scenic_programs where kind = 'League' and ends_on >= $1::date)
     select md5(concat_ws('|',
       (select string_agg(m::text, ',' order by m.id) from scenic_matchups m where m.program_id in (select id from p) and m.day >= $1::date),
       (select string_agg(x::text, ',' order by x::text) from scenic_team_off x where x.program_id in (select id from p)),
       (select string_agg(concat_ws(':', g.team_id, g.pool_id, g.removed_by, g.plays_in_at, g.bracket_by), ',' order by g.team_id::text, g.program_id)
          from scenic_registrations g where g.program_id in (select id from p)),
       (select string_agg(s::text, ',' order by s::text) from scenic_published_schedules s where s.program_id in (select id from p)),
       (select string_agg(h::text, ',' order by h::text) from court_hours h join game_days d on d.id = h.game_day_id where d.day >= $1::date),
       (select string_agg(b.binding_id || ':' || b.team_id, ',' order by b.binding_id, b.team_id) from scenic_binding_teams b),
       (select string_agg(u.day || ':' || u.gym_key, ',' order by u.day, u.gym_key) from scheduler_unused_gyms u where u.day >= $1::date)
     )) as stamp`,
    [easternDate(now)],
  );
  return r.rows[0]?.stamp ?? null;
}
