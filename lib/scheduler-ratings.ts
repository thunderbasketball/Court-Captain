// 🦓 The Scheduler's ratings pop-up (Earl, Jan 1): Saturday to Tuesday, the officiating ratings of the last Game Day,
// each official who worked it with their average that day and this Season, lowest first, and a flag to help judge who
// needs work and who needs help. Coaches rate a game's whole crew (lib/official-ratings.ts); each official gets the
// rating of every game they worked. Who rated is never shown. Only a Scheduler themselves (not an Owner or CourtCaptain
// staff, who see it when they View as the Scheduler).
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { schedulesOfficials } from "./officials";
import { orgHasOwnArea } from "./org-admin";
import { RATINGS_FROM } from "./official-ratings";
import { easternDate } from "./time";

type Deps = { pool: Pick<Pool, "query">; now: () => Date };

export type Flag = "help" | "watch" | "good" | "few" | null;
export type RatedOfficial = {
  id: string;
  name: string;
  day: { average: number; count: number }; // the last Game Day
  season: { average: number; count: number }; // since ratings began
  flag: Flag;
};
export type RatingsWeek = {
  org: string;
  orgName: string;
  date: string; // the last Game Day with ratings, "YYYY-MM-DD"
  games: number; // games rated that day
  ratings: number;
  average: number | null;
  officials: RatedOfficial[]; // lowest day average first
};

// Saturday, Sunday, Monday and Tuesday (Eastern "YYYY-MM-DD"); Wednesday to Friday is the next Game Day's pop-up.
export function ratingsDay(today: string): boolean {
  const wd = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))).getUTCDay();
  return wd === 6 || wd <= 2;
}

// Fewer than 3 rated games: too few to judge. Season average under 3: needs help. Down half a point or more on the day
// from their Season: watch. Season 4 or better: doing well.
export function flagOf(season: { average: number; count: number }, day: { average: number; count: number }): Flag {
  if (season.count < 3) return "few";
  if (season.average < 3) return "help";
  if (day.average <= season.average - 0.5) return "watch";
  if (season.average >= 4) return "good";
  return null;
}

export async function schedulerRatings(deps: Deps, viewer: SessionUser): Promise<RatingsWeek[]> {
  const today = easternDate(deps.now());
  if (!ratingsDay(today)) return [];
  const orgs = await deps.pool.query<{ org: string; name: string }>(
    `select distinct r.org, o.name from org_roles r join organizations o on o.slug = r.org where r.coach_id = $1 order by o.name`,
    [viewer.coachId],
  );
  const out: RatingsWeek[] = [];
  for (const o of orgs.rows) {
    if (!(await schedulesOfficials(deps.pool, viewer, o.org))) continue;
    if (!(await orgHasOwnArea(deps.pool, viewer.coachId, o.org, "assign"))) continue;
    // This group's officials' ratings since they began: one row per official per rated game.
    const r = await deps.pool.query<{ id: string; name: string; day: string; matchup: string; rating: number }>(
      `select u.coach_id as id, trim(u.first_name || ' ' || u.last_name) as name, m.day::text as day, m.id::text as matchup, r.rating
         from official_ratings r
         join scenic_matchups m on m.id = r.matchup_id
         cross join unnest(r.officials) x (coach_id)
         join org_officials f on f.org = $1 and f.coach_id = x.coach_id
         join users u on u.coach_id = x.coach_id
        where m.day >= $2::date and m.day <= $3::date`,
      [o.org, RATINGS_FROM, today],
    );
    if (!r.rows.length) continue;
    const date = r.rows.reduce((a, x) => (x.day > a ? x.day : a), "");
    const avg = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100;
    const dayRows = r.rows.filter((x) => x.day === date);
    const officials: RatedOfficial[] = [...new Set(dayRows.map((x) => x.id))].map((id) => {
      const mine = r.rows.filter((x) => x.id === id);
      const onDay = mine.filter((x) => x.day === date).map((x) => x.rating);
      const season = { average: avg(mine.map((x) => x.rating)), count: new Set(mine.map((x) => x.matchup)).size };
      const day = { average: avg(onDay), count: new Set(mine.filter((x) => x.day === date).map((x) => x.matchup)).size };
      return { id, name: mine[0].name, day, season, flag: flagOf(season, day) };
    });
    officials.sort((a, b) => a.day.average - b.day.average || a.season.average - b.season.average || a.name.localeCompare(b.name));
    // The day's games and ratings (each game's ratings once, however many officials were on it).
    const games = [...new Set(dayRows.map((x) => x.matchup))];
    const perGame = await deps.pool.query<{ n: number; avg: number | null }>(
      `select count(*)::int as n, round(avg(rating), 2)::float as avg from official_ratings where matchup_id = any($1::bigint[])`,
      [games],
    );
    out.push({
      org: o.org,
      orgName: o.name,
      date,
      games: games.length,
      ratings: perGame.rows[0].n,
      average: perGame.rows[0].avg,
      officials,
    });
  }
  return out;
}
