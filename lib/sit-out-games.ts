import type { Queryable } from "./sql";

// A team sitting out a Game Day (Earl, Dec 13): its game that day with no one left to play it comes off (not once scored):
// against TBD, or against a team that sits out that day too (Earl, Dec 15: 8G Thunder Black and 7G Loy both sat out, and
// their game stayed). Either side of the game. A game whose other team still plays stays: Matchups shows the sitting-out
// side as TBD to fill. Run inside the sit-out's transaction. Returns how many came off.
export async function dropEmptyGames(q: Pick<Queryable, "query">, programId: string, teamId: string, day: string): Promise<number> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 0; // the Brackets: not by date
  await q.query("select pg_advisory_xact_lock(hashtext('scenic-matchups:' || $1))", [programId]);
  const r = await q.query(
    `delete from scenic_matchups m
      where m.program_id = $1 and m.day = $3::date and (m.team_a = $2 or m.team_b = $2)
        and m.score_a is null and m.forfeit is null
        and ((case when m.team_a = $2 then m.team_b else m.team_a end) is null
             or exists (select 1 from scenic_team_off o
                         where o.program_id = $1 and o.off = $4
                           and o.team_id = case when m.team_a = $2 then m.team_b else m.team_a end))`,
    [programId, teamId, day, day],
  );
  return r.rowCount ?? 0;
}
