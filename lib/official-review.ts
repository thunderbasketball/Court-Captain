// Officiating Review (SPEC.md section 14): Scenic City Home's look at the Head Coaches' officiating ratings
// (lib/official-ratings.ts), Earl only while the data is checked. Coaches stay anonymous: no card names who rated.
//  - Fair Whistle Score: each vote measured against that coach's own habit (a tough grader's 3 counts like an easy
//    grader's 4), then pulled toward the League average until an official has enough games (a dot says how sure).
//    Loser's lens: the average from the losing bench only (the app knows the final score).
//  - Both Benches: each game's two votes: both unhappy (both 1-2), split (3+ apart), both happy (both 4-5), or mixed.
//  - Needs a look: officials with a both-unhappy game, or a low Fair Whistle Score over 3+ games.
//  - Crew Chemistry: pairs who worked together, their games' average against what each alone would suggest.
//  - Where it slips: by Level, COMP/REC, grade, close games or blowouts, and the official's 1st/2nd/3rd+ game that day.
//  - Trend: each official's average by Game Day.
//  - Coach Habits (Earl only, Dec 6): each Head Coach's average vote against the League's, Tough, Typical or Easy grader;
//    their averages only, never what they gave a game or an official.
import type { SessionUser } from "./auth/service";
import { RATINGS_FROM, RATINGS_VIEWERS } from "./official-ratings";
import { SCORE_AFTER_MIN } from "./scores";
import { managesOfficials } from "./officials";
import { isOrgStaff } from "./org-admin";
import { isOrgSlug } from "./orgs";
import type { Queryable } from "./sql";

type Q = Pick<Queryable, "query">;

export type Vote = {
  game: string;
  coach: string;
  rating: number; // 1-5
  officials: string[]; // who worked it (ids)
  day: string;
  starts: string | null; // "HH:MM"
  gym: string | null; // the facility it was played at
  host?: string | null; // the organization whose gym it is
  grade: number;
  level: string; // COMP / REC
  result: "won" | "lost" | null; // the rating coach's team (null: no score yet, or unknown)
  margin: number | null; // points between the teams
  nth: Record<string, number>; // each official's game of the day there (1st, 2nd, …)
};
export type OfficialInfo = { name: string; level: string | null };

export type Sure = "high" | "some" | "low"; // 8+ votes, 4-7, under 4
export type OfficialLine = {
  id: string;
  name: string;
  level: string | null;
  games: number;
  votes: number;
  raw: number; // plain average
  fair: number; // Fair Whistle Score
  sure: Sure;
  losers: { avg: number; n: number } | null; // the losing bench's votes only
  benches: { unhappy: number; split: number; happy: number; mixed: number };
  trend: { day: string; avg: number; n: number }[];
};
export type Bucket = { label: string; avg: number; n: number };
export type Crew = { a: string; b: string; games: number; avg: number; lift: number }; // lift: avg less what each alone suggests
// Facilities: each gym's games and votes, both-unhappy and both-happy games, its morning/midday/afternoon averages,
// and the officials who worked there (their average there, best first).
export type Facility = {
  name: string;
  host: string | null; // its organization (Facilities on a hosting site's Home: only its own gyms)
  games: number;
  votes: number;
  avg: number;
  vsLeague: number; // its average less the League's
  unhappy: number;
  happy: number;
  times: Bucket[];
  officials: { name: string; avg: number; n: number }[];
};
export type GameLine = { game: string; day: string; officials: string[]; ratings: number[]; kind: "unhappy" | "split" | "happy" | "mixed" };
export type Review = {
  votes: number;
  games: number;
  average: number;
  officials: OfficialLine[]; // best Fair Whistle Score first
  needsLook: { id: string; name: string; why: string[]; games: GameLine[] }[];
  benches: { unhappy: number; split: number; happy: number; mixed: number; single: number };
  crews: Crew[]; // best lift first
  slips: { title: string; buckets: Bucket[] }[];
  facilities: Facility[]; // best average first
  coaches?: CoachHabit[]; // Earl's review only (officialReview): lowest average first, then more votes, then name
};
export type HabitGrade = "Tough" | "Typical" | "Easy" | "Too few";
// One Head Coach's habit: their votes, plain average, how far from the League (pulled in when few, as the Fair Whistle
// Score uses it), the grade it makes, and how many of each 1-5 they gave.
export type CoachHabit = { name: string; teams: string[]; votes: number; avg: number; vsLeague: number; grade: HabitGrade; spread: number[] };
export const HABIT_MIN_VOTES = 3; // fewer: Too few to tell
export const HABIT_GAP = 0.5; // this far from the League (after pulling in): Tough or Easy

const round = (n: number) => Math.round(n * 100) / 100;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const PRIOR = 3; // votes' worth of the League average every official starts with
const COACH_PRIOR = 2; // the same for each coach's habit
export const LOW_FAIR = 3; // a Fair Whistle Score under this, over 3+ games, needs a look

export function kindOf(ratings: number[]): GameLine["kind"] | null {
  if (ratings.length < 2) return null;
  const [lo, hi] = [Math.min(...ratings), Math.max(...ratings)];
  if (hi <= 2) return "unhappy";
  if (hi - lo >= 3) return "split";
  if (lo >= 4) return "happy";
  return "mixed";
}

// Each coach's habit: how far their votes sit from the League average (pulled in for coaches with few votes).
function habitMap(votes: Vote[], mean: number): Map<string, number> {
  const byCoach = new Map<string, number[]>();
  for (const v of votes) byCoach.set(v.coach, [...(byCoach.get(v.coach) ?? []), v.rating]);
  return new Map([...byCoach].map(([c, rs]) => [c, ((avg(rs) - mean) * rs.length) / (rs.length + COACH_PRIOR)]));
}

// Pure: each coach's habit (by coach id), sorted by their average, lowest first (then more votes first).
export function coachHabits(votes: Vote[]): (Omit<CoachHabit, "name" | "teams"> & { coach: string })[] {
  const mean = avg(votes.map((v) => v.rating));
  const habit = habitMap(votes, mean);
  return [...habit]
    .map(([coach, h]) => {
      const rs = votes.filter((v) => v.coach === coach).map((v) => v.rating);
      const grade: HabitGrade = rs.length < HABIT_MIN_VOTES ? "Too few" : h <= -HABIT_GAP ? "Tough" : h >= HABIT_GAP ? "Easy" : "Typical";
      return { coach, votes: rs.length, avg: round(avg(rs)), vsLeague: round(h), grade, spread: [1, 2, 3, 4, 5].map((n) => rs.filter((r) => r === n).length) };
    })
    .sort((a, b) => a.avg - b.avg || b.votes - a.votes || a.vsLeague - b.vsLeague);
}

// scope: an officials group's own officials (its Home): the League average and each coach's habit still come from every
// vote, but only games one of them worked count, and only they are listed (a crew: either of the two).
export function analyze(allVotes: Vote[], info: Map<string, OfficialInfo>, scope?: Set<string>): Review {
  const mean = avg(allVotes.map((v) => v.rating));
  const name = (id: string) => info.get(id)?.name ?? "Unknown";
  const ours = (id: string) => !scope || scope.has(id);
  const votes = scope ? allVotes.filter((v) => v.officials.some(ours)) : allVotes;
  const habit = habitMap(allVotes, mean);
  const adjusted = (v: Vote) => v.rating - (habit.get(v.coach) ?? 0);

  // Each game's votes.
  const byGame = new Map<string, Vote[]>();
  for (const v of votes) byGame.set(v.game, [...(byGame.get(v.game) ?? []), v]);
  const gameLine = (g: string): GameLine => {
    const vs = byGame.get(g)!;
    return { game: g, day: vs[0].day, officials: vs[0].officials.map(name), ratings: vs.map((v) => v.rating).sort(), kind: kindOf(vs.map((v) => v.rating)) ?? "mixed" };
  };
  const benches = { unhappy: 0, split: 0, happy: 0, mixed: 0, single: 0 };
  for (const vs of byGame.values()) {
    const k = kindOf(vs.map((v) => v.rating));
    benches[k ?? "single"]++;
  }

  // Each official.
  const ids = [...new Set(votes.flatMap((v) => v.officials))].filter(ours);
  const officials: OfficialLine[] = ids.map((id) => {
    const mine = votes.filter((v) => v.officials.includes(id));
    const games = [...new Set(mine.map((v) => v.game))];
    const lost = mine.filter((v) => v.result === "lost");
    const b = { unhappy: 0, split: 0, happy: 0, mixed: 0 };
    for (const g of games) {
      const k = kindOf(byGame.get(g)!.map((v) => v.rating));
      if (k) b[k]++;
    }
    const days = [...new Set(mine.map((v) => v.day))].sort();
    return {
      id,
      name: name(id),
      level: info.get(id)?.level ?? null,
      games: games.length,
      votes: mine.length,
      raw: round(avg(mine.map((v) => v.rating))),
      fair: round((mine.reduce((s, v) => s + adjusted(v), 0) + PRIOR * mean) / (mine.length + PRIOR)),
      sure: mine.length >= 8 ? "high" : mine.length >= 4 ? "some" : "low",
      losers: lost.length ? { avg: round(avg(lost.map((v) => v.rating))), n: lost.length } : null,
      benches: b,
      trend: days.map((d) => {
        const rs = mine.filter((v) => v.day === d).map((v) => v.rating);
        return { day: d, avg: round(avg(rs)), n: rs.length };
      }),
    };
  });
  officials.sort((a, b) => b.fair - a.fair || b.votes - a.votes || a.name.localeCompare(b.name));
  const fairOf = new Map(officials.map((o) => [o.id, o.fair]));

  // Needs a look: a both-unhappy game, or a low score over 3+ games. Lowest first.
  const needsLook = [...officials]
    .reverse()
    .filter((o) => o.benches.unhappy > 0 || (o.games >= 3 && o.fair < LOW_FAIR))
    .map((o) => {
      const why = [
        ...(o.benches.unhappy ? [`${o.benches.unhappy} game${o.benches.unhappy === 1 ? "" : "s"} both benches unhappy`] : []),
        ...(o.games >= 3 && o.fair < LOW_FAIR ? [`Fair Whistle Score ${o.fair.toFixed(2)} over ${o.games} games`] : []),
      ];
      const games = [...new Set(votes.filter((v) => v.officials.includes(o.id)).map((v) => v.game))]
        .map(gameLine)
        .sort((a, b) => avg(a.ratings) - avg(b.ratings));
      return { id: o.id, name: o.name, why, games };
    });

  // Crew Chemistry: each pair's games, against the average of the two officials' scores.
  const crewMap = new Map<string, { a: string; b: string; games: Set<string>; rs: number[] }>();
  for (const v of votes) {
    const o = [...v.officials].sort();
    for (let i = 0; i < o.length; i++)
      for (let j = i + 1; j < o.length; j++) {
        if (!ours(o[i]) && !ours(o[j])) continue;
        const k = `${o[i]}|${o[j]}`;
        const c = crewMap.get(k) ?? { a: o[i], b: o[j], games: new Set<string>(), rs: [] };
        c.games.add(v.game);
        c.rs.push(adjusted(v));
        crewMap.set(k, c);
      }
  }
  const crews = [...crewMap.values()]
    .map((c) => {
      const a = avg(c.rs);
      return { a: name(c.a), b: name(c.b), games: c.games.size, avg: round(a), lift: round(a - ((fairOf.get(c.a) ?? mean) + (fairOf.get(c.b) ?? mean)) / 2) };
    })
    .sort((x, y) => y.lift - x.lift || y.games - x.games);

  // Where it slips: each vote counted once per bucket it falls in (Level and game of the day: once per official on it).
  const bucketed = (pairs: [string, number][], order: string[]): Bucket[] =>
    order
      .map((label) => {
        const rs = pairs.filter(([l]) => l === label).map(([, r]) => r);
        return { label, avg: round(avg(rs)), n: rs.length };
      })
      .filter((b) => b.n > 0);
  const grade = (g: number) => (g <= 2 ? "K-2nd" : g <= 5 ? "3rd-5th" : "6th and up");
  const close = (m: number | null) => (m === null ? null : m <= 5 ? "Close (5 or less)" : m >= 15 ? "Blowout (15+)" : "In between");
  const nth = (n: number) => (n === 1 ? "1st game of the day" : n === 2 ? "2nd game" : "3rd game or later");
  const slips = [
    {
      title: "By official's Level",
      buckets: bucketed(
        votes.flatMap((v) => v.officials.filter(ours).map((o) => [info.get(o)?.level ?? "No Level", v.rating] as [string, number])),
        ["Certified", "Experienced", "Student", "No Level"],
      ),
    },
    { title: "COMP or REC", buckets: bucketed(votes.map((v) => [v.level, v.rating]), ["COMP", "REC"]) },
    { title: "By grade", buckets: bucketed(votes.map((v) => [grade(v.grade), v.rating]), ["K-2nd", "3rd-5th", "6th and up"]) },
    {
      title: "Close games or blowouts",
      buckets: bucketed(
        votes.flatMap((v) => (close(v.margin) ? [[close(v.margin)!, v.rating] as [string, number]] : [])),
        ["Close (5 or less)", "In between", "Blowout (15+)"],
      ),
    },
    {
      title: "Winning or losing bench",
      buckets: bucketed(
        votes.flatMap((v) => (v.result ? [[v.result === "won" ? "Winning bench" : "Losing bench", v.rating] as [string, number]] : [])),
        ["Winning bench", "Losing bench"],
      ),
    },
    {
      title: "Official's game of the day",
      buckets: bucketed(
        votes.flatMap((v) => v.officials.filter(ours).map((o) => [nth(v.nth[o] ?? 1), v.rating] as [string, number])),
        ["1st game of the day", "2nd game", "3rd game or later"],
      ),
    },
  ].filter((s) => s.buckets.length);

  // Facilities.
  const slot = (t: string | null) => (!t ? null : t < "11:00" ? "Morning (before 11)" : t < "14:00" ? "Midday (11-2)" : "Afternoon (2 on)");
  const gyms = [...new Set(votes.map((v) => v.gym ?? "Gym not known"))];
  const facilities: Facility[] = gyms
    .map((g) => {
      const mine = votes.filter((v) => (v.gym ?? "Gym not known") === g);
      const games = [...new Set(mine.map((v) => v.game))];
      const kinds = games.map((x) => kindOf(byGame.get(x)!.map((v) => v.rating)));
      const a = avg(mine.map((v) => v.rating));
      const refs = [...new Set(mine.flatMap((v) => v.officials))].filter(ours).map((id) => {
        const rs = mine.filter((v) => v.officials.includes(id)).map((v) => v.rating);
        return { name: name(id), avg: round(avg(rs)), n: rs.length };
      });
      return {
        name: g,
        host: mine[0].host ?? null,
        games: games.length,
        votes: mine.length,
        avg: round(a),
        vsLeague: round(a - mean),
        unhappy: kinds.filter((k) => k === "unhappy").length,
        happy: kinds.filter((k) => k === "happy").length,
        times: bucketed(
          mine.flatMap((v) => (slot(v.starts) ? [[slot(v.starts)!, v.rating] as [string, number]] : [])),
          ["Morning (before 11)", "Midday (11-2)", "Afternoon (2 on)"],
        ),
        officials: refs.sort((x, y) => y.avg - x.avg || y.n - x.n || x.name.localeCompare(y.name)),
      };
    })
    .sort((x, y) => y.avg - x.avg || y.votes - x.votes || x.name.localeCompare(y.name));

  return { votes: votes.length, games: byGame.size, average: round(mean), officials, needsLook, benches, crews, slips, facilities };
}

// Who sees it (Earl, Dec 5): RATINGS_VIEWERS, as a CourtCaptain Owner, never while viewing as someone.
export async function canReview(q: Q, viewer: SessionUser): Promise<boolean> {
  if (!RATINGS_VIEWERS.includes(viewer.coachId) || viewer.actingBy) return false;
  return !!(await q.query("select 1 from platform_admins where coach_id = $1 and role = 'Owner'", [viewer.coachId])).rowCount;
}

// The ratings with what each needs (one query), analyzed. Null when they may not see it.
// With Coach Habits: each coach named, with the League teams they're Head Coach of.
export async function officialReview(q: Q, viewer: SessionUser): Promise<Review | null> {
  if (!(await canReview(q, viewer))) return null;
  const { votes, info } = await loadVotes(q);
  const habits = coachHabits(votes);
  const who = (
    await q.query<{ id: string; name: string; teams: string[] | null }>(
      `select u.coach_id as id, u.first_name || ' ' || u.last_name as name,
              (select array_agg(distinct st.name order by st.name) from scenic_teams st
                where st.name not like '%(DEV)' and (st.coach_id = u.coach_id
                   or exists (select 1 from org_team_coaches c where c.team_id = st.org_team_id and c.coach_id = u.coach_id and c.role = 'HeadCoach')
                   or exists (select 1 from team_staff s where s.team_id = st.thunder_team_id and s.coach_id = u.coach_id and s.role = 'HeadCoach'))) as teams
         from users u where u.coach_id = any($1::text[])`,
      [habits.map((h) => h.coach)],
    )
  ).rows;
  const named = new Map(who.map((w) => [w.id, w]));
  const coaches = habits
    .map(({ coach, ...h }) => ({ name: named.get(coach)?.name ?? "Unknown", teams: named.get(coach)?.teams ?? [], ...h }))
    .sort((a, b) => a.avg - b.avg || b.votes - a.votes || a.name.localeCompare(b.name)); // ties: by name
  return { ...analyze(votes, info), coaches };
}

// Teams whose Head Coach hasn't rated the officiating of a game they played (Earl, Dec 6): each played League game since
// the ratings began (published, placed, 45 minutes past its start, not a forfeit, not a day the team was out) where no
// Head Coach of that team has rated it. Most games first; with its organization and Head Coach (whoever to nudge; what
// anyone rated is never shown). The pop-up asks a coach about the last 14 days. Earl only, as the review.
export type UnratedTeam = { team: string; org: string; coach: string | null; cell: string | null; days: string[] };
export async function unratedTeams(q: Q, viewer: SessionUser, now: Date): Promise<UnratedTeam[] | null> {
  if (!(await canReview(q, viewer))) return null;
  return (await unratedRows(q, now)).map((t) => ({ team: t.team, org: t.org, coach: t.coach, cell: t.cell, days: t.days }));
}

// The rows (with the Head Coaches' emails, for the weekly reminder), every League or one (`programId`). Callers check who.
export async function unratedRows(q: Q, now: Date, programId: string | null = null): Promise<(UnratedTeam & { emails: string[] })[]> {
  const r = await q.query<UnratedTeam & { emails: string[] }>(
    `with heads as (
       select st.id as team, st.coach_id as coach from scenic_teams st where st.coach_id is not null
       union select st.id, c.coach_id from scenic_teams st join org_team_coaches c on c.team_id = st.org_team_id where c.role = 'HeadCoach'
       union select st.id, s.coach_id from scenic_teams st join team_staff s on s.team_id = st.thunder_team_id where s.role = 'HeadCoach'),
     g as (
       select m.id, m.day, x.me as team
         from scenic_matchups m cross join lateral (values (m.team_a), (m.team_b)) x (me)
        where m.day >= $1::date and ($4::bigint is null or m.program_id = $4::bigint) and m.forfeit is null and m.starts is not null and m.court_key is not null and m.team_b is not null
          and (m.day + m.starts + make_interval(mins => $3)) at time zone 'America/New_York' <= $2
          and scenic_game_published(m.program_id, m.day, m.team_a)
          and not exists (select 1 from scenic_team_off o where o.program_id = m.program_id and o.team_id = x.me and o.off in (m.day::text, 'program'))
          and not exists (select 1 from official_ratings r join heads h on h.coach = r.coach_id and h.team = x.me where r.matchup_id = m.id))
     select st.name as team,
            coalesce((select o.name from org_teams ot join organizations o on o.slug = ot.org where ot.id = st.org_team_id),
                     case when st.thunder_team_id is not null then 'Thunder' end, (select pa.name from partners pa where pa.id = st.partner_id), 'Solo') as org,
            (select string_agg(u.first_name || ' ' || u.last_name, ', ' order by u.last_name) from heads h join users u on u.coach_id = h.coach where h.team = st.id) as coach,
            (select u.cell from heads h join users u on u.coach_id = h.coach where h.team = st.id order by u.last_name limit 1) as cell,
            array_agg(g.day::text order by g.day) as days,
            coalesce((select array_agg(distinct lower(u.email)) from heads h join users u on u.coach_id = h.coach
                       where h.team = st.id and u.active and u.email is not null and u.email <> ''), '{}') as emails
       from g join scenic_teams st on st.id = g.team
      where st.name not like '%(DEV)'
      group by st.id, st.name, st.org_team_id, st.thunder_team_id, st.partner_id
      order by count(*) desc, 2, lower(st.name)`,
    [RATINGS_FROM, now, SCORE_AFTER_MIN, programId],
  );
  return r.rows;
}

// An officials group's Home (Earl, Dec 5; e.g. Scenic City Officials): its Owners, Admins and Director of Officials
// (lib/officials.ts managesOfficials) see the whole review for its own officials (org_officials), against the League.
export async function groupReview(q: Q, viewer: SessionUser, org: string): Promise<Review | null> {
  if (!(await managesOfficials(q, viewer, org))) return null;
  const ids = (await q.query<{ id: string }>("select coach_id as id from org_officials where org = $1", [org])).rows.map((x) => x.id);
  return loadReview(q, new Set(ids));
}

// A hosting site's Home (Earl, Dec 5): its staff (Owners, Admins and Directors since Dec 10; CourtCaptain's too) see the Facilities part, Our gyms (its own) or
// All gyms (every League gym, its own marked), measured against the whole League's average. Null when they aren't its staff or no rated game was played at its gyms.
export type HostReview = { average: number; votes: number; facilities: Facility[]; all: Facility[] }; // facilities: its own; all: every gym (Our gyms or All gyms)
export async function hostFacilityReview(q: Q, viewer: SessionUser, org: string): Promise<HostReview | null> {
  if (!isOrgSlug(org) || !(await isOrgStaff(q, viewer.coachId, org))) return null;
  const ok = (
    await q.query<{ ok: boolean }>(
      `select exists (
                select 1 from official_ratings r join scenic_matchups m on m.id = r.matchup_id
                  join gyms g on m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)
                 where g.org = $1) as ok`,
      [org],
    )
  ).rows[0]?.ok;
  if (!ok) return null;
  const r = await loadReview(q);
  const facilities = r.facilities.filter((f) => f.host === org);
  return facilities.length ? { average: r.average, votes: facilities.reduce((n, f) => n + f.votes, 0), facilities, all: r.facilities } : null;
}

// 📊 My season (Earl, Dec 21): one official's own line this season (Fair Whistle Score, average, the losing bench's,
// both benches) against the League's average, and their votes (game, day, rating) for the weekends. Their own only;
// never who rated. Null when no game of theirs was rated this season.
export async function mySeasonRatings(
  q: Q,
  coachId: string,
  since: string,
): Promise<{ line: OfficialLine; league: number; votes: { game: string; day: string; rating: number }[] } | null> {
  const { votes, info } = await loadVotes(q);
  const season = votes.filter((v) => v.day >= since);
  const review = analyze(season, info, new Set([coachId]));
  const line = review.officials.find((o) => o.id === coachId);
  if (!line) return null;
  const all = season.length ? round(avg(season.map((v) => v.rating))) : 0;
  return {
    line,
    league: all,
    votes: season.filter((v) => v.officials.includes(coachId)).map((v) => ({ game: v.game, day: v.day, rating: v.rating })),
  };
}

async function loadReview(q: Q, scope?: Set<string>): Promise<Review> {
  const { votes, info } = await loadVotes(q);
  return analyze(votes, info, scope);
}

// Every rating with what the review needs (one query), and the officials' names and Levels.
async function loadVotes(q: Q): Promise<{ votes: Vote[]; info: Map<string, OfficialInfo> }> {
  const r = await q.query<{
    game: string;
    coach: string;
    rating: number;
    officials: string[];
    day: string;
    grade: number;
    level: string;
    side: "a" | "b" | null;
    score_a: number | null;
    score_b: number | null;
    starts: string | null;
    gym: string | null;
    host: string | null;
    nth: Record<string, number> | null;
  }>(
    `select r.matchup_id::text as game, r.coach_id as coach, r.rating, r.officials, m.day::text, gg.grade, gg.level,
            case when exists (select 1 from scenic_teams st where st.id = m.team_a and (st.coach_id = r.coach_id
                   or exists (select 1 from org_team_coaches c where c.team_id = st.org_team_id and c.coach_id = r.coach_id and c.role = 'HeadCoach')
                   or exists (select 1 from team_staff s where s.team_id = st.thunder_team_id and s.coach_id = r.coach_id and s.role = 'HeadCoach'))) then 'a'
                 when exists (select 1 from scenic_teams st where st.id = m.team_b and (st.coach_id = r.coach_id
                   or exists (select 1 from org_team_coaches c where c.team_id = st.org_team_id and c.coach_id = r.coach_id and c.role = 'HeadCoach')
                   or exists (select 1 from team_staff s where s.team_id = st.thunder_team_id and s.coach_id = r.coach_id and s.role = 'HeadCoach'))) then 'b'
            end as side,
            m.score_a, m.score_b, to_char(m.starts, 'HH24:MI') as starts,
            (select coalesce(g.name, pg.name) from (select 1) x
               left join gyms g on m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)
               left join partner_courts pc on pc.id::text = m.court_key
               left join partner_gyms pg on pg.id = pc.gym_id) as gym,
            (select g.org from gyms g where m.court_key like 'o%' and g.id::text = split_part(substr(m.court_key, 2), '-', 1)) as host,
            (select jsonb_object_agg(o.id, (select count(*) from game_officials go join scenic_matchups m2 on m2.id = go.matchup_id
                                              where go.coach_id = o.id and m2.day = m.day and m2.starts <= m.starts))
               from unnest(r.officials) o (id)) as nth
       from official_ratings r join scenic_matchups m on m.id = r.matchup_id
       join scenic_registrations rg on rg.program_id = m.program_id and rg.team_id = m.team_a
       join scenic_pools po on po.id = rg.pool_id join scenic_grade_groups gg on gg.id = po.group_id
      order by m.day, m.starts, r.id`,
  );
  const ids = [...new Set(r.rows.flatMap((x) => x.officials))];
  const people = (
    await q.query<{ id: string; name: string; level: string | null }>(
      `select u.coach_id as id, u.first_name || ' ' || u.last_name as name,
              (select o.level from org_officials o where o.coach_id = u.coach_id and o.level is not null order by o.org limit 1) as level
         from users u where u.coach_id = any($1::text[])`,
      [ids],
    )
  ).rows;
  const info = new Map(people.map((p) => [p.id, { name: p.name, level: p.level }]));
  const votes: Vote[] = r.rows.map((x) => {
    const mine = x.side === "a" ? x.score_a : x.side === "b" ? x.score_b : null;
    const theirs = x.side === "a" ? x.score_b : x.side === "b" ? x.score_a : null;
    return {
      game: x.game,
      coach: x.coach,
      rating: x.rating,
      officials: x.officials,
      day: x.day,
      starts: x.starts,
      gym: x.gym,
      host: x.host,
      grade: x.grade,
      level: x.level,
      result: mine === null || theirs === null ? null : mine > theirs ? "won" : "lost",
      margin: x.score_a === null || x.score_b === null ? null : Math.abs(x.score_a - x.score_b),
      nth: Object.fromEntries(Object.entries(x.nth ?? {}).map(([k, n]) => [k, Number(n)])),
    };
  });
  return { votes, info };
}
