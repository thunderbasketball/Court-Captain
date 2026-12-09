// An organization's Game Days card (SPEC.md section 14): each coming Game Day of the Leagues it plays in or hosts for, with the
// games at its gyms and its own teams' games (published ones; the rest are counted), the gyms to print scoresheets for, and the
// Leagues' rules. For its Owners, Admins and Directors of Programs or Events (the caller checks).
import { PLACE_SQL } from "./scenic-games";
import { gradeLabel, gradeRange } from "./scenic-teams";
import type { Queryable } from "./sql";
import { easternDate } from "./time";

export type DayGame = {
  id: string;
  starts: string | null;
  gym: string | null;
  court: string | null;
  home: string;
  away: string;
  homeId: string | null; // the League teams (null: TBD), for the confirm checks
  awayId: string | null;
  day: string;
  group: string; // "3rd Boys REC"
  division: string; // its League division: "Boys 2nd–3rd"
  gender: string;
  grade: number;
  low: number; // the division's lowest grade (to sort divisions)
  note?: string[] | null; // the gym's note while it lasts (lib/gym-notes.ts)
  score?: string | null; // once final, away first as the rows read ("15–18", "Forfeit")
};
export type GameDay = {
  day: string;
  leagues: string[]; // the Leagues playing that day
  gyms: { key: string; name: string; games: number }[]; // its gyms with games placed (scoresheets)
  atGyms: DayGame[]; // published games at its gyms, by time
  ours: DayGame[]; // its teams' published games, by grade then time
  waiting: number; // its teams' or its gyms' games not published yet
  played: boolean; // before today: the most recent Game Day, kept a week (past: true) to fix scores and see technicals
};
// rules: its PDF's name; url: its rules link (a Google Doc); page: its rules page in the app (/rules/<id>, with a search).
// league: the organization runs these Leagues (Scenic City): every game of theirs counts, at every gym.
export type OrgGameDays = { leagues: { id: string; name: string; rules: string | null; url: string | null; page: boolean }[]; days: GameDay[]; league: boolean };

// Null when it has no teams in a League and hosts no games. The organization that runs Leagues (Scenic City) sees all of
// their games, at every gym.
// past: also the most recent Game Day played in the last 7 days (the Game Days card and its print pages).
export const PLAYED_DAYS = 7;
export async function orgGameDays(q: Pick<Queryable, "query">, org: string, now: Date, past = false): Promise<OrgGameDays | null> {
  const today = easternDate(now);
  const from = past ? new Date(Date.parse(`${today}T12:00:00Z`) - PLAYED_DAYS * 86_400_000).toISOString().slice(0, 10) : today;
  const league = !!(await q.query("select 1 from scenic_programs where org = $1 and kind = 'League' and ends_on >= $2::date limit 1", [org, today])).rowCount;
  const mine = org === "thunder" ? "st.thunder_team_id is not null" : "st.org_team_id in (select id from org_teams where org = $2)";
  const r = await q.query<{
    id: string; program: string; program_id: string; day: string; starts: string | null; gym: string | null; court: string | null; gym_note: string[] | null;
    gym_key: string | null; at_ours: boolean; a_ours: boolean; b_ours: boolean; a: string; b: string | null; a_id: string; b_id: string | null; home_side: string | null;
    grade: number; gender: string; level: string; published: boolean; low: number; high: number;
    score_a: number | null; score_b: number | null; forfeit: string | null;
  }>(
    `select m.id::text, p.name as program, p.id::text as program_id, m.day::text as day, to_char(m.starts, 'HH24:MI') as starts, place.gym, place.court, place.gym_note,
            case when m.court_key like 'o%' then 'o' || split_part(substr(m.court_key, 2), '-', 1) end as gym_key,
            ($3 and p.org = $2) or exists (select 1 from gyms g where m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1) and g.org = $2) as at_ours,
            ($3 and p.org = $2) or exists (select 1 from scenic_teams st where st.id = m.team_a and ${mine}) as a_ours,
            ($3 and p.org = $2) or exists (select 1 from scenic_teams st where st.id = m.team_b and ${mine}) as b_ours,
            ta.name as a, tb.name as b, m.team_a::text as a_id, m.team_b::text as b_id, m.home_side, g.grade, d.gender, g.level, scenic_game_published(m.program_id, m.day, m.team_a) as published,
            d.grade_low as low, d.grade_high as high, m.score_a, m.score_b, m.forfeit
       from scenic_matchups m join scenic_programs p on p.id = m.program_id and p.kind = 'League'
       join scenic_teams ta on ta.id = m.team_a left join scenic_teams tb on tb.id = m.team_b
       join scenic_registrations r on r.program_id = m.program_id and r.team_id = m.team_a
       join scenic_pools po on po.id = r.pool_id join scenic_grade_groups g on g.id = po.group_id join scenic_divisions d on d.id = g.division_id
       ${PLACE_SQL}
      where m.day >= $1::date and ta.name not like '%(DEV)' and coalesce(tb.name, '') not like '%(DEV)'
        and (($3 and p.org = $2) or exists (select 1 from gyms g where m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1) and g.org = $2)
             or exists (select 1 from scenic_teams st where st.id in (m.team_a, m.team_b) and ${mine}))
      order by m.day, m.starts nulls last, lower(place.gym), lower(ta.name)`,
    [from, org, league],
  );
  // Its Leagues: the ones its teams are registered in (not ended), and the ones with games at its gyms.
  const leagues = await q.query<{ id: string; name: string; rules: string | null; url: string | null; page: boolean; day: string | null }>(
    `select p.id::text, p.name, case when p.rules is not null then coalesce(p.rules_name, 'Rules.pdf') end as rules, p.rules_url as url,
            p.rules_md is not null as page, gd.day::text as day
       from scenic_programs p left join program_game_days pg on pg.program_id = p.id and pg.kind = 'game'
       left join game_days gd on gd.id = pg.game_day_id and gd.day >= $4::date
      where p.kind = 'League' and p.ends_on >= $1::date
        and (($3 and p.org = $2) or exists (select 1 from scenic_registrations rg join scenic_teams st on st.id = rg.team_id where rg.program_id = p.id and rg.removed_by is null and ${mine})
             or exists (select 1 from scenic_matchups m join gyms g on m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)
                         where m.program_id = p.id and g.org = $2))
      order by p.starts_on, lower(p.name), gd.day`,
    [today, org, league, from],
  );
  if (!leagues.rows.length) return null;
  const relevant = r.rows;
  const game = (m: (typeof r.rows)[number]): DayGame => {
    const aHome = (m.home_side ?? "a") === "a";
    const b = m.b ?? "TBD";
    return {
      id: m.id,
      starts: m.starts,
      gym: m.gym,
      court: m.court,
      home: aHome ? m.a : b,
      away: aHome ? b : m.a,
      homeId: aHome ? m.a_id : m.b_id,
      awayId: aHome ? m.b_id : m.a_id,
      day: m.day,
      group: `${gradeLabel(m.grade, m.grade)} ${m.gender} ${m.level}`,
      division: `${m.gender} ${gradeRange(m.low, m.high)}`,
      gender: m.gender,
      grade: m.grade,
      low: m.low,
      note: m.gym_note,
      score: m.forfeit ? "Forfeit" : m.score_a !== null && m.score_b !== null ? (aHome ? `${m.score_b}–${m.score_a}` : `${m.score_a}–${m.score_b}`) : null,
    };
  };
  // The coming Game Days, and (past) the latest one before today with games of ours.
  const all = [...new Set(leagues.rows.flatMap((l) => (l.day ? [l.day] : [])))].sort();
  const lastPlayed = all.filter((x) => x < today && relevant.some((m) => m.day === x && m.published)).at(-1);
  const dates = all.filter((x) => x >= today || x === lastPlayed);
  const days: GameDay[] = dates.map((day) => {
    const list = relevant.filter((m) => m.day === day);
    const gyms = new Map<string, { key: string; name: string; games: number }>();
    for (const m of list) if (m.at_ours && m.gym_key) gyms.set(m.gym_key, { key: m.gym_key, name: m.gym ?? "Gym", games: (gyms.get(m.gym_key)?.games ?? 0) + 1 });
    const rank = (g: string) => ["Coed", "Boys", "Girls"].indexOf(g);
    return {
      day,
      leagues: [...new Set(leagues.rows.filter((l) => l.day === day).map((l) => l.name))],
      gyms: [...gyms.values()],
      atGyms: list.filter((m) => m.at_ours && m.published).map(game),
      ours: list
        .filter((m) => (m.a_ours || m.b_ours) && m.published)
        .map(game)
        .sort((x, y) => rank(x.gender) - rank(y.gender) || x.grade - y.grade || (x.starts ?? "99").localeCompare(y.starts ?? "99")),
      waiting: list.filter((m) => !m.published).length,
      played: day < today,
    };
  });
  const seen = new Map<string, OrgGameDays["leagues"][number]>();
  for (const l of leagues.rows) seen.set(l.id, { id: l.id, name: l.name, rules: l.rules, url: l.url, page: l.page });
  return { leagues: [...seen.values()], days, league };
}
