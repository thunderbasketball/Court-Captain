// Who actually officiated (SPEC.md section 14; Earl, Dec 6): after a game is played, an Officials Group's Directors of
// Officials and Assigners (who schedule its officials) put down who really worked each referee spot on its games of the
// last 14 days: a swap at the gym, a no-show, or a game that never had anyone on the board. Only who worked it changes
// (marked worked, with who fixed it and when); it's what the hosting site's pay, the officials' game counts and the
// Officiating Review (each rating's officials) go by from then on. Games still to come stay on the board as before.
// Checked here, on the server, in a transaction.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { canOfficiate, type OfficialLevel } from "./official-levels";
import { schedulesOfficials } from "./officials";
import { withTx } from "./sql";
import { TZ } from "./time";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };
export const FIX_DAYS = 14; // how far back a played game can be fixed

export type PlayedSpot = { position: number; official: { id: string; name: string } | null; fixedBy: string | null }; // fixedBy: set after the game
export type PlayedGame = { id: string; day: string; start: string; place: string; home: string; away: string; spots: PlayedSpot[] };
export type PlayedOfficial = { id: string; name: string; level: OfficialLevel | null };
export type PlayedGames = { officials: PlayedOfficial[]; games: PlayedGame[] }; // games newest first

const GAME = /^[smx]\d{1,18}$/; // a scrimmage, a League game (matchup), or an other league game (258)
const COACH = /^\d{7}$/;
const column = (key: string) => (key[0] === "s" ? "scrimmage_id" : key[0] === "x" ? "outside_game_id" : "matchup_id");

// The group's played games of the last 14 days with who's down as working each spot, and its officials who can officiate
// (any season: it's who was there). Null for anyone who doesn't schedule its officials.
export async function playedGames(deps: Deps, viewer: SessionUser, officialsOrg: string): Promise<PlayedGames | null> {
  if (!(await schedulesOfficials(deps.pool, viewer, officialsOrg))) return null;
  const now = deps.now();
  const [officials, games] = await Promise.all([
    deps.pool.query<PlayedOfficial>(
      `select u.coach_id as id, u.first_name || ' ' || u.last_name as name, o.level
         from org_officials o join users u on u.coach_id = o.coach_id
        where o.org = $1 and u.active order by lower(u.last_name), lower(u.first_name)`,
      [officialsOrg],
    ),
    deps.pool.query<{
      key: string;
      day: string;
      starts_at: Date;
      place: string;
      home: string;
      away: string;
      refs: number;
      spots: { position: number; id: string; name: string; by: string; after: boolean }[];
    }>(
      `select g.key, to_char(g.starts_at at time zone $4, 'YYYY-MM-DD') as day, g.starts_at, g.place, g.home, g.away, g.spots as refs,
              coalesce((select json_agg(json_build_object('position', x.position, 'id', x.coach_id, 'name', u.first_name || ' ' || u.last_name,
                                                          'by', x.assigned_by, 'after', x.assigned_at > g.starts_at))
                          from game_officials x join users u on u.coach_id = x.coach_id
                         where x.game_key = g.key and x.officials_org = g.officials_org), '[]') as spots
         from officiated_games g
        where g.officials_org = $1 and g.starts_at <= $2 and g.starts_at > $3
        order by g.starts_at desc, g.place, g.key`,
      [officialsOrg, now, new Date(now.getTime() - FIX_DAYS * 86_400_000), TZ],
    ),
  ]);
  return {
    officials: officials.rows.filter((o) => canOfficiate(o.level)),
    games: games.rows.map((g) => ({
      id: g.key,
      day: g.day,
      start: g.starts_at.toISOString(),
      place: g.place,
      home: g.home,
      away: g.away,
      spots: Array.from({ length: g.refs }, (_, i) => {
        const x = g.spots.find((s) => s.position === i + 1);
        return { position: i + 1, official: x ? { id: x.id, name: x.name } : null, fixedBy: x?.after ? x.by : null };
      }),
    })),
  };
}

// Put down who worked a played game's spot (an official of the group), or that nobody did (null).
export async function setWorked(
  deps: Deps,
  viewer: SessionUser,
  officialsOrg: unknown,
  input: { gameId: unknown; position: unknown; officialId: unknown },
): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (typeof officialsOrg !== "string" || !(await schedulesOfficials(deps.pool, viewer, officialsOrg)))
    return { ok: false, message: "Only a Director of Officials or Assigner can change who officiated." };
  const gameId = String(input.gameId ?? "");
  const { position, officialId } = input;
  if (!GAME.test(gameId) || (position !== 1 && position !== 2 && position !== 3)) return { ok: false, message: "That game wasn't found." };
  if (officialId !== null && !COACH.test(String(officialId ?? ""))) return { ok: false, message: "Pick one of your officials." };
  const now = deps.now();
  return withTx(deps.pool, async (q) => {
    await q.query("select pg_advisory_xact_lock(hashtext('game:' || $1))", [gameId]);
    const game = (
      await q.query<{ starts_at: Date; spots: number }>("select starts_at, spots from officiated_games where key = $1 and officials_org = $2", [gameId, officialsOrg])
    ).rows[0];
    if (!game) return { ok: false as const, message: "That game wasn't found." };
    if (game.starts_at.getTime() > now.getTime()) return { ok: false as const, message: "That game hasn't started; schedule it on the board." };
    if (now.getTime() - game.starts_at.getTime() > FIX_DAYS * 86_400_000)
      return { ok: false as const, message: `Only games of the last ${FIX_DAYS} days can be changed.` };
    if (Number(position) > game.spots) return { ok: false as const, message: "Kindergarten and 1st Grade games have one official." };
    if (officialId === null) {
      await q.query("delete from game_officials where game_key = $1 and position = $2", [gameId, position]);
    } else {
      const o = (
        await q.query<{ name: string; level: OfficialLevel | null }>(
          `select u.first_name || ' ' || u.last_name as name, o.level from org_officials o join users u on u.coach_id = o.coach_id
            where o.org = $1 and o.coach_id = $2 and u.active`,
          [officialsOrg, officialId],
        )
      ).rows[0];
      if (!o) return { ok: false as const, message: "Pick one of your officials." };
      if (!canOfficiate(o.level)) return { ok: false as const, message: `${o.name} is a Recruit; Recruits don't officiate games.` };
      const other = await q.query("select 1 from game_officials where game_key = $1 and coach_id = $2 and position <> $3", [gameId, officialId, position]);
      if (other.rowCount) return { ok: false as const, message: `${o.name} is already down for the other spot on this game.` };
      await q.query("delete from game_officials where game_key = $1 and position = $2", [gameId, position]);
      await q.query(
        `insert into game_officials (${column(gameId)}, position, officials_org, coach_id, assigned_by, assigned_at, response, responded_at)
         values ($1, $2, $3, $4, $5, $6, 'yes', $6)`,
        [gameId.slice(1), position, officialsOrg, officialId, `${viewer.firstName} ${viewer.lastName}`, now],
      );
    }
    // A League game's ratings go by who actually worked it.
    if (gameId[0] === "m")
      await q.query(
        `update official_ratings set officials = coalesce((select array_agg(x.coach_id order by x.position) from game_officials x where x.matchup_id = $1), '{}')
          where matchup_id = $1`,
        [gameId.slice(1)],
      );
    return { ok: true as const };
  });
}
