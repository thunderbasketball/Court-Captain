// When a team's games on a Game Day were posted, and what has really changed (SPEC.md section 14; Earl, Dec 10 and 19):
// from the copy of the schedule kept at each publish (lib/schedule-snapshots). Posted is when its games as they're
// published now were first published: unpublishing and publishing the same games again doesn't move it; a real change
// (time, place, opponent, home or away, a game added or taken off) moves it to when that change was published.
import { snapshotGames, type SnapGame } from "./schedule-snapshots";
import type { Queryable } from "./sql";

type Q = Pick<Queryable, "query">;
export type Copy = { at: Date; games: SnapGame[] };
// posted: when its games as last published were first published. changed: the latest real change: when it was posted
// (null: while published, since the last copy) and what.
export type TeamHistory = { posted: Date; changed: { at: Date | null; what: string[] } | null };

const clock = (t: string | null) => {
  if (!t) return "no time";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const place = (g: SnapGame) => (g.gym ? `${g.gym}${g.court && g.court !== "Main" ? `, ${g.court}` : ""}` : "no gym");
type Mine = { id: string; starts: string | null; place: string; opponent: string; home: boolean };
const mineOf = (games: SnapGame[], team: string): Mine[] =>
  games
    .filter((g) => g.home === team || g.away === team)
    .map((g) => ({ id: g.id, starts: g.starts, place: place(g), opponent: g.home === team ? g.away : g.home, home: g.home === team }))
    .sort((a, b) => (a.starts ?? "99").localeCompare(b.starts ?? "99") || a.opponent.localeCompare(b.opponent));
// A matchup made again has a new id, so a game is the same when what's posted is the same.
const same = (a: Mine[], b: Mine[]) => JSON.stringify(a.map((g) => ({ ...g, id: "" }))) === JSON.stringify(b.map((g) => ({ ...g, id: "" })));

// What changed, a line per game.
function whatChanged(was: Mine[], now: Mine[]): string[] {
  const left = was.filter((g) => !now.some((n) => same([g], [n])));
  const fresh = now.filter((x) => !was.some((g) => same([g], [x])));
  // Each new version of a game with the one it was: the same matchup, else the same opponent, else the same time, else any left.
  const pairs: [Mine | null, Mine][] = [];
  const rules: ((b: Mine, n: Mine) => boolean)[] = [(b, n) => b.id === n.id, (b, n) => b.opponent === n.opponent, (b, n) => b.starts === n.starts, () => true];
  for (const rule of rules)
    for (const n of [...fresh]) {
      const i = left.findIndex((b) => rule(b, n));
      if (i < 0) continue;
      pairs.push([left.splice(i, 1)[0], n]);
      fresh.splice(fresh.indexOf(n), 1);
    }
  for (const n of fresh) pairs.push([null, n]);
  const out: string[] = [];
  for (const [b, n] of pairs.sort(([, x], [, y]) => (x.starts ?? "99").localeCompare(y.starts ?? "99"))) {
    if (!b) {
      out.push(`game added, ${clock(n.starts)} vs ${n.opponent}`);
      continue;
    }
    const parts = [
      b.starts !== n.starts && `time ${clock(b.starts)} → ${clock(n.starts)}`,
      b.place !== n.place && `place ${b.place} → ${n.place}`,
      b.opponent !== n.opponent && `opponent ${b.opponent} → ${n.opponent}`,
      b.home !== n.home && `now ${n.home ? "home" : "away"}`,
    ].filter((x): x is string => !!x);
    out.push(`${b.starts === n.starts ? `${clock(n.starts)} game: ` : ""}${parts.join(", ")}`);
  }
  for (const b of left) out.push(`game taken off, ${clock(b.starts)} vs ${b.opponent}`);
  return out;
}

// Pure: a team's history from one Game Day's copies (oldest first) and its games now. Null: never in one.
// `names`: every team's name now; a name in a copy that's gone was a rename, not another team.
export function teamHistory(copies: Copy[], current: SnapGame[], team: string, names: Set<string>): TeamHistory | null {
  const byId = new Map(current.map((g) => [g.id, g]));
  const named = (g: SnapGame): SnapGame => {
    const n = byId.get(g.id);
    const fix = (old: string, side: "home" | "away") => (n && old !== "TBD" && !names.has(old) ? n[side] : old);
    return { ...g, home: fix(g.home, "home"), away: fix(g.away, "away") };
  };
  const all = copies.map((c) => ({ at: c.at as Date | null, mine: mineOf(c.games.map(named), team) })).filter((v) => v.mine.length);
  if (!all.length) return null;
  const now = mineOf(current, team);
  if (now.length) all.push({ at: null, mine: now });
  // Only the versions that differ from the one before.
  const versions = all.filter((v, i) => !i || !same(all[i - 1].mine, v.mine));
  const last = versions[versions.length - 1];
  // The latest version that was published (a change made since the last publish isn't posted yet).
  const shown = [...versions].reverse().find((v) => v.at) ?? versions[0];
  return {
    posted: shown.at!,
    changed: versions.length > 1 ? { at: last.at, what: whatChanged(versions[versions.length - 2].mine, last.mine) } : null,
  };
}

// The same for many teams' Game Days: "<program>|<day>|<team id>" → its history there.
export async function teamHistories(q: Q, list: readonly { program: string; day: string; team: string; name: string }[]): Promise<Map<string, TeamHistory>> {
  const out = new Map<string, TeamHistory>();
  if (!list.length) return out;
  const [snaps, names] = await Promise.all([
    q.query<{ program: string; day: string; level: string; at: Date; games: SnapGame[] }>(
      `select s.program_id::text as program, x.day::text, s.level, s.published_at as at,
              (select coalesce(jsonb_agg(g), '[]') from jsonb_array_elements(s.games) g where g ->> 'date' = x.day::text) as games
         from (select distinct p, day from unnest($1::bigint[], $2::date[]) y (p, day)) x
         join schedule_snapshots s on s.program_id = x.p and x.day = any(s.days) order by s.published_at, s.id`,
      [list.map((x) => x.program), list.map((x) => x.day)],
    ),
    q.query<{ name: string }>("select distinct name from scenic_teams"),
  ]);
  const known = new Set(names.rows.map((x) => x.name));
  const streams = new Map<string, typeof snaps.rows>();
  for (const s of snaps.rows) {
    const key = `${s.program}|${s.day}|${s.level}`;
    streams.set(key, [...(streams.get(key) ?? []), s]);
  }
  for (const copies of streams.values()) {
    const { program, day, level } = copies[0];
    const current = await snapshotGames(q, program, [day], level);
    for (const t of list) {
      if (t.program !== program || t.day !== day) continue;
      const h = teamHistory(copies, current, t.name, known);
      if (!h) continue;
      const key = `${program}|${day}|${t.team}`;
      const was = out.get(key); // an extra game at the other level: both
      out.set(key, was ? { posted: was.posted < h.posted ? was.posted : h.posted, changed: later(was.changed, h.changed) } : h);
    }
  }
  return out;
}

// The later of two changes (one since the last copy, with no time, is the latest).
export function later(a: TeamHistory["changed"], b: TeamHistory["changed"]): TeamHistory["changed"] {
  if (!a || !b) return a ?? b;
  return !a.at ? a : !b.at ? b : a.at > b.at ? a : b;
}
