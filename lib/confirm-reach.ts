// How the app last reached each coach about confirming this week's games, and when it tries next (SPEC.md section 14;
// Earl, Dec 10): the games pop-up (in the app from 96 hours before the team's next game, once published), the last
// Confirm your schedule or schedule change email that went to them (the weekly emails' Sent log), and the next one.
import { COACHES_SQL } from "./coach-checkin";
import type { Queryable } from "./sql";
import { easternDate } from "./time";
import { nextConfirmEmail, type Kind } from "./weekly-emails";

type Q = Pick<Queryable, "query">;
export type TeamReach = { posted: Date | null; next: Date | null; emailsOn: boolean }; // posted: when the pop-up went (or goes) up

// `games`: the teams' published games this week. Teams by id; `emailed` by "<team id>|<email>".
export async function confirmReach(
  q: Q,
  games: readonly { team: string; matchup: string; at: Date }[],
  popupHours: number,
  now: Date,
): Promise<{ teams: Map<string, TeamReach>; emailed: Map<string, Date> }> {
  const teams = new Map<string, TeamReach>();
  const ids = [...new Set(games.map((g) => g.team))];
  if (!ids.length) return { teams, emailed: new Map() };
  const [info, on, seen, sends] = await Promise.all([
    q.query<{ matchup: string; team: string; program: string; day: string; published: Date | null }>(
      `select m.id::text as matchup, x.team::text, m.program_id::text as program, m.day::text,
              (select ps.published_at from scenic_published_schedules ps
                where ps.program_id = m.program_id and ps.day = m.day
                  and ps.level = (select g.level from scenic_registrations r join scenic_pools o on o.id = r.pool_id
                                    join scenic_grade_groups g on g.id = o.group_id where r.program_id = m.program_id and r.team_id = x.team)) as published
         from unnest($1::bigint[], $2::bigint[]) x (team, matchup) join scenic_matchups m on m.id = x.matchup`,
      [games.map((g) => g.team), games.map((g) => g.matchup)],
    ),
    q.query<{ program: string; kind: Kind; weekday: number; time: string }>(
      `select e.program_id::text as program, e.kind, e.weekday, to_char(e.send_at, 'HH24:MI') as time
         from program_weekly_emails e join scenic_programs p on p.id = e.program_id
        where e.enabled and e.kind in ('confirm-schedule', 'schedule-change') and p.ends_on >= $1::date`,
      [easternDate(now)],
    ),
    q.query<{ team: string }>(
      `with k as (${COACHES_SQL})
       select distinct x.team::text from unnest($1::bigint[], $2::bigint[]) x (team, matchup)
         join k on k.team = x.team join coach_game_seen g on g.coach_id = k.coach and g.matchup_id = x.matchup`,
      [games.map((g) => g.team), games.map((g) => g.matchup)],
    ),
    q.query<{ team: string; email: string; at: Date }>(
      `select t.id::text as team, lower(p.x ->> 'email') as email, max(s.sent_at) as at
         from program_weekly_email_sends s cross join lateral jsonb_array_elements(s.sent_to) p (x)
         join scenic_teams t on t.id = any($1::bigint[]) and p.x -> 'teams' ? t.name
         join scenic_registrations r on r.team_id = t.id and r.program_id = s.program_id
        where not s.test and s.error is null and s.sent_to is not null and s.kind in ('confirm-schedule', 'schedule-change')
        group by 1, 2`,
      [ids],
    ),
  ]);
  const of = new Map(info.rows.map((x) => [`${x.team}|${x.matchup}`, x]));
  const before = new Set(seen.rows.map((x) => x.team));
  for (const id of ids) {
    const left = games
      .filter((g) => g.team === id && g.at >= now)
      .flatMap((g) => {
        const x = of.get(`${id}|${g.matchup}`);
        return x ? [{ ...x, at: g.at }] : [];
      })
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    const programs = [...new Set(left.map((g) => g.program))];
    const next = programs.flatMap((p) => {
      const t = nextConfirmEmail(on.rows.filter((e) => e.program === p), left.filter((g) => g.program === p), before.has(id), now);
      return t ? [t.getTime()] : [];
    });
    teams.set(id, {
      posted: left.length ? new Date(Math.max(left[0].at.getTime() - popupHours * 3_600_000, left[0].published?.getTime() ?? 0)) : null,
      next: next.length ? new Date(Math.min(...next)) : null,
      emailsOn: on.rows.some((e) => e.kind === "confirm-schedule" && programs.includes(e.program)),
    });
  }
  return { teams, emailed: new Map(sends.rows.map((x) => [`${x.team}|${x.email}`, x.at])) };
}
