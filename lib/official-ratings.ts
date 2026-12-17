// Head Coaches rate the officiating (SPEC.md section 14): for every League game their team played (from Dec 5, 2026, in
// the last 14 days; not a forfeit), 1 (worst) to 5 (best), in a pop-up the next time they're in the app, until each is
// rated, once per coach per game (so a game has 2 votes, one from each Head Coach). No officials' names are shown to
// coaches: it's the game's officiating. Anonymous to everyone else: only Earl sees the ratings while the data is checked
// (CourtCaptain → Officiating ratings): each official's average game rating, each Head Coach's average, and each game.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { scoreOpensAt } from "./scores";
import { deviceLogin } from "./game-confirm";
import { withTx, type Queryable } from "./sql";
import { easternDate } from "./time";

type Deps = { pool: Pool; now: () => Date };
type Q = Pick<Queryable, "query">;
export const RATINGS_FROM = "2026-12-05"; // the first Game Day asked about
// Who sees the ratings while the data is checked (Earl, Dec 5): Earl only (and only as a CourtCaptain Owner).
export const RATINGS_VIEWERS: readonly string[] = ["9913694"];
const ASK_DAYS = 14;

// The League teams they're Head Coach of ($1), wherever the team is kept.
const HEAD_TEAMS = `
  select st.id from scenic_teams st where st.coach_id = $1
  union select st.id from scenic_teams st join org_team_coaches c on c.team_id = st.org_team_id where c.coach_id = $1 and c.role = 'HeadCoach'
  union select st.id from scenic_teams st join team_staff s on s.team_id = st.thunder_team_id where s.coach_id = $1 and s.role = 'HeadCoach'`;

export type GameToRate = { id: string; day: string; starts: string; team: string; opponent: string; gym: string | null }; // no officials' names

// Their played games not rated yet ($2: today, Eastern): published, placed, started at least 45 minutes ago, not a
// forfeit, not a day their team was out. Oldest first, at most 10 at once.
async function toRate(q: Q, coachId: string, now: Date) {
  const today = easternDate(now);
  const r = await q.query<{ id: string; day: string; starts: string; team: string; team_id: string; opponent: string; gym: string | null; ids: string[] }>(
    `with mine as (${HEAD_TEAMS})
     select distinct on (m.id) m.id::text, m.day::text, to_char(m.starts, 'HH24:MI') as starts, me.name as team, me.id::text as team_id, coalesce(them.name, 'TBD') as opponent,
            (select coalesce(g.name, pg.name) from (select 1) x
               left join gyms g on m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)
               left join partner_courts pc on pc.id::text = m.court_key
               left join partner_gyms pg on pg.id = pc.gym_id) as gym,
            coalesce((select array_agg(go.coach_id order by go.position) from game_officials go where go.matchup_id = m.id), '{}') as ids
       from scenic_matchups m
       cross join lateral (values (m.team_a, m.team_b), (m.team_b, m.team_a)) x (me, other)
       join scenic_teams me on me.id = x.me left join scenic_teams them on them.id = x.other
      where x.me in (select id from mine) and m.forfeit is null and m.starts is not null and m.court_key is not null
        and m.day >= greatest($3::date, $2::date - ${ASK_DAYS}) and m.day <= $2::date
        and scenic_game_published(m.program_id, m.day, m.team_a)
        and not exists (select 1 from scenic_team_off o where o.program_id = m.program_id and o.team_id = x.me and o.off in (m.day::text, 'program'))
        and not exists (select 1 from official_ratings r where r.matchup_id = m.id and r.coach_id = $1)
      order by m.id`,
    [coachId, today, RATINGS_FROM],
  );
  return r.rows
    .filter((g) => (scoreOpensAt(g.day, g.starts)?.getTime() ?? 0) <= now.getTime())
    .sort((a, b) => a.day.localeCompare(b.day) || a.starts.localeCompare(b.starts))
    .slice(0, 10);
}

// The pop-up's games (null: nothing to rate). Never while someone views as them.
export async function gamesToRate(q: Q, viewer: SessionUser, now: Date): Promise<GameToRate[] | null> {
  if (viewer.actingBy) return null;
  const list = await toRate(q, viewer.coachId, now);
  return list.length ? list.map((g) => ({ id: g.id, day: g.day, starts: g.starts, team: g.team, opponent: g.opponent, gym: g.gym })) : null;
}

// The quick check on a page left open (app/game-confirm-actions.ts, Earl, Dec 12: ratings must not be missed, like the
// game confirmations): which games the pop-up would ask about now, or "none". A change refreshes the page, so it pops up.
export async function rateStamp(q: Q, viewer: SessionUser, now: Date): Promise<string> {
  const g = await gamesToRate(q, viewer, now);
  return g ? g.map((x) => x.id).join(",") : "none";
}

// A page where no one is logged in, on a device whose Head Coach is remembered (lib/device-coach), or a public page while
// logged in: whether they have games to rate, with their first name and where they log in. Null: nothing to ask.
export async function deviceRate(q: Q, coachId: string, now: Date): Promise<{ first: string; login: string; count: number } | null> {
  const list = await toRate(q, coachId, now);
  if (!list.length) return null;
  const who = await deviceLogin(q, coachId, list.map((g) => g.team_id));
  return who ? { ...who, count: list.length } : null;
}

// For phone notifications (lib/push-reminders.ts): how many games they'd be asked to rate now, and the latest Game Day.
export async function rateDue(q: Q, coachId: string, now: Date): Promise<{ count: number; lastDay: string } | null> {
  const list = await toRate(q, coachId, now);
  return list.length ? { count: list.length, lastDay: list.map((g) => g.day).sort().at(-1)! } : null;
}

// Save their ratings (each 1–5), only for games they're asked about (read again here, never from the browser).
export async function rateOfficiating(deps: Deps, viewer: SessionUser, input: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  const list = Array.isArray(input) ? input.slice(0, 20) : [];
  const ratings = new Map<string, number>();
  for (const x of list) {
    const id = x && typeof x === "object" ? (x as { id?: unknown }).id : null;
    const n = x && typeof x === "object" ? (x as { rating?: unknown }).rating : null;
    if (typeof id !== "string" || !/^\d{1,18}$/.test(id) || !Number.isInteger(n) || (n as number) < 1 || (n as number) > 5)
      return { ok: false, message: "Rate each game from 1 to 5." };
    ratings.set(id, n as number);
  }
  if (!ratings.size) return { ok: false, message: "Rate each game from 1 to 5." };
  return withTx(deps.pool, async (q) => {
    const asked = new Map((await toRate(q, viewer.coachId, deps.now())).map((g) => [g.id, g]));
    for (const [id, rating] of ratings) {
      const g = asked.get(id);
      if (!g) continue; // already rated, or not one of theirs
      await q.query(
        `insert into official_ratings (matchup_id, coach_id, rating, officials, rated_at) values ($1, $2, $3, $4, $5)
         on conflict (matchup_id, coach_id) do nothing`,
        [id, viewer.coachId, rating, g.ids, deps.now()],
      );
    }
    return { ok: true as const };
  });
}

// CourtCaptain's Owners only: the ratings, overall, by official and by game (never who rated).
export type RatingsReport = {
  count: number;
  average: number | null;
  officials: { name: string; count: number; average: number }[]; // lowest first: the average rating of the games they worked
  coaches: { name: string; team: string; count: number; average: number }[]; // lowest first: the average rating each Head Coach gives
  games: { day: string; starts: string; gym: string | null; game: string; officials: string[]; ratings: number[] }[]; // newest first, last 60
};
export async function ratingsReport(q: Q, viewer: SessionUser): Promise<RatingsReport | null> {
  if (!RATINGS_VIEWERS.includes(viewer.coachId) || viewer.actingBy) return null;
  const owner = await q.query("select 1 from platform_admins where coach_id = $1 and role = 'Owner'", [viewer.coachId]);
  if (!owner.rowCount) return null;
  const [all, refs, coaches, games] = await Promise.all([
    q.query<{ n: number; avg: number | null }>("select count(*)::int as n, round(avg(rating), 2)::float as avg from official_ratings"),
    q.query<{ name: string; n: number; avg: number }>(
      `select u.first_name || ' ' || u.last_name as name, count(*)::int as n, round(avg(r.rating), 2)::float as avg
         from official_ratings r cross join unnest(r.officials) o (coach_id) join users u on u.coach_id = o.coach_id
        group by u.coach_id, u.first_name, u.last_name order by avg, n desc, name`,
    ),
    q.query<{ name: string; team: string; n: number; avg: number }>(
      `select u.first_name || ' ' || u.last_name as name,
              coalesce((select string_agg(distinct st.name, ', ') from official_ratings r2 join scenic_matchups m on m.id = r2.matchup_id
                          join scenic_teams st on st.id in (m.team_a, m.team_b)
                         where r2.coach_id = u.coach_id and (st.coach_id = u.coach_id
                            or exists (select 1 from org_team_coaches c where c.team_id = st.org_team_id and c.coach_id = u.coach_id and c.role = 'HeadCoach')
                            or exists (select 1 from team_staff s where s.team_id = st.thunder_team_id and s.coach_id = u.coach_id and s.role = 'HeadCoach'))), '') as team,
              count(*)::int as n, round(avg(r.rating), 2)::float as avg
         from official_ratings r join users u on u.coach_id = r.coach_id
        group by u.coach_id, u.first_name, u.last_name order by avg, n desc, name`,
    ),
    q.query<{ day: string; starts: string; gym: string | null; game: string; officials: string[]; ratings: number[] }>(
      `select m.day::text, to_char(m.starts, 'HH24:MI') as starts,
              (select g.name from gyms g where m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)) as gym,
              ta.name || ' vs ' || coalesce(tb.name, 'TBD') as game,
              coalesce((select array_agg(u.first_name || ' ' || u.last_name order by o.i) from unnest(max(r.officials)) with ordinality o (coach_id, i)
                         join users u on u.coach_id = o.coach_id), '{}') as officials,
              array_agg(r.rating order by r.rating) as ratings
         from official_ratings r join scenic_matchups m on m.id = r.matchup_id
         join scenic_teams ta on ta.id = m.team_a left join scenic_teams tb on tb.id = m.team_b
        group by m.id, ta.name, tb.name order by m.day desc, m.starts desc limit 60`,
    ),
  ]);
  return {
    count: all.rows[0].n,
    average: all.rows[0].avg,
    officials: refs.rows.map((x) => ({ name: x.name, count: x.n, average: x.avg })),
    coaches: coaches.rows.map((x) => ({ name: x.name, team: x.team, count: x.n, average: x.avg })),
    games: games.rows,
  };
}
