// 📰 Published Games report (SPEC.md section 14; Earl, Dec 10): for each Game Day, every time its REC or COMP schedule was
// published, oldest first. The first lists all its games; each one after, only what changed from the one before. Each team
// on a game: ✓ its coaches confirmed it as it is now, or ✓ did before it changed. From the copy kept at each publish
// (lib/schedule-snapshots). Those who see the Scheduler only.
import type { SessionUser } from "./auth/service";
import { CONFIRMERS_SQL } from "./coach-checkin";
import { whenLabel } from "./coach-use";
import { confirmedSides } from "./game-confirm-sides";
import { compare, snapshotGames, type SnapGame } from "./schedule-snapshots";
import { seesSchedule } from "./scenic-programs";
import type { Queryable } from "./sql";
import { easternDate } from "./time";

type Q = Pick<Queryable, "query">;
// now: confirmed as the game is now; was: confirmed this version, which has changed since; no: neither.
export type Ok = "now" | "was" | "no";
export type PubGame = { date: string; starts: string | null; place: string; group: string; home: string; away: string; homeOk: Ok; awayOk: Ok; current: boolean };
export type PubChange = { kind: "added" | "removed" | "changed"; game: PubGame; what: string[] };
// at null: changed since the last publish, without publishing again.
export type Publish = { key: string; level: string; at: string | null; by: string; first: boolean; games: PubGame[]; changes: PubChange[] };
export type PublishedDayRow = { programId: string; program: string; day: string; publishes: number; games: number };
export type PublishedDay = { publishes: Publish[]; down: string[]; games: number; both: number; one: number };
type Copy = { id: string; level: string; by: string; at: Date; games: SnapGame[] };

const pair = (g: SnapGame) => `${g.date}|${[g.home, g.away].sort().join("|")}`;
const same = (a: SnapGame, b: SnapGame) => a.date === b.date && a.starts === b.starts && a.gym === b.gym && a.court === b.court && a.home === b.home && a.away === b.away;

// Pure: what changed from one version to the next, a game each. A matchup made again has a new id: the same two teams
// that day are the same game.
export function versionChanges(was: SnapGame[], now: SnapGame[]): { kind: PubChange["kind"]; game: SnapGame; what: string[] }[] {
  const ids = new Set(now.map((g) => g.id));
  const left = was.filter((g) => !ids.has(g.id));
  const before = new Map(was.map((g) => [g.id, g]));
  const out: { kind: PubChange["kind"]; game: SnapGame; what: string[] }[] = [];
  for (const n of now) {
    let b = before.get(n.id);
    if (!b) {
      const i = left.findIndex((g) => pair(g) === pair(n));
      if (i >= 0) b = left.splice(i, 1)[0];
    }
    if (!b) out.push({ kind: "added", game: n, what: [] });
    else for (const c of compare([{ ...b, id: n.id }], [n])) out.push({ kind: "changed", game: n, what: c.what });
  }
  for (const b of left) out.push({ kind: "removed", game: b, what: [] });
  return out;
}

// The League's Game Days that have been published, latest first. Null: not someone who sees the Scheduler.
export async function publishedDays(q: Q, viewer: SessionUser, now: Date): Promise<PublishedDayRow[] | null> {
  if (!(await seesSchedule(q, viewer))) return null;
  const r = await q.query<PublishedDayRow>(
    `select s.program_id::text as "programId", p.name as program, s.day::text as day, count(*)::int as publishes,
            (select coalesce(sum(jsonb_array_length(x.games)), 0)::int
               from (select distinct on (l.level) l.games from schedule_snapshots l where l.program_id = s.program_id and l.day = s.day
                      order by l.level, l.published_at desc, l.id desc) x) as games
       from schedule_snapshots s join scenic_programs p on p.id = s.program_id
      where p.ends_on >= $1::date
      group by s.program_id, p.name, s.day order by s.day desc, p.name`,
    [easternDate(now)],
  );
  return r.rows;
}

// One Game Day's publishes. Null: not someone who sees the Scheduler.
export async function publishedDay(q: Q, viewer: SessionUser, programId: string, day: string): Promise<PublishedDay | null> {
  if (!(await seesSchedule(q, viewer))) return null;
  const empty = { publishes: [], down: [], games: 0, both: 0, one: 0 };
  if (!/^\d{1,18}$/.test(programId) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return empty;
  const snaps = (
    await q.query<Copy & { days: string[] }>(
      `select id::text, level, days::text[] as days, games, published_by as by, published_at as at from schedule_snapshots
        where program_id = $1 and day = $2::date order by published_at, id`,
      [programId, day],
    )
  ).rows;
  if (!snaps.length) return empty;
  const levels = [...new Set(snaps.map((s) => s.level))];
  const nowOf = new Map<string, SnapGame[]>();
  for (const l of levels) nowOf.set(l, await snapshotGames(q, programId, [...new Set(snaps.filter((s) => s.level === l).flatMap((s) => s.days))], l));
  const current = [...nowOf.values()].flat();
  const ids = [...new Set([...current.map((g) => g.id), ...snaps.flatMap((s) => s.games.map((g) => g.id))])];
  const [sides, teams, seen, names, up] = await Promise.all([
    confirmedSides(q, current.map((g) => g.id)),
    q.query<{ id: string; home: string | null; away: string | null }>(
      `select id::text, (case when coalesce(home_side, 'a') = 'a' then team_a else team_b end)::text as home,
              (case when coalesce(home_side, 'a') = 'a' then team_b else team_a end)::text as away
         from scenic_matchups where id = any($1::bigint[])`,
      [current.map((g) => g.id)],
    ),
    // Each coach's ✓ as the game was then ("day|time|court|opponent|home").
    q.query<{ id: string; team: string; other: string; day: string; starts: string; home: string }>(
      `with k as (${CONFIRMERS_SQL})
       select g.matchup_id::text as id, t.name as team, coalesce(o.name, 'TBD') as other, split_part(g.info, '|', 1) as day,
              split_part(g.info, '|', 2) as starts, split_part(g.info, '|', 5) as home
         from coach_game_seen g join k on k.coach = g.coach_id join scenic_teams t on t.id = k.team
         left join scenic_teams o on o.id::text = split_part(g.info, '|', 4)
        where g.matchup_id = any($1::bigint[])`,
      [ids],
    ),
    q.query<{ name: string }>("select distinct name from scenic_teams"),
    q.query<{ level: string }>("select distinct level from scenic_published_schedules where program_id = $1 and day = $2::date", [programId, day]),
  ]);
  const known = new Set(names.rows.map((x) => x.name));
  const byId = new Map(current.map((g) => [g.id, g]));
  // A name in a copy that's gone was a rename, not another team.
  const named = (g: SnapGame): SnapGame => {
    const n = byId.get(g.id);
    const fix = (old: string, side: "home" | "away") => (n && old !== "TBD" && !known.has(old) ? n[side] : old);
    return { ...g, home: fix(g.home, "home"), away: fix(g.away, "away") };
  };
  const team = new Map(teams.rows.map((t) => [t.id, t]));
  const seenKeys = new Set(seen.rows.map((s) => [s.id, s.team, s.other, s.day, s.starts, s.home].join("|")));
  const out = (g: SnapGame): PubGame => {
    const is = current.find((n) => same(n, g));
    const ok = (side: "home" | "away"): Ok => {
      if (is) return sides.has(`${is.id}:${team.get(is.id)?.[side]}`) ? "now" : "no";
      const [me, other] = side === "home" ? [g.home, g.away] : [g.away, g.home];
      return seenKeys.has([g.id, me, other, g.date, g.starts ?? "-", String(side === "home")].join("|")) ? "was" : "no";
    };
    return {
      date: g.date,
      starts: g.starts,
      place: g.gym ? `${g.gym}${g.court && g.court !== "Main" ? `, ${g.court}` : ""}` : "no gym yet",
      group: g.group,
      home: g.home,
      away: g.away,
      homeOk: ok("home"),
      awayOk: ok("away"),
      current: !!is,
    };
  };
  const last = new Map<string, SnapGame[]>();
  const publishes: Publish[] = [];
  const add = (key: string, level: string, at: string | null, by: string, games: SnapGame[]) => {
    const was = last.get(level);
    last.set(level, games);
    const changes = was ? versionChanges(was, games).map((c) => ({ ...c, game: out(c.game) })) : [];
    changes.sort((a, b) => a.game.date.localeCompare(b.game.date) || (a.game.starts ?? "99").localeCompare(b.game.starts ?? "99"));
    if (at || changes.length) publishes.push({ key, level, at, by, first: !was, games: was ? [] : games.map(out), changes });
  };
  for (const s of snaps) add(s.id, s.level, whenLabel(s.at), s.by, s.games.map(named));
  const live = new Set(up.rows.map((x) => x.level));
  for (const l of levels) if (live.has(l)) add(`now-${l}`, l, null, "", nowOf.get(l)!);
  const shown = levels.filter((l) => live.has(l)).flatMap((l) => nowOf.get(l)!.map(out));
  const good = (g: PubGame) => [g.homeOk, g.awayOk].filter((x) => x === "now").length;
  const teamsIn = (g: PubGame) => (g.away === "TBD" ? 1 : 2);
  return {
    publishes,
    down: levels.filter((l) => !live.has(l)),
    games: shown.length,
    both: shown.filter((g) => good(g) >= teamsIn(g)).length,
    one: shown.filter((g) => good(g) > 0 && good(g) < teamsIn(g)).length,
  };
}
