// Swap a team into another game in a published schedule (Earl, Dec 13): on a published game, ⇄ Swap on a team moves that
// team: it trades places with a team playing in another game that day ("I should be able to swap with anyone": nothing
// is refused, the best are marked). Both games keep everything else (time, court, home and away by position, officials);
// the tapped team's opponent stays and plays the team that comes in. Scored games and TBD or fill-in games never swap.
// Inside, "me" is the team that stays (the tapped team's opponent), "them" the tapped team, "z" the team it trades with,
// "w" z's opponent (the tapped team's new one). Best first, by meeting again this season (each new pair), another level,
// gender or division, more than a grade apart, the same organization, how fair both new games look by the Power Index
// (fairCost, as Create matchups), then grade. Schedule requests, League blocks and coach conflicts (a team, a coach or a
// binding in two games at once) are checked for every candidate; the best few also on the Grid (back to back at different gyms). A swap that breaks
// one is still made and says so. Coaches confirm again (their games changed). Admins and Schedulers only; who and when is
// recorded.
import type { Pool, PoolClient } from "pg";
import type { SessionUser } from "./auth/service";
import { piSettings, winOdds } from "./power-index";
import { fairCost, type MatchTeam } from "./scenic-matchups";
import { TEAM_COACHES, getProgram, isScheduler, teamsByDate, type DateTeam, type TeamCoach } from "./scenic-programs";
import { dayGrid, gridClash, lengthAt } from "./scenic-grid";
import { requestsOff, type AskedOff } from "./schedule-requests";
import { withTx } from "./sql";

type Deps = { pool: Pool; now: () => Date };
type Side = "a" | "b";
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const CHECKED = 5; // the best this many (with no other problem) are tried on the Grid when listed: coaches and teams at once
const BEST = 3; // marked ★ Best: the best that pass every check
const SAME_ORG = 1_000; // less than an unfair game (Dec 13: City of Chattanooga's many centers are one organization)

type Game = {
  id: string;
  program: string;
  day: string;
  division: string;
  a: string;
  b: string | null;
  fill: string | null;
  court: string | null;
  starts: string | null;
  published: boolean;
  scored: boolean;
  home: Side | null;
};
const GAME_COLS = `m.id::text, m.program_id::text as program, m.day::text, m.division_id::text as division, m.team_a::text as a, m.team_b::text as b,
  m.fill_team::text as fill, m.court_key as court, to_char(m.starts, 'HH24:MI') as starts, scenic_game_published(m.program_id, m.day, m.team_a) as published,
  (m.score_a is not null or m.forfeit is not null) as scored, m.home_side as home`;

export type SwapOdds = { left: number; fairness: "even" | "lopsided" | "mismatch" } | null; // the first-named team's chance, %
export type SwapOption = {
  matchupId: string; // the candidate's game
  teamId: string; // the candidate
  team: string; // the candidate (the new opponent)
  pi: number | null;
  odds: SwapOdds; // the team's game with them
  starts: string | null; // the candidate's game: where the old opponent goes
  otherGame: string; // "Old opponent vs Their opponent"
  otherOdds: SwapOdds;
  notes: string[]; // why it isn't perfect: met before, same organization (amber)
  warnings: string[]; // what it breaks: another level, gender or division, the Grid's checks (red)
  checked: boolean; // tried on the Grid (coaches and teams at once)
  best: boolean;
  // Its card's tint (Earl, Dec 13): best bold green; good green (fair, no notes); ok yellow (lopsided, or a note); poor red
  // (a mismatch); bad bold red (it breaks something: shouldn't happen).
  tier: "best" | "good" | "ok" | "poor" | "bad";
  group: string; // the candidate's division and grade group
};
export type SwapView = { team: string; opponent: string; odds: SwapOdds; options: SwapOption[] };

function oddsOf(x: MatchTeam, y: MatchTeam, edge: { gradePoints: number; levelPoints: number }): SwapOdds {
  if (x.pi === undefined || y.pi === undefined) return null;
  const p = winOdds({ id: x.id, grade: x.grade, level: x.level, pi: x.pi }, { id: y.id, grade: y.grade, level: y.level, pi: y.pi }, edge);
  const fav = Math.max(p, 1 - p);
  return { left: Math.round(p * 100), fairness: fav <= 0.65 ? "even" : fav <= 0.8 ? "lopsided" : "mismatch" };
}
const pairKey = (x: string, y: string) => (BigInt(x) < BigInt(y) ? `${x}-${y}` : `${y}-${x}`);

// Everything a swap needs, read once: the game, the day's teams, their games that day, past meetings, Power Indexes.
async function context(deps: Deps, viewer: SessionUser, matchupId: string, side: Side) {
  const g = (await deps.pool.query<Game>(`select ${GAME_COLS} from scenic_matchups m where m.id = $1`, [matchupId])).rows[0];
  if (!g) return { error: "That game was changed. Reload the page." };
  // Published or not (Earl, Dec 13: swap shows even when the schedule isn't published).
  if (g.scored) return { error: "That game has a score." };
  if (g.b === null || g.fill) return { error: "A game against TBD or with a team filling in can't swap." };
  const p = await getProgram(deps, viewer, g.program);
  const event = p && teamsByDate(p).find((e) => !e.bracket && e.date === g.day);
  if (!event) return { error: "That isn't one of this League's Game Days." };
  const day = new Map(event.teams.filter((t) => !t.removedBy && !t.out).map((t) => [t.teamId, t]));
  const me = day.get(side === "a" ? g.a : g.b);
  const them = day.get(side === "a" ? g.b : g.a);
  if (!me || !them) return { error: "That game's teams have changed. Reload the page." };
  const [games, met, pis, edge, grid, offs, placed] = await Promise.all([
    deps.pool.query<Game>(`select ${GAME_COLS} from scenic_matchups m where m.program_id = $1 and m.day = $2::date order by m.id`, [g.program, g.day]),
    deps.pool.query<{ a: string; b: string; n: number }>(
      `select team_a::text as a, team_b::text as b, count(*)::int as n from scenic_matchups
        where program_id = $1 and day <> $2::date and team_b is not null group by 1, 2`,
      [g.program, g.day],
    ),
    deps.pool.query<{ team: string; pi: number }>("select team_id::text as team, pi from scenic_pi where program_id = $1", [g.program]),
    piSettings(deps.pool, g.program),
    dayGrid(deps, viewer, g.day),
    requestsOff(deps.pool, g.day),
    // Every game on the Grid that day (any League), with each team's coaches: who is busy when (Dec 13: coach conflicts
    // checked for every candidate, not only the best few).
    deps.pool.query<{ id: string; starts: string; teams: string[]; coaches: { team: string; list: TeamCoach[] }[] }>(
      `select m.id::text, to_char(m.starts, 'HH24:MI') as starts, array_remove(array[m.team_a::text, m.team_b::text], null) as teams,
              (select json_agg(json_build_object('team', t.id::text, 'list', ${TEAM_COACHES})) from scenic_teams t where t.id in (m.team_a, m.team_b)) as coaches
         from scenic_matchups m where m.day = $1::date and m.starts is not null and m.court_key is not null`,
      [g.day],
    ),
  ]);
  const meets = new Map<string, number>();
  for (const r of met.rows) meets.set(pairKey(r.a, r.b), (meets.get(pairKey(r.a, r.b)) ?? 0) + r.n);
  const pi = new Map(pis.rows.map((r) => [r.team, r.pi]));
  const asTeam = (t: DateTeam): MatchTeam => ({ id: t.teamId, need: 0, club: t.from, grade: t.groupGrade, level: t.level, pi: pi.get(t.teamId) });
  const coachesOf = new Map<string, TeamCoach[]>();
  for (const r of placed.rows) for (const c of r.coaches ?? []) coachesOf.set(c.team, c.list ?? []);
  return { g, me, them, day, games: games.rows, meets, asTeam, edge, grid, offs, placed: placed.rows, coachesOf };
}

type Ctx = Exclude<Awaited<ReturnType<typeof context>>, { error: string }>;

// The candidates, best first, before the Grid's checks.
function ranked(c: Ctx) {
  const { g, me, them, day, games, meets, asTeam, edge, grid, offs, placed, coachesOf } = c;
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const span = (t: string) => [mins(t), mins(t) + (grid ? lengthAt(grid, t) : 60)] as const;
  // A team moved to another game's time: its own other games, or one of its coaches' other games, at the same time
  // (leaving out the two games being swapped). The coach's name, or the team's, when there's a clash.
  const busy = (t: DateTeam, starts: string | null, skip: string[]): string | null => {
    if (!starts) return null;
    const [s0, s1] = span(starts);
    const keys = new Map((coachesOf.get(t.teamId) ?? t.coaches ?? []).map((k) => [k.key, k.name]));
    for (const x of placed) {
      if (skip.includes(x.id)) continue;
      const [x0, x1] = span(x.starts);
      if (!(x0 < s1 && s0 < x1)) continue;
      if (x.teams.includes(t.teamId)) return `${t.name} already plays then`;
      for (const o of x.coaches ?? [])
        for (const k of o.list ?? []) if (keys.has(k.key)) return k.key.startsWith("b:") ? `${t.name} is bound to a team playing then (${k.name})` : `${k.name} already coaches a game then (${t.name})`;
    }
    return null;
  };
  // A team moved to another game's time: the schedule requests and League blocks it breaks there.
  const asked = (t: DateTeam, starts: string | null): string | null => {
    if (!starts || !grid) return null;
    const s0 = Number(starts.slice(0, 2)) * 60 + Number(starts.slice(3, 5));
    const s1 = s0 + lengthAt(grid, starts);
    const hit = (offs.get(t.teamId) ?? []).filter((b: AskedOff) => b.start < s1 && s0 < b.end);
    if (!hit.length) return null;
    const league = hit.every((b) => b.label.endsWith("(League)"));
    return `${t.name} ${league ? "is blocked" : "asked not to play"} ${hit.map((b) => b.label.replace(" (League)", "")).join(" and ")}${league ? " by the League" : ""}`;
  };
  const today = new Set(games.filter((x) => x.b).map((x) => pairKey(x.a, x.b!)));
  const out: { game: Game; side: Side; z: DateTeam; w: DateTeam; cost: number; notes: string[]; warnings: string[]; mismatch: boolean; lopsided: boolean }[] = [];
  const gender = (t: DateTeam) => t.divisionName.split(" ")[0];
  for (const x of games) {
    if (x.id === g.id || x.scored || x.b === null || x.fill) continue;
    for (const s of ["a", "b"] as const) {
      const z = day.get(s === "a" ? x.a : x.b);
      const w = day.get(s === "a" ? x.b : x.a);
      if (!z || !w || [me.teamId, them.teamId].includes(z.teamId) || [me.teamId, them.teamId].includes(w.teamId)) continue;
      const notes: string[] = [];
      const warnings: string[] = [];
      let cost = 0;
      for (const [p, q] of [
        [me, z],
        [them, w],
      ]) {
        if (today.has(pairKey(p.teamId, q.teamId))) warnings.push(`${p.name} and ${q.name} already play each other today`);
        if (p.level !== q.level) warnings.push(`${p.name} is ${p.level}, ${q.name} ${q.level}`);
        if (gender(p) !== gender(q) && gender(p) !== "Coed" && gender(q) !== "Coed") warnings.push(`${p.name} is ${gender(p)}, ${q.name} ${gender(q)}`);
        else if (p.divisionId !== q.divisionId) notes.push(`${q.name} is in ${q.divisionName}`);
        // More than a grade apart: shouldn't happen (a fill-in allows a grade at most).
        const gap = Math.abs(p.groupGrade - q.groupGrade);
        if (gap > 1) warnings.push(`${p.name} and ${q.name} are ${gap} grades apart`);
      }
      // The old opponent goes to the candidate's game time; the candidate comes to this game's time.
      for (const w0 of [asked(them, x.starts), asked(z, g.starts), busy(them, x.starts, [g.id, x.id]), busy(z, g.starts, [g.id, x.id])]) if (w0) warnings.push(w0);
      cost += warnings.length * 100_000_000 + notes.length * 50_000;
      for (const [p, q] of [
        [me, z],
        [them, w],
      ]) {
        const n = meets.get(pairKey(p.teamId, q.teamId)) ?? 0;
        if (n) notes.push(`${p.name} and ${q.name} already play ${n === 1 ? "once" : `${n} times`} this season`);
        if (p.from === q.from) notes.push(`${p.name} and ${q.name} are both ${p.from}`);
        cost += n * 1_000_000 + (p.from === q.from ? SAME_ORG : 0) + fairCost(asTeam(p), asTeam(q), edge) + Math.abs(p.groupGrade - q.groupGrade) * 20;
      }
      if (g.published && !x.published) notes.push("Its game isn't published");
      const fair = [oddsOf(asTeam(me), asTeam(z), edge), oddsOf(asTeam(them), asTeam(w), edge)].map((o) => o?.fairness);
      out.push({ game: x, side: s, z, w, cost, notes, warnings, mismatch: fair.includes("mismatch"), lopsided: fair.includes("lopsided") });
    }
  }
  return out.sort((p, q) => p.cost - q.cost || p.z.name.localeCompare(q.z.name));
}

// Make the swap in this transaction (both games), then check both new games as the Grid would. Null: fine.
async function apply(deps: Deps, viewer: SessionUser, q: PoolClient, c: Ctx, side: Side, x: Game, zSide: Side): Promise<string | null> {
  const { g, them, z } = { g: c.g, them: c.them, z: zSide === "a" ? x.a : x.b! };
  const by = `${viewer.firstName} ${viewer.lastName}`;
  const mine = side === "a" ? g.a : g.b!;
  const theirs = zSide === "a" ? x.b! : x.a;
  // A game keeps its teams in order (team_a the lower id, scenic_matchups_order) with home_side naming the home team: the
  // newcomer is home exactly when the team it replaces was.
  const put = async (game: Game, stays: string, leaves: string, comes: string) => {
    const homeTeam = (game.home ?? "a") === "a" ? game.a : game.b!;
    const home = homeTeam === leaves ? comes : stays;
    const [a, b] = BigInt(stays) < BigInt(comes) ? [stays, comes] : [comes, stays];
    await q.query("update scenic_matchups set team_a = $2, team_b = $3, home_side = $4, swapped_by = $5, swapped_at = $6 where id = $1", [
      game.id,
      a,
      b,
      home === a ? "a" : "b",
      by,
      deps.now(),
    ]);
  };
  // The opponent's spot in this game takes the candidate; the candidate's spot in its game takes the old opponent.
  await put(g, mine, them.teamId, z);
  await put(x, theirs, z, them.teamId);
  // Requests and League blocks are checked in ranked(); here the rest of the Grid's checks.
  if (!c.grid) return null;
  if (g.court && g.starts) {
    const clash = await gridClash(q, c.grid, { id: g.id, day: g.day, a: mine, b: z, court: g.court, starts: g.starts });
    if (clash) return clash;
  }
  if (x.court && x.starts) {
    const clash = await gridClash(q, c.grid, { id: x.id, day: x.day, a: theirs, b: them.teamId, court: x.court, starts: x.starts });
    if (clash) return clash;
  }
  return null;
}

// ⇄ Swap tapped on a team of a published game: the best new opponents (each checked against the Grid), and why the
// next best were left out.
export async function swapOptions(deps: Deps, viewer: SessionUser, matchupId: unknown, teamId: unknown): Promise<Result<{ view: SwapView }>> {
  if (!isId(matchupId) || !isId(teamId)) return { ok: false, message: "Pick a team." };
  if (!(await isScheduler(deps.pool, viewer))) return { ok: false, message: "Only a Scenic City Admin or Scheduler can do that." };
  // The tapped team is the one that moves (Earl, Dec 13): its opponent keeps the game and gets the new team.
  const moving = await sideOf(deps, matchupId, teamId);
  if (!moving) return { ok: false, message: "That game was changed. Reload the page." };
  const side = moving === "a" ? "b" : "a";
  const c = await context(deps, viewer, matchupId, side);
  if ("error" in c) return { ok: false, message: c.error! };
  const { me, them, asTeam, edge } = c;
  const list = ranked(c);
  const clashes = new Map<number, string>();
  const tried = new Set<number>();
  // The best few with no other problem tried on the Grid in a transaction that's always undone: nothing changes here.
  const client = await deps.pool.connect();
  try {
    await client.query("begin; set local idle_in_transaction_session_timeout = 60000");
    for (const [i, r] of list.entries()) {
      if (tried.size >= CHECKED) break;
      if (r.warnings.length) continue;
      tried.add(i);
      await client.query("savepoint try_swap");
      const clash = await apply(deps, viewer, client, c, side, r.game, r.side);
      await client.query("rollback to savepoint try_swap");
      if (clash) clashes.set(i, clash);
    }
  } finally {
    await client.query("rollback").catch(() => {});
    client.release();
  }
  // Nothing broken first, best first; then what breaks something.
  const all = list.map((r, i) => ({ r, checked: tried.has(i), warnings: clashes.has(i) ? [...r.warnings, clashes.get(i)!] : r.warnings }));
  all.sort((p, q) => Number(p.warnings.length > 0) - Number(q.warnings.length > 0));
  let best = 0;
  const options: SwapOption[] = all.map(({ r, checked, warnings }) => {
    const met = r.notes.some((n) => n.includes("already play"));
    const isBest = checked && !warnings.length && !r.mismatch && !met && best < BEST;
    if (isBest) best++;
    const tier: SwapOption["tier"] = warnings.length ? "bad" : isBest ? "best" : r.mismatch ? "poor" : r.lopsided || r.notes.length ? "ok" : "good";
    return {
      matchupId: r.game.id,
      teamId: r.z.teamId,
      team: r.z.name,
      pi: asTeam(r.z).pi ?? null,
      odds: oddsOf(asTeam(them), asTeam(r.w), edge), // the moving team in its new game
      starts: r.game.starts,
      otherGame: `${me.name} vs ${r.z.name}`, // the game it leaves, with this team in its place
      otherOdds: oddsOf(asTeam(me), asTeam(r.z), edge),
      notes: r.notes,
      warnings,
      checked,
      best: isBest,
      tier,
      group: r.z.group,
    };
  });
  return { ok: true, view: { team: them.name, opponent: me.name, odds: oddsOf(asTeam(them), asTeam(me), edge), options } };
}

// Which side of a game a team is on (the board may show them the other way round). Null: not in it.
async function sideOf(deps: Deps, matchupId: string, teamId: string): Promise<Side | null> {
  const r = (await deps.pool.query<{ a: string; b: string | null }>("select team_a::text as a, team_b::text as b from scenic_matchups where id = $1", [matchupId])).rows[0];
  return !r ? null : r.a === teamId ? "a" : r.b === teamId ? "b" : null;
}

// Swap: team `teamId` keeps its game `matchupId` and plays `otherTeam` of game `otherId` instead; its old opponent takes
// that team's place. Both games read again and locked here; refused only if either changed (Grid checks are said, not refused).
export async function swapOpponent(
  deps: Deps,
  viewer: SessionUser,
  matchupId: unknown,
  teamId: unknown,
  otherId: unknown,
  otherTeam: unknown,
): Promise<Result<{ team: string; into: string; opponent: string; keeper: string; warnings: string[] }>> {
  if (!isId(matchupId) || !isId(teamId) || !isId(otherId) || !isId(otherTeam) || matchupId === otherId) return { ok: false, message: "Pick a team to swap with." };
  if (!(await isScheduler(deps.pool, viewer))) return { ok: false, message: "Only a Scenic City Admin or Scheduler can do that." };
  const [moving, otherSide] = [await sideOf(deps, matchupId, teamId), await sideOf(deps, otherId, otherTeam)];
  if (!moving || !otherSide) return { ok: false, message: "Those games were changed. Reload the page." };
  const side = moving === "a" ? "b" : "a"; // the tapped team moves; its opponent keeps the game
  const c = await context(deps, viewer, matchupId, side);
  if ("error" in c) return { ok: false, message: c.error! };
  const pick = ranked(c).find((r) => r.game.id === otherId && r.side === otherSide);
  if (!pick) return { ok: false, message: "That team can't swap in here. Reload the page." };
  class Refused extends Error {}
  try {
    return await withTx(deps.pool, async (q) => {
      await q.query("select pg_advisory_xact_lock(hashtext('scenic-matchups:' || $1))", [c.g.program]);
      await q.query("select pg_advisory_xact_lock(hashtext('scenic-grid:' || $1))", [c.g.day]);
      const now = (await q.query<Game>(`select ${GAME_COLS} from scenic_matchups m where m.id = any($1::bigint[]) order by m.id for update`, [[matchupId, otherId]])).rows;
      const same = (x: Game | undefined, y: Game) => !!x && x.a === y.a && x.b === y.b && x.court === y.court && x.starts === y.starts && !x.scored && !x.fill;
      if (!same(now.find((x) => x.id === matchupId), c.g) || !same(now.find((x) => x.id === otherId), pick.game))
        throw new Refused("Those games were changed. Reload the page.");
      // Made even when it breaks a check (Earl: swap with anyone); what it breaks is said.
      const clash = await apply(deps, viewer, q, c, side, pick.game, otherSide);
      return { ok: true as const, team: c.them.name, into: pick.z.name, opponent: pick.w.name, keeper: c.me.name, warnings: clash ? [...pick.warnings, clash] : pick.warnings };
    });
  } catch (e) {
    if (e instanceof Refused) return { ok: false, message: e.message };
    throw e;
  }
}

