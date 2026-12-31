// Scheduling officials (SPEC.md section 14, step 4c-4): an Officials Group's Admins and Directors of Officials put its
// officials on the games organizations scheduled with it, by dragging them into each game's 2 referee spots: scrimmages
// that picked the group, and League games placed on the Scheduler's Grid at gyms the group officiates (gym_officials).
// Both come from the `officiated_games` view, each named by a key ('s12' a scrimmage, 'm34' a League game). Shown as a
// card per day with games, a card per gym inside. Never a Recruit; never one official on two games at once (any
// group's); a game that has started stays as it is. Checked here, on the server, in a transaction.
import type { LeagueColor } from "./league-colors";
import { suspensionMap, type GameSuspension } from "./suspensions";
import { boardConflicts, conflictWith } from "./official-conflicts";
import type { Pool, PoolClient } from "pg";
import type { SessionUser } from "./auth/service";
import { canOfficiate, type OfficialLevel } from "./official-levels";
import { schedulesOfficials } from "./officials";
import { withTx } from "./sql";
import { seasonOf } from "./official-seasons";
import { easternDate } from "./time";
import { TZ } from "./time";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };

export const SPOTS = [1, 2, 3] as const; // up to 3 officials a game (261: each group sets its number per grade)

export type BoardOfficial = { id: string; first: string; last: string; level: OfficialLevel | null };
export type Answer = "yes" | "no" | null; // the official's ✓ / ✗ (null: not answered yet)
export type BoardSpot = {
  position: number;
  official: { id: string; name: string; level?: OfficialLevel | null } | null;
  assignedBy: string | null;
  answer: Answer;
  replace?: { at: string; note: string | null } | null; // they confirmed, then asked the Assigner to put someone else on (Earl, Dec 31)
};
export type BoardGame = {
  id: string; // the game's key: 's12' (a scrimmage) or 'm34' (a League game)
  kind: "Scrimmage" | "Exhibition" | "League" | "Other league"; // all but League games are tagged on the board
  league?: string; // an other league game: that league's name (the tag)
  color?: LeagueColor; // the slot color the officials group picked for its league (CourtSync; else the board picks)
  orgName: string;
  home: string;
  away: string;
  start: string; // ISO
  end: string;
  started: boolean;
  soon: boolean; // starts within SOON_HOURS (not started yet): an open spot on it flashes red
  gym: string; // its gym's key (back to back at another gym isn't allowed)
  court: string | null; // a League game's court in its gym ("Main", "Aux"); null: a scrimmage (the whole gym)
  spots: BoardSpot[];
  suspended?: GameSuspension[]; // a League game: who's suspended for it (lib/suspensions)
};
// Open referee spots only flash red (the card, its day, its gym) on games starting within this many hours (Earl, Dec 6).
export const SOON_HOURS = 144; // 6 days (Earl, Dec 31; was 96)
export type BoardGym = { key: string; place: string; address: string | null; orgName: string; games: BoardGame[]; open: number };
export type BoardDay = { date: string; gyms: BoardGym[]; games: number; open: number };
// Each official's games (this group's and any other's), for "already on a game then" and back to back at another gym.
export type BusyTime = { gameId: string; start: string; end: string; gym: string };
export type OfficialsBoard = {
  officials: BoardOfficial[];
  days: BoardDay[];
  busy: Record<string, BusyTime[]>;
  open: number;
  conflicts?: Record<string, Record<string, string>>; // official → League game key → "Team: what the conflict is" (lib/official-conflicts)
};

// An official's spots that count: on a game still in the view, for the group that put them there (a game that changed
// group, or a League game moved off the gym's group, no longer counts).
const LIVE = `game_officials x join officiated_games g on g.key = x.game_key and g.officials_org = x.officials_org`;

// The board: the group's officials who can be scheduled (not Recruits), by last name; its coming games by day and gym.
// Null for anyone who doesn't schedule its officials.
export async function officialsBoard(deps: Deps, viewer: SessionUser, officialsOrg: string): Promise<OfficialsBoard | null> {
  if (!(await schedulesOfficials(deps.pool, viewer, officialsOrg))) return null;
  const [officials, games] = await Promise.all([
    deps.pool.query<BoardOfficial>(
      `select u.coach_id as id, u.first_name as first, u.last_name as last, o.level
         from org_officials o join users u on u.coach_id = o.coach_id
        where o.org = $1 and u.active and o.inactive_at is null and $2 = any(o.seasons) order by lower(u.last_name), lower(u.first_name)`,
      [officialsOrg, seasonOf(easternDate(deps.now()))],
    ),
    deps.pool.query<{
      key: string;
      kind: BoardGame["kind"];
      league: string | null;
      color: LeagueColor | null;
      day: string;
      gym: string;
      place: string;
      address: string | null;
      org_name: string;
      home: string;
      away: string;
      starts_at: Date;
      minutes: number;
      refs: number; // referees it takes: 1 (Kindergarten and 1st Grade) or 2
      spots: { position: number; id: string; name: string; by: string; answer: Answer; level: OfficialLevel | null; replaceAt: string | null; replaceNote: string | null }[];
    }>(
      `select g.key, g.kind, g.league, to_char(g.starts_at at time zone $3, 'YYYY-MM-DD') as day, g.gym, g.place, g.address,
              o.name as org_name, g.home, g.away, g.starts_at, g.minutes, g.spots as refs,
              (select p.color from officiating_partnerships p where p.officials_org = g.officials_org and p.for_org = g.org and p.status = 'approved') as color,
              coalesce((select json_agg(json_build_object('position', x.position, 'id', x.coach_id,
                                                          'name', u.first_name || ' ' || u.last_name, 'by', x.assigned_by,
                                                          'answer', x.response,
                                                          'replaceAt', x.replace_asked_at, 'replaceNote', x.replace_note,
                                                          'level', (select oo.level from org_officials oo where oo.org = g.officials_org and oo.coach_id = x.coach_id)))
                          from game_officials x join users u on u.coach_id = x.coach_id
                         where x.game_key = g.key and x.officials_org = g.officials_org), '[]') as spots
         from officiated_games g join organizations o on o.slug = g.org
        where g.officials_org = $1 and g.starts_at + make_interval(mins => g.minutes) > $2
        order by g.starts_at, g.place, g.key`,
      [officialsOrg, deps.now(), TZ],
    ),
  ]);
  const ids = officials.rows.map((o) => o.id);
  const busy: Record<string, BusyTime[]> = {};
  if (ids.length) {
    const b = await deps.pool.query<{ coach_id: string; key: string; starts_at: Date; minutes: number; gym: string }>(
      `select x.coach_id, g.key, g.starts_at, g.minutes, g.gym from ${LIVE}
        where x.coach_id = any($1) and g.starts_at + make_interval(mins => g.minutes) > $2`,
      [ids, deps.now()],
    );
    for (const r of b.rows)
      (busy[r.coach_id] ??= []).push({
        gameId: r.key,
        start: r.starts_at.toISOString(),
        end: new Date(r.starts_at.getTime() + r.minutes * 60_000).toISOString(),
        gym: r.gym,
      });
  }
  const days = new Map<string, Map<string, BoardGym>>();
  const now = deps.now().getTime();
  // League games (key "m<id>"): who's suspended for each.
  const out_ = await suspensionMap(deps.pool, games.rows.filter((r) => r.key.startsWith("m")).map((r) => r.key.slice(1)));
  for (const r of games.rows) {
    const gyms = days.get(r.day) ?? days.set(r.day, new Map()).get(r.day)!;
    // A League game's place is "Gym · Court": the gym's card takes the gym's name, each game its court.
    const cut = r.gym.startsWith("L:") ? r.place.lastIndexOf(" · ") : -1;
    const [place, court] = cut > 0 ? [r.place.slice(0, cut), r.place.slice(cut + 3)] : [r.place, null];
    const gym =
      gyms.get(r.gym) ?? gyms.set(r.gym, { key: r.gym, place, address: r.address, orgName: r.org_name, games: [], open: 0 }).get(r.gym)!;
    const spots = SPOTS.slice(0, r.refs).map((position) => {
      const x = r.spots.find((y) => y.position === position);
      return {
        position,
        official: x ? { id: x.id, name: x.name, level: x.level } : null,
        assignedBy: x?.by ?? null,
        answer: x?.answer ?? null,
        replace: x?.replaceAt ? { at: x.replaceAt, note: x.replaceNote } : null,
      };
    });
    gym.games.push({
      id: r.key,
      kind: r.kind,
      ...(r.league ? { league: r.league } : {}),
      ...(r.color ? { color: r.color } : {}),
      orgName: r.org_name,
      home: r.home,
      away: r.away,
      start: r.starts_at.toISOString(),
      end: new Date(r.starts_at.getTime() + r.minutes * 60_000).toISOString(),
      started: r.starts_at.getTime() <= now,
      soon: r.starts_at.getTime() > now && r.starts_at.getTime() <= now + SOON_HOURS * 3_600_000,
      gym: r.gym,
      court,
      spots,
      ...(out_.has(r.key.slice(1)) && r.key.startsWith("m") ? { suspended: out_.get(r.key.slice(1)) } : {}),
    });
    gym.open += spots.filter((x) => !x.official).length;
  }
  const out: BoardDay[] = [...days].map(([date, gyms]) => {
    const list = [...gyms.values()];
    return { date, gyms: list, games: list.reduce((n, g) => n + g.games.length, 0), open: list.reduce((n, g) => n + g.open, 0) };
  });
  const conflicts = await boardConflicts(deps.pool, ids, games.rows.map((r) => r.key));
  return {
    officials: officials.rows.filter((o) => canOfficiate(o.level)),
    days: out,
    busy,
    conflicts,
    open: out.reduce((n, d) => n + d.open, 0),
  };
}

const GAME = /^[smx]\d{1,18}$/; // a scrimmage, a League game (matchup), or an other league game (258)
const COACH = /^\d{7}$/;
const isSpot = (v: unknown) => v === 1 || v === 2 || v === 3;
// A game key's own column and id.
const column = (key: string) => (key[0] === "s" ? "scrimmage_id" : key[0] === "x" ? "outside_game_id" : "matchup_id");

// One game, read with a lock on its key (two Assigners at once wait for each other).
async function lockGame(q: PoolClient, key: string, officialsOrg: string) {
  await q.query("select pg_advisory_xact_lock(hashtext('game:' || $1))", [key]);
  return (
    await q.query<{ key: string; starts_at: Date; minutes: number; gym: string; spots: number }>(
      "select key, starts_at, minutes, gym, spots from officiated_games where key = $1 and officials_org = $2",
      [key, officialsOrg],
    )
  ).rows[0];
}

// Put an official in a game's spot (taking the place of whoever was there), move them there from another spot (`from`),
// or clear the spot (`officialId` null).
export async function assignOfficial(
  deps: Deps,
  viewer: SessionUser,
  officialsOrg: unknown,
  input: { gameId: unknown; position: unknown; officialId: unknown; from?: { gameId: unknown; position: unknown } | null },
): Promise<Result> {
  if (typeof officialsOrg !== "string" || !(await schedulesOfficials(deps.pool, viewer, officialsOrg)))
    return { ok: false, message: "Only a Director of Officials or Scheduler can schedule officials." };
  const { position, officialId, from } = input;
  const gameId = String(input.gameId ?? "");
  if (!GAME.test(gameId) || !isSpot(position)) return { ok: false, message: "That game wasn't found." };
  if (officialId !== null && !COACH.test(String(officialId ?? ""))) return { ok: false, message: "Pick one of your officials." };
  const fromId = from ? String(from.gameId ?? "") : null;
  if (from && (!GAME.test(fromId!) || !isSpot(from.position))) return { ok: false, message: "That game wasn't found." };
  const by = `${viewer.firstName} ${viewer.lastName}`;
  return withTx(deps.pool, async (q) => {
    // The games involved, locked (in key order); each must be this group's and not started.
    const keys = [...new Set([gameId, ...(fromId ? [fromId] : [])])].sort();
    const games = [];
    for (const k of keys) games.push(await lockGame(q, k, officialsOrg));
    const game = games[keys.indexOf(gameId)];
    if (games.some((g) => !g)) return { ok: false as const, message: "That game wasn't found." };
    if (games.some((g) => g.starts_at.getTime() <= deps.now().getTime()))
      return { ok: false as const, message: "That game has started; its officials stay as they are." };
    if (Number(position) > game.spots)
      return { ok: false as const, message: `This game has ${game.spots === 1 ? "one official" : `${game.spots} officials`}.` };
    if (officialId === null) {
      await q.query("delete from game_officials where game_key = $1 and position = $2", [gameId, position]);
      return { ok: true as const };
    }
    await q.query("select pg_advisory_xact_lock(hashtext('official:' || $1))", [officialId]);
    const o = (
      await q.query<{ name: string; level: OfficialLevel | null; inactive: boolean; seasons: string[] }>(
        `select u.first_name || ' ' || u.last_name as name, o.level, o.inactive_at is not null as inactive, o.seasons from org_officials o join users u on u.coach_id = o.coach_id
          where o.org = $1 and o.coach_id = $2 and u.active`,
        [officialsOrg, officialId],
      )
    ).rows[0];
    if (!o) return { ok: false as const, message: "Pick one of your officials." };
    if (o.inactive) return { ok: false as const, message: `${o.name} is marked Inactive; clear Inactive to schedule them.` };
    const season = seasonOf(easternDate(game.starts_at));
    if (!o.seasons.includes(season)) return { ok: false as const, message: `${o.name} isn't marked for ${season}; tap ${season} on their badges first.` };
    if (!canOfficiate(o.level)) return { ok: false as const, message: `${o.name} is a Recruit; Recruits can't be scheduled to officiate games.` };
    // A team conflict they marked (a family member on a team...): never on that team's games.
    const conflict = await conflictWith(q, String(officialId), gameId);
    if (conflict) return { ok: false as const, message: `${o.name} has a conflict with this game (${conflict}).` };
    const clash = (
      // On this game, on a game at the same time, or (at another gym) back to back: less than one game's length between.
      await q.query<{ label: string; same: boolean; overlap: boolean }>(
        `select to_char(g.starts_at at time zone $4, 'FMHH12:MI AM') || ' at ' || g.place as label, g.key = $2 as same,
                (g.starts_at < $3::timestamptz + make_interval(mins => $5) and $3::timestamptz < g.starts_at + make_interval(mins => g.minutes)) as overlap
           from ${LIVE}
          where x.coach_id = $1 and not coalesce(x.game_key = $6 and x.position = $7::smallint, false) -- the spot they move from
            and (g.key = $2
                 or (g.starts_at < $3::timestamptz + make_interval(mins => $5) and $3::timestamptz < g.starts_at + make_interval(mins => g.minutes))
                 or (g.gym <> $8 and g.starts_at < $3::timestamptz + make_interval(mins => $5 * 2)
                     and $3::timestamptz < g.starts_at + make_interval(mins => g.minutes + $5)))
          order by (g.key = $2) desc, 3 desc
          limit 1`,
        [officialId, gameId, game.starts_at, TZ, game.minutes, fromId, from ? from.position : null, game.gym],
      )
    ).rows[0];
    if (clash)
      return {
        ok: false as const,
        message: clash.same
          ? `${o.name} is already on this game.`
          : clash.overlap
            ? `${o.name} is already on a game then (${clash.label}).`
            : `${o.name} has a game at another gym right before or after (${clash.label}); back to back at different gyms isn't allowed.`,
      };
    // Moving within the same game keeps their answer (same game, same time); anywhere else asks again.
    const kept = fromId
      ? (
          await q.query<{ response: string | null; responded_at: Date | null }>(
            "delete from game_officials where game_key = $1 and position = $2 and coach_id = $3 returning response, responded_at",
            [fromId, from!.position, officialId],
          )
        ).rows[0]
      : undefined;
    const keep = kept && fromId === gameId ? kept : null;
    await q.query("delete from game_officials where game_key = $1 and position = $2", [gameId, position]);
    await q.query(
      `insert into game_officials (${column(gameId)}, position, officials_org, coach_id, assigned_by, assigned_at, response, responded_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [gameId.slice(1), position, officialsOrg, officialId, by, deps.now(), keep?.response ?? null, keep?.responded_at ?? null],
    );
    return { ok: true as const };
  });
}

// Take one official off several games at once (✕ on a run of games in a row in one gym). Games that have started stay.
export async function removeOfficialFrom(
  deps: Deps,
  viewer: SessionUser,
  officialsOrg: unknown,
  officialId: unknown,
  gameIds: unknown,
): Promise<{ ok: true; removed: number } | { ok: false; message: string }> {
  if (typeof officialsOrg !== "string" || !(await schedulesOfficials(deps.pool, viewer, officialsOrg)))
    return { ok: false, message: "Only a Director of Officials or Scheduler can schedule officials." };
  if (!COACH.test(String(officialId ?? "")) || !Array.isArray(gameIds) || !gameIds.length || gameIds.length > 50 || !gameIds.every((g) => GAME.test(String(g))))
    return { ok: false, message: "That game wasn't found." };
  return withTx(deps.pool, async (q) => {
    const r = await q.query(
      `delete from game_officials x using officiated_games g
        where g.key = x.game_key and x.coach_id = $1 and x.game_key = any($2::text[]) and x.officials_org = $3
          and g.officials_org = $3 and g.starts_at > $4`,
      [officialId, gameIds.map(String), officialsOrg, deps.now()],
    );
    return { ok: true as const, removed: r.rowCount ?? 0 };
  });
}

// An official's own coming games (their dashboard): every game they're on, in any group, soonest first, until it ends.
// Read only; who may see the dashboard is checked by its page.
export type MyOfficiatingGame = {
  id: string;
  kind: BoardGame["kind"];
  league?: string; // an other league game: that league's name
  group: string; // the officials group that put them on it
  orgName: string; // the organization playing it
  home: string;
  away: string;
  start: Date;
  end: Date;
  place: string;
  address: string | null;
  position: number;
  partner: string | null; // the other referee, if one is set
  answer: Answer;
  replaceAsked: boolean; // they asked the Assigner to put someone else on (after confirming)
  started: boolean;
  suspended?: GameSuspension[]; // a League game: who's suspended for it (lib/suspensions)
};
export async function myOfficiating(deps: Pick<Deps, "pool" | "now">, coachId: string): Promise<MyOfficiatingGame[]> {
  const r = await deps.pool.query<{
    key: string;
    kind: BoardGame["kind"];
    league: string | null;
    grp: string;
    org_name: string;
    home: string;
    away: string;
    starts_at: Date;
    minutes: number;
    place: string;
    address: string | null;
    position: number;
    partner: string | null;
    response: Answer;
    replace_asked: boolean;
  }>(
    `select g.key, g.kind, g.league, coalesce(go.short_name, go.name) as grp, o.name as org_name, g.home, g.away,
            g.starts_at, g.minutes, g.place, g.address, x.position, x.response, x.replace_asked_at is not null as replace_asked,
            (select u.first_name || ' ' || u.last_name from game_officials y join users u on u.coach_id = y.coach_id
              where y.game_key = g.key and y.officials_org = g.officials_org and y.coach_id <> x.coach_id limit 1) as partner
       from ${LIVE}
       join organizations o on o.slug = g.org join organizations go on go.slug = x.officials_org
      where x.coach_id = $1 and g.starts_at + make_interval(mins => g.minutes) > $2
      order by g.starts_at, g.key`,
    [coachId, deps.now()],
  );
  const out_ = await suspensionMap(deps.pool, r.rows.filter((g) => g.key.startsWith("m")).map((g) => g.key.slice(1)));
  return r.rows.map((g) => ({
    id: g.key,
    kind: g.kind,
    ...(g.league ? { league: g.league } : {}),
    group: g.grp,
    orgName: g.org_name,
    home: g.home,
    away: g.away,
    start: g.starts_at,
    end: new Date(g.starts_at.getTime() + g.minutes * 60_000),
    place: g.place,
    address: g.address,
    position: g.position,
    partner: g.partner,
    answer: g.response,
    replaceAsked: g.replace_asked,
    started: g.starts_at.getTime() <= deps.now().getTime(),
    ...(g.key.startsWith("m") && out_.has(g.key.slice(1)) ? { suspended: out_.get(g.key.slice(1)) } : {}),
  }));
}

// The official answers a game they're on: ✓ "yes" (good for it) or ✗ "no" (can't make it). Only their own spot, only
// before the game starts. Tapping the same answer again clears it.
export async function answerGame(deps: Deps, viewer: SessionUser, input: { gameId: unknown; answer: unknown }): Promise<Result> {
  const gameId = String(input.gameId ?? "");
  if (!GAME.test(gameId)) return { ok: false, message: "That game wasn't found." };
  if (input.answer !== "yes" && input.answer !== "no" && input.answer !== null) return { ok: false, message: "Tap ✓ or ✗." };
  return withTx(deps.pool, async (q) => {
    const row = (
      await q.query<{ starts_at: Date; response: Answer }>(
        `select g.starts_at, x.response from ${LIVE} where x.game_key = $1 and x.coach_id = $2 for update of x`,
        [gameId, viewer.coachId],
      )
    ).rows[0];
    if (!row) return { ok: false as const, message: "You're not on that game any more." };
    if (row.starts_at.getTime() <= deps.now().getTime()) return { ok: false as const, message: "That game has started." };
    // Confirmed: no cancelling (Earl, Dec 31); they ask the Assigner to put someone else on instead.
    if (row.response === "yes" && input.answer !== "yes")
      return { ok: false as const, message: "You've confirmed this game. Tap Ask to be replaced and the Assigner will put someone else on." };
    await q.query("update game_officials set response = $3, responded_at = $4 where game_key = $1 and coach_id = $2", [
      gameId,
      viewer.coachId,
      input.answer,
      input.answer === null ? null : deps.now(),
    ]);
    return { ok: true as const };
  });
}

// Ask to be replaced (Earl, Dec 31): an official who confirmed a game asks the Assigner to put someone else on it, with an
// optional reason. Only their own confirmed spot, before the game starts. The Assigner sees it on the board and in their
// pop-up; putting someone else in the spot removes the request with it.
export async function askReplacement(deps: Deps, viewer: SessionUser, input: { gameId: unknown; note: unknown }): Promise<Result> {
  const gameId = String(input.gameId ?? "");
  if (!GAME.test(gameId)) return { ok: false, message: "That game wasn't found." };
  const note = typeof input.note === "string" ? input.note.trim().replace(/\s+/g, " ").slice(0, 200) : "";
  return withTx(deps.pool, async (q) => {
    const row = (
      await q.query<{ starts_at: Date; response: Answer }>(
        `select g.starts_at, x.response from ${LIVE} where x.game_key = $1 and x.coach_id = $2 for update of x`,
        [gameId, viewer.coachId],
      )
    ).rows[0];
    if (!row) return { ok: false as const, message: "You're not on that game any more." };
    if (row.starts_at.getTime() <= deps.now().getTime()) return { ok: false as const, message: "That game has started." };
    if (row.response !== "yes") return { ok: false as const, message: "Tap ✗ if you can't make a game you haven't confirmed." };
    await q.query("update game_officials set replace_asked_at = $3, replace_note = $4 where game_key = $1 and coach_id = $2", [
      gameId,
      viewer.coachId,
      deps.now(),
      note || null,
    ]);
    return { ok: true as const };
  });
}

// For the Games to officiate card's title (without building the board): how many coming games the group has, and how
// many referee spots are still open on those that haven't started. Null for anyone but its Admins and Assigners.
// soon: the open spots on games starting within SOON_HOURS (what makes the card flash red).
export async function officiatingSummary(deps: Deps, viewer: SessionUser, officialsOrg: string): Promise<{ games: number; open: number; soon: number } | null> {
  if (!(await schedulesOfficials(deps.pool, viewer, officialsOrg))) return null;
  const r = await deps.pool.query<{ games: number; open: number; soon: number }>(
    `select count(*)::int as games, coalesce(sum(o.open), 0)::int as open,
            coalesce(sum(o.open) filter (where g.starts_at <= $2 + make_interval(hours => $3)), 0)::int as soon
       from officiated_games g
       cross join lateral (select case when g.starts_at > $2 then g.spots - (select count(*) from game_officials x
                                                                where x.game_key = g.key and x.officials_org = g.officials_org)
                                       else 0 end as open) o
      where g.officials_org = $1 and g.starts_at + make_interval(mins => g.minutes) > $2`,
    [officialsOrg, deps.now(), SOON_HOURS],
  );
  return r.rows[0];
}

// Pop-up (Earl, Dec 6): the games an official was put on and hasn't answered yet (✓ / ✗), not started, by start. Never
// while someone views as them. Each answered with answerGame.
export async function assignmentsToAccept(deps: Pick<Deps, "pool" | "now">, viewer: SessionUser): Promise<MyOfficiatingGame[]> {
  if (viewer.actingBy) return [];
  const has = await deps.pool.query("select 1 from game_officials where coach_id = $1 and response is null limit 1", [viewer.coachId]);
  if (!has.rowCount) return []; // most people: one quick look
  return (await myOfficiating(deps, viewer.coachId)).filter((g) => g.answer === null && !g.started);
}

// An official's own past games (Earl, Dec 21: "they should be able to see previous weeks' games"): the last 8 weeks,
// newest first, with the final score of a League game once it's entered. Read only, their own.
export type MyPastGame = {
  id: string;
  kind: BoardGame["kind"];
  league?: string;
  group: string;
  home: string;
  away: string;
  start: Date;
  place: string;
  position: number;
  partner: string | null;
  homeScore: number | null;
  awayScore: number | null;
};
export async function myPastOfficiating(deps: Pick<Deps, "pool" | "now">, coachId: string, weeks = 8): Promise<MyPastGame[]> {
  const r = await deps.pool.query<{
    key: string;
    kind: BoardGame["kind"];
    league: string | null;
    grp: string;
    home: string;
    away: string;
    starts_at: Date;
    place: string;
    position: number;
    partner: string | null;
    home_score: number | null;
    away_score: number | null;
  }>(
    `select g.key, g.kind, g.league, coalesce(go.short_name, go.name) as grp, g.home, g.away, g.starts_at, g.place, x.position,
            (select u.first_name || ' ' || u.last_name from game_officials y join users u on u.coach_id = y.coach_id
              where y.game_key = g.key and y.officials_org = g.officials_org and y.coach_id <> x.coach_id limit 1) as partner,
            case when coalesce(m.home_side, 'a') = 'a' then m.score_a else m.score_b end as home_score,
            case when coalesce(m.home_side, 'a') = 'a' then m.score_b else m.score_a end as away_score
       from ${LIVE}
       join organizations go on go.slug = x.officials_org
       left join scenic_matchups m on m.id = g.matchup_id
      where x.coach_id = $1 and g.starts_at + make_interval(mins => g.minutes) <= $2
        and g.starts_at >= $2::timestamptz - make_interval(days => $3)
      order by g.starts_at desc, g.key
      limit 200`,
    [coachId, deps.now(), weeks * 7],
  );
  return r.rows.map((g) => ({
    id: g.key,
    kind: g.kind,
    ...(g.league ? { league: g.league } : {}),
    group: g.grp,
    home: g.home,
    away: g.away,
    start: g.starts_at,
    place: g.place,
    position: g.position,
    partner: g.partner,
    homeScore: g.home_score,
    awayScore: g.away_score,
  }));
}
