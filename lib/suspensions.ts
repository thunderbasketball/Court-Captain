// Suspensions (SPEC.md section 13; Earl, Dec 6) from ejections noted with scores (lib/game-incidents.ts): who sits out
// which games, and the line shown for each on scoresheets and schedules (Game Days, officials', coaches' week).
// Kept apart from lib/game-incidents so schedules (lib/scenic-games) can use it without a loop through lib/scores.
import { COACHES_SQL } from "./coach-checkin";
import type { Queryable } from "./sql";

type Q = Pick<Queryable, "query">;
const ordinalN = (n: number) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

// Who sits out these games (Earl, Dec 6: noted on the scoresheet, Game Days, the officials' and coaches' schedules), under
// the League's rules. A 1st ejection: the team's next game after it (by day, then start). A 2nd or later: the League's next
// 3 Game Days after the ejection's (its Game Days, or days it has games), whether or not the team plays each one; a player
// misses that team's games on them, a coach every game of any team they coach in that League. Counted as soon as it's
// reported (removed ones, settled after a rejection, count for nothing). teamId: the team in that game the person is with.
export type Suspension = { matchupId: string; teamId: string; team: string; who: "player" | "coach"; name: string; nth: number; ejectedOn: string; until: string | null };
export async function suspensionsFor(q: Q, matchupIds: string[]): Promise<Suspension[]> {
  if (!matchupIds.length) return [];
  const r = await q.query<{ game: string; team_id: string; team: string; who: "player" | "coach"; person_name: string; nth: number; ejected_on: string; until: string | null }>(
    `with k as (${COACHES_SQL}),
     ej as (
       select i.team_id, i.who, i.person_key, i.person_name, m.id as mid, m.program_id, m.day, m.starts,
              case when i.who = 'coach' then substr(i.person_key, 2) end as coach,
              row_number() over (partition by m.program_id, i.person_key order by m.day, m.starts nulls last, i.noted_at, i.id)::int as nth
         from game_incidents i join scenic_matchups m on m.id = i.matchup_id
        where i.kind = 'ejection' and i.person_key is not null and i.who in ('player', 'coach') and i.settled is distinct from 'removed'),
     ej3 as (
       select ej.*, array(
                select d from (
                  select gd.day as d from program_game_days pg join game_days gd on gd.id = pg.game_day_id
                   where pg.program_id = ej.program_id and pg.kind = 'game' and gd.day > ej.day
                  union select n.day from scenic_matchups n where n.program_id = ej.program_id and n.day > ej.day) x
                order by d limit 3) as days
         from ej),
     g as (select id, program_id, day, team_a, team_b from scenic_matchups where id = any($1::bigint[]) and team_b is not null)
     select distinct on (g.id, e.person_key) g.id::text as game, e.who, e.person_name, e.nth, e.day::text as ejected_on,
            case when e.nth >= 2 then e.days[array_upper(e.days, 1)]::text end as until,
            tt.id::text as team_id, tt.name as team
       from g join ej3 e on e.program_id = g.program_id
       join scenic_teams tt on tt.id = (case when e.team_id in (g.team_a, g.team_b) then e.team_id
                  else (select k.team from k where k.coach = e.coach and k.team in (g.team_a, g.team_b) order by k.team limit 1) end)
      where (e.nth >= 2 and g.day = any(e.days)
              and (e.team_id in (g.team_a, g.team_b)
                   or (e.who = 'coach' and exists (select 1 from k where k.coach = e.coach and k.team in (g.team_a, g.team_b)))))
         or (e.nth = 1 and e.team_id in (g.team_a, g.team_b) and g.id = (
              select n.id from scenic_matchups n
               where n.program_id = e.program_id and e.team_id in (n.team_a, n.team_b) and n.id <> e.mid and n.team_b is not null
                 and (n.day, coalesce(n.starts, time '23:59')) > (e.day, coalesce(e.starts, time '23:59'))
               order by n.day, n.starts nulls last, n.id limit 1))
      order by g.id, e.person_key, e.nth desc`,
    [matchupIds],
  );
  return r.rows.map((x) => ({ matchupId: x.game, teamId: x.team_id, team: x.team, who: x.who, name: x.person_name, nth: x.nth, ejectedOn: x.ejected_on, until: x.until }));
}

const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
// A coach's name without the role it was noted with ("Sam Lee (Head Coach)"): they may be on another of their teams.
export const personName = (s: { who: string; name: string }) => (s.who === "coach" ? s.name.replace(/ \((Head|Asst) Coach\)$/, "") : s.name);

// Pure: the line printed for one (scoresheet, schedules).
export function suspensionLine(s: { who: "player" | "coach"; name: string; nth: number; ejectedOn: string; until?: string | null }): string {
  const who = personName(s);
  if (s.nth === 1)
    return `SUSPENDED: ${who}${s.who === "coach" ? " (coach)" : ""}. 1st ejection (${short(s.ejectedOn)}): sits out this game. ${s.who === "coach" ? "May attend in the stands, not on the bench." : "May sit on the bench, not dressed out."}`;
  return `SUSPENDED: ${who}${s.who === "coach" ? " (coach)" : ""}. ${ordinalN(s.nth)} ejection (${short(s.ejectedOn)}): out for 3 Game Days${s.until ? ` (through ${short(s.until)})` : ""}, OUT of the gym${s.who === "coach" ? ", all their teams" : ""}.`;
}

// Each game's suspensions as printed lines, by game id (League games only; other ids are ignored). For schedules.
export type GameSuspension = { teamId: string; team: string; line: string };
export async function suspensionMap(q: Q, matchupIds: string[]): Promise<Map<string, GameSuspension[]>> {
  const out = new Map<string, GameSuspension[]>();
  const ids = matchupIds.filter((x) => /^\d{1,18}$/.test(x));
  for (const x of await suspensionsFor(q, ids)) out.set(x.matchupId, [...(out.get(x.matchupId) ?? []), { teamId: x.teamId, team: x.team, line: suspensionLine(x) }]);
  return out;
}
