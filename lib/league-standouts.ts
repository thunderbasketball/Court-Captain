// The public League page's spotlight (Earl, Dec 20): the standings of the teams a device follows, and League Standouts,
// each division's (and level's) best offense (most points scored a game) and best defense (fewest allowed), from the
// published scores. Pure: it reads a public League (lib/public-league.ts), so it shows nothing the public page doesn't.
import type { PublicDay, PublicGroup } from "./public-league";

export const MIN_GAMES = 2; // a standout has played at least this many scored games
export type Standout = { id: string; name: string; games: number; avg: number }; // avg: points a game, 1 decimal
export type DivisionStandouts = { key: string; division: string; level: string; offense: Standout | null; defense: Standout | null; teamIds: string[] };

// Every team's scored games (forfeits and games without both scores left out): points for and against.
export type TeamTotals = { games: number; scored: number; allowed: number; oppPi: number | null };
// Each team's points for and against, and its opponents' Power Index: the average PI (now) of the teams it has played
// (every game with a final, forfeits too; Earl, Dec 20: how strong a schedule each team has had).
export function teamTotals(groups: PublicGroup[], schedule: PublicDay[] | null): Record<string, TeamTotals> {
  const pi = new Map(groups.flatMap((g) => g.teams.map((t) => [t.id, t.pi] as const)));
  const opp = new Map<string, number[]>();
  for (const d of schedule ?? [])
    for (const g of d.games) {
      if (!g.final || !g.homeId || !g.awayId) continue;
      for (const [me, them] of [[g.homeId, g.awayId], [g.awayId, g.homeId]] as const) {
        const p = pi.get(them);
        if (p !== undefined) opp.set(me, [...(opp.get(me) ?? []), p]);
      }
    }
  const t = totals(schedule);
  const out: Record<string, TeamTotals> = {};
  for (const id of new Set([...t.keys(), ...opp.keys()])) {
    const x = t.get(id) ?? { games: 0, scored: 0, allowed: 0 };
    const o = opp.get(id);
    out[id] = { ...x, oppPi: o?.length ? Math.round(o.reduce((a, b) => a + b, 0) / o.length) : null };
  }
  return out;
}
function totals(schedule: PublicDay[] | null) {
  const t = new Map<string, { games: number; scored: number; allowed: number }>();
  const add = (id: string | null, scored: number, allowed: number) => {
    if (!id) return;
    const x = t.get(id) ?? { games: 0, scored: 0, allowed: 0 };
    x.games += 1;
    x.scored += scored;
    x.allowed += allowed;
    t.set(id, x);
  };
  for (const d of schedule ?? [])
    for (const g of d.games) {
      const f = g.final;
      if (!f || f.forfeit || f.home == null || f.away == null) continue;
      add(g.homeId, f.home, f.away);
      add(g.awayId, f.away, f.home);
    }
  return t;
}

const round = (n: number) => Math.round(n * 10) / 10;

// Each division and level (in the League's order: "Boys 4th–5th" COMP, then REC…), its best offense and best defense.
// Ties go to more games played, then the name.
export function leagueStandouts(groups: PublicGroup[], schedule: PublicDay[] | null): DivisionStandouts[] {
  const t = totals(schedule);
  const out = new Map<string, DivisionStandouts & { teams: { id: string; name: string }[] }>();
  for (const g of groups) {
    const key = `${g.division}|${g.level}`;
    const d = out.get(key) ?? { key, division: g.division, level: g.level, offense: null, defense: null, teamIds: [], teams: [] };
    for (const x of g.teams) {
      d.teamIds.push(x.id);
      d.teams.push({ id: x.id, name: x.name });
    }
    out.set(key, d);
  }
  const list: DivisionStandouts[] = [];
  for (const { teams, ...d } of out.values()) {
    const played = teams
      .map((x) => ({ ...x, s: t.get(x.id) }))
      .filter((x): x is { id: string; name: string; s: { games: number; scored: number; allowed: number } } => !!x.s && x.s.games >= MIN_GAMES)
      .map((x) => ({ id: x.id, name: x.name, games: x.s.games, off: x.s.scored / x.s.games, def: x.s.allowed / x.s.games }));
    const pick = (better: (a: (typeof played)[number], b: (typeof played)[number]) => number) => [...played].sort((a, b) => better(a, b) || b.games - a.games || a.name.localeCompare(b.name))[0];
    const o = pick((a, b) => b.off - a.off);
    const df = pick((a, b) => a.def - b.def);
    list.push({
      ...d,
      offense: o ? { id: o.id, name: o.name, games: o.games, avg: round(o.off) } : null,
      defense: df ? { id: df.id, name: df.name, games: df.games, avg: round(df.def) } : null,
    });
  }
  return list.filter((d) => d.offense || d.defense);
}

// The grades the followed teams play in (each once, in the League's order).
export function followedGroups(groups: PublicGroup[], ids: readonly string[]): PublicGroup[] {
  const set = new Set(ids);
  return groups.filter((g) => g.teams.some((x) => set.has(x.id)));
}

// Each team's results so far (Earl, Dec 20: tap a team in the standings to see them), oldest first: the date, the
// opponent, its score and theirs (null for a forfeit), and whether it won.
export type TeamResult = { date: string; opponent: string; us: number | null; them: number | null; won: boolean; forfeit: boolean };
export function teamResults(schedule: PublicDay[] | null): Record<string, TeamResult[]> {
  const out: Record<string, TeamResult[]> = {};
  for (const d of schedule ?? [])
    for (const g of d.games) {
      const f = g.final;
      if (!f || !g.homeId || !g.awayId) continue;
      for (const home of [true, false]) {
        const id = home ? g.homeId : g.awayId;
        const us = home ? f.home : f.away;
        const them = home ? f.away : f.home;
        const forfeit = !!f.forfeit;
        const won = forfeit ? f.forfeit !== (home ? "home" : "away") : (us ?? 0) > (them ?? 0);
        (out[id] ??= []).push({ date: d.date, opponent: home ? g.away : g.home, us: forfeit ? null : us, them: forfeit ? null : them, won, forfeit });
      }
    }
  return out;
}
