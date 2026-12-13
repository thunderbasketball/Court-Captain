// 📊 Game quality by week (Earl, Dec 12; SPEC.md section 13): for each League being played, each Game Day with scores,
// newest first: how close its games were (average and middle margin, close games, blowouts, forfeits), REC and COMP
// apart; how fair its matchups looked going in (each game's odds from the Power Index worked out from the games before
// that day: even, lopsided, mismatch, lib/power-index `fairness`) and how often the favorite won; then, to open, each
// grade's numbers and the biggest blowouts. For those who see the Scheduler.
import type { SessionUser } from "./auth/service";
import { computePi, fairness, piSettings, PI_START, winOdds, type PiGame, type PiSettings } from "./power-index";
import { seesSchedule } from "./scenic-programs";
import { gradeRange } from "./scenic-teams";
import type { Queryable } from "./sql";
import { easternDate } from "./time";

type Q = Pick<Queryable, "query">;

export const CLOSE = 10; // a game decided by this many points or fewer is close
export const BLOWOUT = 20; // by this many or more, a blowout

export type QGame = {
  day: string;
  a: { id: string; name: string; grade: number; level: string; gender: string };
  b: { id: string; name: string; grade: number; level: string; gender: string };
  scoreA: number | null;
  scoreB: number | null;
  forfeit: "a" | "b" | null;
};
export type Stats = {
  games: number; // scored (forfeits apart)
  forfeits: number;
  avgMargin: number | null;
  midMargin: number | null;
  close: number; // decided by CLOSE or fewer
  blowouts: number; // by BLOWOUT or more
};
export type Fair = { even: number; lopsided: number; mismatch: number; favoriteWon: number; called: number }; // called: games with a favorite (not dead even)
export type QDay = {
  day: string;
  all: Stats;
  levels: { level: string; stats: Stats }[]; // COMP, then REC
  fair: Fair | null; // null: the first Game Day (no Power Index yet)
  grades: { group: string; stats: Stats }[]; // "5th Boys COMP", youngest first
  blowouts: { group: string; winner: string; loser: string; score: string; margin: number; odds: number | null }[]; // the biggest, up to 8; odds: the winner's going in
};

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

export function stats(games: readonly QGame[]): Stats {
  const m = games.filter((g) => !g.forfeit && g.scoreA !== null && g.scoreB !== null).map((g) => Math.abs(g.scoreA! - g.scoreB!));
  return {
    games: m.length,
    forfeits: games.filter((g) => g.forfeit).length,
    avgMargin: round1(m.length ? m.reduce((n, x) => n + x, 0) / m.length : null),
    midMargin: median(m),
    close: m.filter((x) => x <= CLOSE).length,
    blowouts: m.filter((x) => x >= BLOWOUT).length,
  };
}

const groupOf = (t: QGame["a"]) => `${gradeRange(t.grade, t.grade)} ${t.gender} ${t.level}`;

// Pure: each Game Day (newest first), its fairness from the Power Index of the games before it.
export function gameQuality(games: readonly QGame[], s: PiSettings): QDay[] {
  const days = [...new Set(games.map((g) => g.day))].sort();
  const teams = [...new Set(games.flatMap((g) => [g.a.id, g.b.id]))];
  const toPi = (g: QGame): PiGame => ({ a: g.a, b: g.b, scoreA: g.scoreA, scoreB: g.scoreB, forfeit: g.forfeit, bracket: false });
  return days
    .map((day, i): QDay => {
      const list = games.filter((g) => g.day === day);
      const before = i ? computePi(teams, games.filter((g) => g.day < day).map(toPi), s) : null;
      const piOf = (id: string) => before?.get(id)?.pi ?? PI_START;
      const odds = (g: QGame) => (before ? winOdds({ ...g.a, pi: piOf(g.a.id) }, { ...g.b, pi: piOf(g.b.id) }, s) : null);
      let fair: Fair | null = null;
      if (before) {
        fair = { even: 0, lopsided: 0, mismatch: 0, favoriteWon: 0, called: 0 };
        for (const g of list) {
          const o = odds(g)!;
          fair[fairness(o)]++;
          if (g.forfeit || g.scoreA === null || g.scoreB === null || g.scoreA === g.scoreB || Math.abs(o - 0.5) < 0.005) continue;
          fair.called++;
          if (o > 0.5 === g.scoreA > g.scoreB) fair.favoriteWon++;
        }
      }
      const groups = [...new Set(list.map((g) => groupOf(g.a)))];
      const key = (g: string) => list.find((x) => groupOf(x.a) === g)!.a;
      return {
        day,
        all: stats(list),
        levels: ["COMP", "REC"].flatMap((level) => {
          const l = list.filter((g) => g.a.level === level);
          return l.length ? [{ level, stats: stats(l) }] : [];
        }),
        fair,
        grades: groups
          .sort((x, y) => key(x).grade - key(y).grade || key(x).gender.localeCompare(key(y).gender) || key(x).level.localeCompare(key(y).level))
          .map((group) => ({ group, stats: stats(list.filter((g) => groupOf(g.a) === group)) })),
        blowouts: list
          .filter((g) => !g.forfeit && g.scoreA !== null && g.scoreB !== null && Math.abs(g.scoreA - g.scoreB) >= BLOWOUT)
          .map((g) => {
            const aWon = g.scoreA! > g.scoreB!;
            const o = odds(g);
            return {
              group: groupOf(g.a),
              winner: aWon ? g.a.name : g.b.name,
              loser: aWon ? g.b.name : g.a.name,
              score: aWon ? `${g.scoreA}–${g.scoreB}` : `${g.scoreB}–${g.scoreA}`,
              margin: Math.abs(g.scoreA! - g.scoreB!),
              odds: o === null ? null : Math.round((aWon ? o : 1 - o) * 100),
            };
          })
          .sort((x, y) => y.margin - x.margin)
          .slice(0, 8),
      };
    })
    .reverse();
}

// The League's programs being played (or ended in the last 2 weeks), each with its Game Days. Null: not theirs to see.
export async function gameQualityReport(q: Q, viewer: SessionUser, now: Date): Promise<{ program: string; days: QDay[] }[] | null> {
  if (!(await seesSchedule(q, viewer))) return null;
  const today = easternDate(now);
  const programs = (
    await q.query<{ id: string; name: string }>(
      "select id::text, name from scenic_programs where kind = 'League' and starts_on <= $1::date and ends_on >= $1::date - 14 order by starts_on, name",
      [today],
    )
  ).rows;
  const out = await Promise.all(
    programs.map(async (p) => {
      const [s, r] = await Promise.all([
        piSettings(q, p.id),
        q.query<{ day: string; a: string; an: string; ag: number; al: string; agen: string; b: string; bn: string; bg: number; bl: string; bgen: string; sa: number | null; sb: number | null; forfeit: "a" | "b" | null }>(
          `select m.day::text as day, m.team_a::text as a, ta.name as an, ta.grade as ag, ta.level as al, ta.gender as agen,
                  m.team_b::text as b, tb.name as bn, tb.grade as bg, tb.level as bl, tb.gender as bgen, m.score_a as sa, m.score_b as sb, m.forfeit
             from scenic_matchups m join scenic_teams ta on ta.id = m.team_a join scenic_teams tb on tb.id = m.team_b
            where m.program_id = $1 and (m.score_a is not null or m.forfeit is not null)
              and ta.name not like '%(DEV)' and tb.name not like '%(DEV)'
            order by m.day, m.starts nulls last, m.id`,
          [p.id],
        ),
      ]);
      const games: QGame[] = r.rows.map((x) => ({
        day: x.day,
        a: { id: x.a, name: x.an, grade: x.ag, level: x.al, gender: x.agen },
        b: { id: x.b, name: x.bn, grade: x.bg, level: x.bl, gender: x.bgen },
        scoreA: x.sa,
        scoreB: x.sb,
        forfeit: x.forfeit,
      }));
      return { program: p.name, days: gameQuality(games, s) };
    }),
  );
  return out.filter((p) => p.days.length);
}
