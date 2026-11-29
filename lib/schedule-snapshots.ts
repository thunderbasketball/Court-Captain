// Published schedule snapshots (SPEC.md section 13): each time a Game Day's REC or COMP schedule is published, a copy of
// its games then is kept (schedule_snapshots). The Scheduler lists them per Game Day, newest first, each with what has
// changed since (games added or removed, a new time, gym, court or opponent, home and away switched). Those who see the
// Scheduler only.
import type { SessionUser } from "./auth/service";
import { PLACE_SQL } from "./scenic-games";
import { seesSchedule } from "./scenic-programs";
import { gradeLabel } from "./scenic-teams";
import type { Queryable } from "./sql";

type Q = Pick<Queryable, "query">;
export type SnapGame = { id: string; date: string; starts: string | null; gym: string | null; court: string | null; group: string; home: string; away: string };
export type SnapChange = { kind: "added" | "removed" | "changed"; game: string; when: string; what: string[] };
export type Snapshot = { id: string; level: string; by: string; at: string; games: SnapGame[]; changes: SnapChange[] };

const timeText = (t: string | null) => {
  if (!t) return "no time yet";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const place = (g: SnapGame) => (g.gym ? `${g.gym}${g.court ? `, ${g.court}` : ""}` : "no gym yet");
const label = (g: SnapGame) => `${g.home} vs ${g.away}`;
const when = (g: SnapGame) => `${md(g.date)} · ${timeText(g.starts)} · ${place(g)}`;

// These days' games at this level as they are now, each keyed by its matchup (so a moved game is "changed", not removed
// and added), home team first, as the public schedule shows them. A game's level: its group's (the team it was made for).
export async function snapshotGames(q: Q, programId: string, days: string[], level: string): Promise<SnapGame[]> {
  const r = await q.query<{ id: string; date: string; starts: string | null; gym: string | null; court: string | null; grade: number; gender: string; home: string; away: string }>(
    `select m.id::text, m.day::text as date, to_char(m.starts, 'HH24:MI') as starts, place.gym, place.court, g.grade, d.gender,
            case when coalesce(m.home_side, 'a') = 'a' then ta.name else coalesce(tb.name, 'TBD') end as home,
            case when coalesce(m.home_side, 'a') = 'a' then coalesce(tb.name, 'TBD') else ta.name end as away
       from scenic_matchups m join scenic_teams ta on ta.id = m.team_a left join scenic_teams tb on tb.id = m.team_b
       join scenic_registrations r on r.program_id = m.program_id and r.team_id = m.team_a
       join scenic_pools po on po.id = r.pool_id join scenic_grade_groups g on g.id = po.group_id join scenic_divisions d on d.id = g.division_id
       ${PLACE_SQL}
      where m.program_id = $1 and m.day = any($2::date[]) and g.level = $3 and ta.name not like '%(DEV)' and coalesce(tb.name, '') not like '%(DEV)'
      order by m.day, m.starts nulls last, lower(place.gym), lower(place.court), g.grade, lower(ta.name)`,
    [programId, days, level],
  );
  return r.rows.map((x) => ({ id: x.id, date: x.date, starts: x.starts, gym: x.gym, court: x.court, group: `${gradeLabel(x.grade, x.grade)} ${x.gender} ${level}`, home: x.home, away: x.away }));
}

// Kept as the schedule is published (lib/public-league setDayPublished, in its transaction).
export async function takeSnapshot(q: Q, programId: string, days: string[], level: string, by: string, at: Date): Promise<void> {
  const games = await snapshotGames(q, programId, days, level);
  await q.query(
    "insert into schedule_snapshots (program_id, day, days, level, games, published_by, published_at) values ($1, $2::date, $3::date[], $4, $5, $6, $7)",
    [programId, days[0], days, level, JSON.stringify(games), by, at],
  );
}

// Pure: what changed from a snapshot to now, game by game (by its matchup).
export function compare(before: SnapGame[], now: SnapGame[]): SnapChange[] {
  const out: SnapChange[] = [];
  const nowById = new Map(now.map((g) => [g.id, g]));
  const thenIds = new Set(before.map((g) => g.id));
  for (const b of before) {
    const n = nowById.get(b.id);
    if (!n) {
      out.push({ kind: "removed", game: label(b), when: when(b), what: ["No longer on the schedule"] });
      continue;
    }
    const what: string[] = [];
    if (b.home !== n.home && b.home === n.away && b.away === n.home) what.push(`Home and away switched: ${n.home} is home now`);
    else {
      if (b.home !== n.home) what.push(`Home team: ${b.home} → ${n.home}`);
      if (b.away !== n.away) what.push(`Away team: ${b.away} → ${n.away}`);
    }
    if (b.date !== n.date) what.push(`Day: ${md(b.date)} → ${md(n.date)}`);
    if (b.starts !== n.starts) what.push(`Time: ${timeText(b.starts)} → ${timeText(n.starts)}`);
    if (b.gym !== n.gym || b.court !== n.court) what.push(`Place: ${place(b)} → ${place(n)}`);
    if (what.length) out.push({ kind: "changed", game: label(n), when: when(n), what });
  }
  for (const n of now) if (!thenIds.has(n.id)) out.push({ kind: "added", game: label(n), when: when(n), what: ["New since then"] });
  return out;
}

// A Game Day's snapshots, newest first, each with what's different now. Null: not someone who sees the Scheduler.
export async function daySnapshots(q: Q, viewer: SessionUser, programId: string, day: string): Promise<Snapshot[] | null> {
  if (!(await seesSchedule(q, viewer))) return null;
  if (!/^\d{1,18}$/.test(programId) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
  const r = await q.query<{ id: string; level: string; days: string[]; games: SnapGame[]; by: string; at: Date }>(
    `select id::text, level, days::text[] as days, games, published_by as by, published_at as at from schedule_snapshots
      where program_id = $1 and $2::date = any(days) order by published_at desc, id desc`,
    [programId, day],
  );
  const current = new Map<string, SnapGame[]>();
  const out: Snapshot[] = [];
  for (const s of r.rows) {
    const key = `${s.level} ${s.days.join(",")}`;
    if (!current.has(key)) current.set(key, await snapshotGames(q, programId, s.days, s.level));
    out.push({ id: s.id, level: s.level, by: s.by, at: s.at.toISOString(), games: s.games, changes: compare(s.games, current.get(key)!) });
  }
  return out;
}
