// Scenic City League games for teams (SPEC.md section 13, step 7): each matchup with its opponent and, once placed on
// the Scheduler's Grid, the gym, court and start time. Shown on the Scheduler's Teams tab and on each team's card.
import { suspensionMap, type GameSuspension } from "./suspensions";
import type { Queryable } from "./sql";
import { directionsUrl } from "./directions";
import { gradeLabel } from "./scenic-teams";
import { confirmedSides } from "./game-confirm-sides";
import { BALL_LINES } from "./gym-notes";

export type ScheduledGame = {
  id: string; // the matchup
  programId: string;
  program: string;
  date: string; // YYYY-MM-DD
  opponent: string; // "TBD" until it has one
  home: boolean; // this team is the home team
  opponentGroup: string; // "5th REC"
  gym: string | null; // where and when, once placed on the Grid
  court: string | null;
  address: string | null;
  map: string | null; // Directions (the Scheduler's pin, else the host's pin or Google place)
  starts: string | null; // "HH:MM" Eastern
  extra?: boolean; // an extra game for this team: it filled in for a TBD
  note: string[] | null; // the gym's note while it lasts (lib/gym-notes.ts)
  published: boolean; // its League's schedule is published (a Director of Events or a Scheduler did)
  // Published: whether each side's coaches confirmed it as it is now (lib/game-confirm; the checks beside team names).
  seen?: { us: boolean; them: boolean };
  suspended?: GameSuspension[]; // who's suspended for it (lib/suspensions), either team
  // Its result once entered (Earl, Dec 13: games show results): this team's score and the opponent's, or a forfeit
  // ("us": this team forfeited, "them": the opponent did).
  result?: { us: number; them: number } | { forfeit: "us" | "them" };
};

// Where a game slot is: a partner's court ("123"), or an organization's gym court ("o39-12") or whole gym ("o39-gym").
// Where a game is: its gym, court and address, and where Directions go (map_lat, map_lng, map_place): the Scheduler's own
// pin for that gym (scheduler_gym_pins, the program's organization), else the host's Directions pin, else the host's
// Google place. A gym the Scheduler typed in for an outside host has only the Scheduler's pin. gym_note: the gym's note
// on games today or later (lib/gym-notes.ts): who brings the basketballs (coaches, unless the gym says it provides them;
// always, so every game tells its coaches), then the gym's note while it lasts (1 or 2 bullet points); else null.
export const PLACE_SQL = `left join lateral (
    select g.name as gym, c.name as court, g.address,
           sp.pin_lat as map_lat, sp.pin_lng as map_lng, null::text as map_place,
           case when m.day >= (now() at time zone 'America/New_York')::date then array['${BALL_LINES.coaches}'] end as gym_note
      from partner_courts c join partner_gyms g on g.id = c.gym_id
      left join scheduler_gym_pins sp on sp.gym_key = 'p' || g.id
        and sp.org = (select sx.org from scenic_programs sx where sx.id = m.program_id)
     where m.court_key ~ '^[0-9]+$' and c.id = m.court_key::bigint
    union all
    select g.name, coalesce(c.name, 'Main'), coalesce(g.address, g.pin_address),
           coalesce(sp.pin_lat, g.pin_lat, g.lat), coalesce(sp.pin_lng, g.pin_lng, g.lng),
           case when sp.pin_lat is null and g.pin_lat is null then g.place_id end,
           case when m.day >= (now() at time zone 'America/New_York')::date then
             case when g.balls = 'gym' then array['${BALL_LINES.gym}'] else array['${BALL_LINES.coaches}'] end
               || coalesce((select n.bullets from gym_notes n where n.gym_id = g.id and n.expires_at > now()), '{}') end
      from gyms g
      left join courts c on c.id::text = split_part(substr(m.court_key, 2), '-', 2)
      left join scheduler_gym_pins sp on sp.gym_key = 'o' || g.id
        and sp.org = (select sx.org from scenic_programs sx where sx.id = m.program_id)
     where m.court_key like 'o%' and g.id = split_part(substr(m.court_key, 2), '-', 1)::bigint
  ) place on true`;

// Teams' matchups in Scenic City Leagues (scenic team ids), by date then time, with the opponent and, once placed on the
// Grid, the gym, court and start time. Callers check the viewer may see these teams.
export async function scheduledGames(q: Pick<Queryable, "query">, teamIds: string[]): Promise<Record<string, ScheduledGame[]>> {
  if (!teamIds.length) return {};
  const r = await q.query<
    Omit<ScheduledGame, "opponentGroup" | "map"> & {
      team: string;
      other: string | null;
      grade: number | null;
      level: string | null;
      map_lat: number | null;
      map_lng: number | null;
      map_place: string | null;
      score_us: number | null;
      score_them: number | null;
      forfeit: "us" | "them" | null;
    }
  >(
    `select x.me::text as team, x.other::text as other, m.id::text as id, p.id::text as "programId", p.name as program, m.day::text as date,
            coalesce(o.name, 'TBD') as opponent, coalesce(m.home_side, 'a') = x.side as home,
            gg.grade, gg.level, case when x.side = 'a' then m.score_a else m.score_b end as score_us,
            case when x.side = 'a' then m.score_b else m.score_a end as score_them,
            case when m.forfeit is null then null when m.forfeit = x.side then 'us' else 'them' end as forfeit, place.gym, place.court, place.address, place.map_lat, place.map_lng, place.map_place,
            place.gym_note as note, to_char(m.starts, 'HH24:MI') as starts,
            scenic_game_published(m.program_id, m.day, m.team_a) as published, coalesce(m.fill_team = x.me, false) as extra
       from scenic_matchups m
       cross join lateral (values (m.team_a, m.team_b, 'a'), (m.team_b, m.team_a, 'b')) x (me, other, side)
       join scenic_programs p on p.id = m.program_id
       left join scenic_teams o on o.id = x.other
       left join scenic_registrations r on r.program_id = m.program_id and r.team_id = x.other
       left join scenic_pools po on po.id = r.pool_id
       left join scenic_grade_groups gg on gg.id = po.group_id
       ${PLACE_SQL}
      where x.me = any($1::bigint[])
      order by m.day, m.starts nulls last, lower(coalesce(o.name, 'TBD'))`,
    [teamIds],
  );
  const [seen, out_] = await Promise.all([confirmedSides(q, r.rows.filter((g) => g.published).map((g) => g.id)), suspensionMap(q, r.rows.map((g) => g.id))]);
  const out: Record<string, ScheduledGame[]> = {};
  for (const { team, other, grade, level, map_lat, map_lng, map_place, score_us, score_them, forfeit, ...g } of r.rows)
    (out[team] ??= []).push({
      ...g,
      ...(forfeit ? { result: { forfeit } } : score_us !== null && score_them !== null ? { result: { us: score_us, them: score_them } } : {}),
      ...(g.published ? { seen: { us: seen.has(`${g.id}:${team}`), them: !!other && seen.has(`${g.id}:${other}`) } } : {}),
      ...(out_.has(g.id) ? { suspended: out_.get(g.id) } : {}),
      map: directionsUrl(map_lat, map_lng, map_place),
      opponentGroup: grade === null ? "" : `${gradeLabel(grade, grade)} ${level}`,
    });
  return out;
}
