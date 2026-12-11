// Which sides of games their teams' coaches have confirmed (lib/game-confirm), kept apart so the games lists
// (lib/scenic-games) can read it without a loop between the two.
import { CONFIRMERS_SQL } from "./coach-checkin";
import type { Queryable } from "./sql";

type Q = Pick<Queryable, "query">;

// What a game is, from one team's side (x: me, other, side): a change to any part asks its coaches again.
export const INFO = `concat_ws('|', m.day::text, coalesce(to_char(m.starts, 'HH24:MI'), '-'), coalesce(m.court_key, '-'),
                   coalesce(x.other::text, 'TBD'), (coalesce(m.home_side, 'a') = x.side)::text)`;

// Of these games, each side whose team has confirmed it as it is now (any of its coaches or its Team Manager tapped the ✓
// since it last changed): "<matchup>:<team>". For the checks beside team names (lib/game-confirm-tone).
export async function confirmedSides(q: Q, matchupIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(matchupIds.filter((x) => /^\d{1,18}$/.test(x)))];
  if (!ids.length) return new Set();
  const r = await q.query<{ key: string }>(
    `with x0 as (
       select m.id as matchup, x.me, ${INFO} as info
         from scenic_matchups m
         cross join lateral (values (m.team_a, m.team_b, 'a'), (m.team_b, m.team_a, 'b')) x (me, other, side)
        where m.id = any($1::bigint[]) and x.me is not null),
     k as (${CONFIRMERS_SQL})
     select x0.matchup::text || ':' || x0.me::text as key from x0
      where exists (select 1 from k join coach_game_seen g on g.coach_id = k.coach and g.matchup_id = x0.matchup and g.info = x0.info
                     where k.team = x0.me)`,
    [ids],
  );
  return new Set(r.rows.map((x) => x.key));
}
