// Officials by week (Earl, Dec 21):
//  - 📅 Games on an officials group's At a Glance: the group's whole season of games by week, each week's days, each
//    day's gyms, each gym's games with its referees. Past weeks greyed but still there to open.
//  - 📊 My season on an official's At a Glance: their games this season and how the Head Coaches rated them
//    (lib/official-review.ts), by weekend. Coaches stay anonymous: a weekend shows its averages and counts, never who
//    rated or what one game got.
import type { Deps, SessionUser } from "./auth/service";
import { managesOfficials, schedulesOfficials } from "./officials";
import { SPOTS, type Answer, type BoardGame } from "./officiating-schedule";
import { TZ, easternDate } from "./time";

// "YYYY-MM-DD" → the first day of its officials' season (lib/official-seasons.ts): Winter from Nov 1, Spring Mar 1, Fall Jul 1.
export function seasonStart(date: string): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  if (m >= 11) return `${y}-11-01`;
  if (m <= 2) return `${y - 1}-11-01`;
  return m <= 6 ? `${y}-03-01` : `${y}-07-01`;
}

// "YYYY-MM-DD" → the Monday of its week (a weekend's Saturday and Sunday share one).
export function weekOf(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const weekEnd = (monday: string) => addDays(monday, 6);

// ---------- 📅 Games (an officials group) ----------

export type WeekSpot = { position: number; name: string | null; answer: Answer };
export type WeekGame = {
  id: string;
  kind: BoardGame["kind"];
  league: string | null;
  orgName: string;
  home: string;
  away: string;
  start: string; // ISO
  court: string | null;
  homeScore: number | null;
  awayScore: number | null;
  spots: WeekSpot[];
};
export type WeekGym = { key: string; place: string; games: WeekGame[]; open: number };
export type WeekDay = { date: string; gyms: WeekGym[]; games: number; open: number };
export type Week = { monday: string; past: boolean; current: boolean; days: WeekDay[]; games: number; open: number };

type Row = {
  key: string;
  kind: BoardGame["kind"];
  league: string | null;
  day: string;
  gym: string;
  place: string;
  org_name: string;
  home: string;
  away: string;
  starts_at: Date;
  refs: number;
  home_score: number | null;
  away_score: number | null;
  spots: { position: number; name: string; answer: Answer }[];
};

// Rows (in start order) → weeks → days → gyms. Pure, for tests.
export function toWeeks(rows: Row[], today: string): Week[] {
  const weeks = new Map<string, Map<string, Map<string, WeekGym>>>();
  for (const r of rows) {
    const w = weekOf(r.day);
    const days = weeks.get(w) ?? weeks.set(w, new Map()).get(w)!;
    const gyms = days.get(r.day) ?? days.set(r.day, new Map()).get(r.day)!;
    // A League game's place is "Gym · Court": the gym's card takes the gym's name, each game its court.
    const cut = r.gym.startsWith("L:") ? r.place.lastIndexOf(" · ") : -1;
    const [place, court] = cut > 0 ? [r.place.slice(0, cut), r.place.slice(cut + 3)] : [r.place, null];
    const gym = gyms.get(r.gym) ?? gyms.set(r.gym, { key: r.gym, place, games: [], open: 0 }).get(r.gym)!;
    const spots = SPOTS.slice(0, r.refs).map((position) => {
      const x = r.spots.find((y) => y.position === position);
      return { position, name: x?.name ?? null, answer: x?.answer ?? null };
    });
    gym.games.push({
      id: r.key,
      kind: r.kind,
      league: r.league,
      orgName: r.org_name,
      home: r.home,
      away: r.away,
      start: r.starts_at.toISOString(),
      court,
      homeScore: r.home_score,
      awayScore: r.away_score,
      spots,
    });
    gym.open += spots.filter((s) => !s.name).length;
  }
  return [...weeks].map(([monday, days]) => {
    const list: WeekDay[] = [...days].map(([date, gyms]) => {
      const g = [...gyms.values()].sort((a, b) => a.place.localeCompare(b.place));
      return { date, gyms: g, games: g.reduce((n, x) => n + x.games.length, 0), open: g.reduce((n, x) => n + x.open, 0) };
    });
    const end = weekEnd(monday);
    return {
      monday,
      past: end < today,
      current: monday <= today && today <= end,
      days: list,
      games: list.reduce((n, d) => n + d.games, 0),
      open: list.reduce((n, d) => n + d.open, 0),
    };
  });
}

// The group's games this season by week, oldest first. Null for anyone who doesn't keep or assign its officials.
export async function groupWeeks(deps: Pick<Deps, "pool" | "now">, viewer: SessionUser, org: string): Promise<Week[] | null> {
  if (!(await managesOfficials(deps.pool, viewer, org)) && !(await schedulesOfficials(deps.pool, viewer, org))) return null;
  const today = easternDate(deps.now());
  const r = await deps.pool.query<Row>(
    `select g.key, g.kind, g.league, to_char(g.starts_at at time zone $3, 'YYYY-MM-DD') as day, g.gym, g.place,
            o.name as org_name, g.home, g.away, g.starts_at, g.spots as refs,
            case when coalesce(m.home_side, 'a') = 'a' then m.score_a else m.score_b end as home_score,
            case when coalesce(m.home_side, 'a') = 'a' then m.score_b else m.score_a end as away_score,
            coalesce((select json_agg(json_build_object('position', x.position, 'name', u.first_name || ' ' || u.last_name, 'answer', x.response))
                        from game_officials x join users u on u.coach_id = x.coach_id
                       where x.game_key = g.key and x.officials_org = g.officials_org), '[]') as spots
       from officiated_games g join organizations o on o.slug = g.org
       left join scenic_matchups m on m.id = g.matchup_id
      where g.officials_org = $1 and g.starts_at >= ($2::date)::timestamp at time zone $3
      order by g.starts_at, g.place, g.key`,
    [org, seasonStart(today), TZ],
  );
  return toWeeks(r.rows, today);
}

// ---------- 📊 My season (an official) ----------

export type MyVote = { game: string; day: string; rating: number };
export type Weekend = {
  monday: string;
  games: number; // games they worked that weekend
  rated: number; // of those, games with a rating
  votes: number;
  avg: number | null;
  spread: [number, number, number, number, number]; // how many 1s … 5s
  bothHappy: number; // games both benches gave 4-5
  bothUnhappy: number; // games both benches gave 1-2
};

const round2 = (n: number) => Math.round(n * 100) / 100;

// Their games' days and their votes → weekends, newest first. Pure, for tests.
export function toWeekends(gameDays: { id: string; day: string }[], votes: MyVote[]): Weekend[] {
  const weeks = new Set([...gameDays.map((g) => weekOf(g.day)), ...votes.map((v) => weekOf(v.day))]);
  return [...weeks]
    .sort((a, b) => b.localeCompare(a))
    .map((monday) => {
      const vs = votes.filter((v) => weekOf(v.day) === monday);
      const spread: Weekend["spread"] = [0, 0, 0, 0, 0];
      for (const v of vs) spread[v.rating - 1]++;
      const byGame = new Map<string, number[]>();
      for (const v of vs) byGame.set(v.game, [...(byGame.get(v.game) ?? []), v.rating]);
      const pairs = [...byGame.values()].filter((r) => r.length >= 2);
      return {
        monday,
        games: gameDays.filter((g) => weekOf(g.day) === monday).length,
        rated: byGame.size,
        votes: vs.length,
        avg: vs.length ? round2(vs.reduce((s, v) => s + v.rating, 0) / vs.length) : null,
        spread,
        bothHappy: pairs.filter((r) => r.every((x) => x >= 4)).length,
        bothUnhappy: pairs.filter((r) => r.every((x) => x <= 2)).length,
      };
    });
}
