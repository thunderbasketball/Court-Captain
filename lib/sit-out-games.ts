import type { Queryable } from "./sql";

// A team sitting out a Game Day (Earl, Dec 13): its game that day against TBD (no opponent yet) has no one left to play,
// so it comes off (not once scored). A game with an opponent stays: Matchups shows the sitting-out side as TBD to fill.
// Run inside the sit-out's transaction. Returns how many came off.
export async function dropEmptyGames(q: Pick<Queryable, "query">, programId: string, teamId: string, day: string): Promise<number> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 0; // the Brackets: not by date
  await q.query("select pg_advisory_xact_lock(hashtext('scenic-matchups:' || $1))", [programId]);
  const r = await q.query(
    `delete from scenic_matchups
      where program_id = $1 and day = $3::date and team_a = $2 and team_b is null and fill_team is null
        and score_a is null and forfeit is null`,
    [programId, teamId, day],
  );
  return r.rowCount ?? 0;
}
