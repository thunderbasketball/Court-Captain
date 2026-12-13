// The Power Index (PI, 0–1000; SPEC.md section 13): each team's strength in one program, worked out again from all of
// that program's scored games whenever a score is entered (stored in scenic_pi). Everyone starts at 500.
// Rebuilt Dec 6 (Earl): each game (in date and time order) moves points from the loser to the winner:
// - Beating a strong team counts more than beating a weak one: the expected result comes from the two PIs (Elo: 400
//   points apart ≈ 10 to 1), so an upset moves the most and an expected win little.
// - Only differences adjust it, never the grade itself: the opponent counts `gradePoints` stronger for each grade
//   older, and `levelPoints` stronger for COMP against REC.
// - Tough, close wins count more than blowouts: a win by 5 or less earns 1.25×, a blowout (more than `marginCap`)
//   0.75×; a close loss costs 0.75×. A forfeit counts 1×. Brackets games weigh `bracketWeight` (1.25×).
// Shown: pulled toward 500 while a team has few games (games ÷ (games + 1)), plus
// - Margin, counting most early (Earl, Dec 12: in week 2, PI with it picked 75% of winners against 65% without): its
//   average margin a game, each capped at ±`MARGIN_CAP`, times `MARGIN_POINTS` × 3 ÷ (games + 2) (4 a point after 1
//   game, 2 after 4, 1 after 10); forfeits left out;
// - Strength of schedule: its opponents' strength (⅔) and its opponents' opponents' (⅓), from everyone's PI now (grade
//   and level differences included), a fifth of how far that is from 500;
// - Consistency (3+ games): how steady its results are against what was expected, up to +20 when steady and down to
//   −20 when it swings between surprises (the credit only while playing at or above what's expected).
// Kept within 0–1000.
import type { PoolClient } from "pg";
import type { Queryable } from "./sql";

export type PiSettings = { gradePoints: number; levelPoints: number; marginCap: number; bracketWeight: number };
export const PI_DEFAULTS: PiSettings = { gradePoints: 50, levelPoints: 100, marginCap: 15, bracketWeight: 1.25 };
export const PI_START = 500;
const K = 80; // points a game between even teams can move (before the weights): ±40 for an even game
const CLOSE = 5; // a win by this many points or fewer is a close game
const STEADY = 0.35; // the swing (standard deviation of result minus expected) that counts as neither steady nor not
const CONSISTENCY = 20; // most points consistency adds or takes away
export const MARGIN_CAP = 25; // a game's margin counts up to this many points either way
export const MARGIN_POINTS = 4; // points a point of average margin adds after 1 game (fading as games are played)

export type PiTeam = { id: string; grade: number; level: string };
export type PiGame = {
  a: PiTeam;
  b: PiTeam;
  scoreA: number | null;
  scoreB: number | null;
  forfeit: "a" | "b" | null; // the side that forfeited
  bracket: boolean;
};
export type PiResult = { pi: number; wins: number; losses: number; games: number };

// How much stronger `them` counts than `me`: their grades older, and COMP against REC.
const offset = (me: PiTeam, them: PiTeam, s: PiSettings) =>
  s.gradePoints * (them.grade - me.grade) + s.levelPoints * ((them.level === "COMP" ? 1 : 0) - (me.level === "COMP" ? 1 : 0));

// A's chance of beating B from their Power Indexes now (Elo, the same as the PI itself: 400 points apart ≈ 10 to 1), an
// older grade and COMP counting stronger. For the odds of winning on matchups (Earl, Dec 12).
export function winOdds(a: PiTeam & { pi: number }, b: PiTeam & { pi: number }, s: Pick<PiSettings, "gradePoints" | "levelPoints">): number {
  return 1 / (1 + 10 ** ((b.pi + offset(a, b, s as PiSettings) - a.pi) / 400));
}
// How fair a game looks from its favorite's chance: even (up to 65%), lopsided (up to 80%), a mismatch (more).
export const fairness = (odds: number): "even" | "lopsided" | "mismatch" => {
  const fav = Math.max(odds, 1 - odds);
  return fav <= 0.65 ? "even" : fav <= 0.8 ? "lopsided" : "mismatch";
};

// How much a game counts for each side: close wins most, blowouts least; a close loss costs less.
export function gameWeights(margin: number | null, s: PiSettings): { win: number; loss: number } {
  if (margin === null) return { win: 1, loss: 1 }; // a forfeit
  if (margin <= CLOSE) return { win: 1.25, loss: 0.75 };
  if (margin > s.marginCap) return { win: 0.75, loss: 1 };
  return { win: 1, loss: 1 };
}

const mean = (xs: number[]) => xs.reduce((n, x) => n + x, 0) / xs.length;

// Pure: consistency points from each game's result minus what was expected (1 a win, 0 a loss): 3+ games, up to +20
// when steady (only while at or above what's expected), down to −20 when it swings; grows with games played.
export function consistency(surprise: number[]): number {
  const games = surprise.length;
  if (games < 3) return 0;
  const m = mean(surprise);
  const sd = Math.sqrt(mean(surprise.map((d) => (d - m) ** 2)));
  const steady = Math.max(-1, Math.min(1, (STEADY - sd) / STEADY)) * CONSISTENCY * (games / (games + 2));
  return steady > 0 && m < 0 ? 0 : steady;
}

// Pure: every team's PI from the games in order (scored or forfeited ones; others are skipped).
export function computePi(teams: string[], games: PiGame[], s: PiSettings = PI_DEFAULTS): Map<string, PiResult> {
  const r = new Map<string, number>(teams.map((t) => [t, PI_START]));
  type Rec = { w: number; l: number; opp: { id: string; offset: number }[]; surprise: number[]; margins: number[] };
  const rec = new Map<string, Rec>(teams.map((t) => [t, { w: 0, l: 0, opp: [], surprise: [], margins: [] }]));
  for (const g of games) {
    const decided = g.forfeit !== null || (g.scoreA !== null && g.scoreB !== null);
    if (!decided) continue;
    for (const t of [g.a.id, g.b.id]) {
      if (!r.has(t)) r.set(t, PI_START);
      if (!rec.has(t)) rec.set(t, { w: 0, l: 0, opp: [], surprise: [], margins: [] });
    }
    const ra = r.get(g.a.id)!;
    const rb = r.get(g.b.id)!;
    // A's result: 1 win, 0 loss, ½ a tie.
    const sa = g.forfeit ? (g.forfeit === "a" ? 0 : 1) : g.scoreA! > g.scoreB! ? 1 : g.scoreA! < g.scoreB! ? 0 : 0.5;
    const ea = 1 / (1 + 10 ** ((rb + offset(g.a, g.b, s) - ra) / 400));
    const w = gameWeights(g.forfeit ? null : Math.abs(g.scoreA! - g.scoreB!), s);
    const base = K * (g.bracket ? s.bracketWeight : 1) * (sa - ea); // A's gain (negative: A's loss)
    // The winner gains its weight, the loser loses its; a tie moves the plain amount.
    const aMove = sa === 0.5 ? base : base > 0 ? base * w.win : base * w.loss;
    const bMove = sa === 0.5 ? -base : base > 0 ? -base * w.loss : -base * w.win;
    r.set(g.a.id, ra + aMove);
    r.set(g.b.id, rb + bMove);
    const A = rec.get(g.a.id)!;
    const B = rec.get(g.b.id)!;
    A.opp.push({ id: g.b.id, offset: offset(g.a, g.b, s) });
    B.opp.push({ id: g.a.id, offset: offset(g.b, g.a, s) });
    A.surprise.push(sa - ea);
    B.surprise.push(ea - sa);
    if (!g.forfeit) {
      const m = Math.max(-MARGIN_CAP, Math.min(MARGIN_CAP, g.scoreA! - g.scoreB!));
      A.margins.push(m);
      B.margins.push(-m);
    }
    if (sa === 1) {
      A.w++;
      B.l++;
    } else if (sa === 0) {
      A.l++;
      B.w++;
    }
  }
  // Opponents' strength from everyone's PI now (grade and level differences included), then opponents' opponents'.
  const oppAvg = new Map<string, number>();
  for (const [t, x] of rec) if (x.opp.length) oppAvg.set(t, mean(x.opp.map((o) => r.get(o.id)! + o.offset)));
  const out = new Map<string, PiResult>();
  for (const [t, raw] of r) {
    const x = rec.get(t)!;
    const games = x.opp.length;
    const shrunk = PI_START + (raw - PI_START) * (games / (games + 1));
    let sos = 0;
    if (games) {
      const theirs = x.opp.map((o) => oppAvg.get(o.id)).filter((v): v is number => v !== undefined);
      const strength = theirs.length ? (2 * oppAvg.get(t)! + mean(theirs)) / 3 : oppAvg.get(t)!;
      sos = (strength - PI_START) / 5;
    }
    const steady = consistency(x.surprise);
    const margin = x.margins.length ? mean(x.margins) * MARGIN_POINTS * (3 / (games + 2)) : 0;
    out.set(t, { pi: Math.round(Math.max(0, Math.min(1000, shrunk + sos + steady + margin))), wins: x.w, losses: x.l, games });
  }
  return out;
}

// A program's PI settings (its gear; defaults until changed).
export async function piSettings(q: Pick<Queryable, "query">, programId: string): Promise<PiSettings & { setBy: string | null }> {
  const r = await q.query<PiSettings & { setBy: string | null }>(
    `select pi_grade_points as "gradePoints", pi_level_points as "levelPoints", pi_margin_cap as "marginCap",
            pi_bracket_weight::float as "bracketWeight", pi_set_by as "setBy" from scenic_programs where id = $1`,
    [programId],
  );
  return r.rows[0] ?? { ...PI_DEFAULTS, setBy: null };
}

// Work a program's PIs out again from all its scored games and store them (every registered team; none played: 500).
// Runs in the caller's transaction (after a score is saved).
export async function recomputePi(q: PoolClient, programId: string, now: Date): Promise<void> {
  const res = await programPi(q, programId);
  await q.query("delete from scenic_pi where program_id = $1", [programId]);
  for (const [team, p] of res)
    await q.query(
      "insert into scenic_pi (program_id, team_id, pi, wins, losses, games, updated_at) values ($1, $2, $3, $4, $5, $6, $7)",
      [programId, team, p.pi, p.wins, p.losses, p.games, now],
    );
}

// A program's PIs from all its scored games, read only (nothing saved).
export async function programPi(q: Pick<Queryable, "query">, programId: string): Promise<Map<string, PiResult>> {
  const s = await piSettings(q, programId);
  const teams = (
    await q.query<{ id: string }>("select team_id::text as id from scenic_registrations where program_id = $1 and removed_by is null", [programId])
  ).rows.map((t) => t.id);
  const g = await q.query<{
    a: string;
    a_grade: number;
    a_level: string;
    b: string;
    b_grade: number;
    b_level: string;
    score_a: number | null;
    score_b: number | null;
    forfeit: "a" | "b" | null;
    bracket: boolean;
  }>(
    `select m.team_a::text as a, ta.grade as a_grade, ta.level as a_level, m.team_b::text as b, tb.grade as b_grade, tb.level as b_level,
            m.score_a, m.score_b, m.forfeit,
            exists (select 1 from program_game_days d join game_days gd on gd.id = d.game_day_id
                     where d.program_id = m.program_id and d.kind = 'bracket' and gd.day = m.day) as bracket
       from scenic_matchups m join scenic_teams ta on ta.id = m.team_a join scenic_teams tb on tb.id = m.team_b
      where m.program_id = $1 and (m.score_a is not null or m.forfeit is not null)
      order by m.day, m.starts nulls last, m.id`,
    [programId],
  );
  return computePi(
    teams,
    g.rows.map((x) => ({
      a: { id: x.a, grade: x.a_grade, level: x.a_level },
      b: { id: x.b, grade: x.b_grade, level: x.b_level },
      scoreA: x.score_a,
      scoreB: x.score_b,
      forfeit: x.forfeit,
      bracket: x.bracket,
    })),
    s,
  );
}
