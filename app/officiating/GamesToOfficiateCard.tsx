import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { officialsBoard } from "@/lib/officiating-schedule";
import { playedGames } from "@/lib/officials-worked";
import { GamesToOfficiate } from "./GamesToOfficiate";
import PlayedGames from "./PlayedGames";
import { groupAvailability } from "@/lib/official-availability";
import { incidentsToSettle } from "@/lib/game-incidents";
import { schedulesOfficials } from "@/lib/officials";
import SettleList from "../scores/SettleList";
import SubCard from "../SubCard";
import CrewSizes from "./CrewSizes";
import { crewSizes, tunesCrew } from "@/lib/official-crew";

// The Games to officiate card's inside: the board, built only while the card is open; then Played games (who actually
// officiated the last 14 days' games, to fix). On top, for its Schedulers: technicals and ejections rejected by the other
// side on its officials' games, to settle (lib/game-incidents).
export default async function GamesToOfficiateCard({ org, user }: { org: string; user: SessionUser }) {
  const deps = { pool: db, now: () => new Date() };
  const [board, played, toSettle, crew] = await Promise.all([
    officialsBoard(deps, user, org),
    playedGames(deps, user, org),
    schedulesOfficials(db, user, org).then((may) => (may ? incidentsToSettle(db, org) : [])),
    // Officials per game: the group's Admins and Directors of Officials (Earl, Dec 9).
    tunesCrew(db, user, org).then((may) => (may ? crewSizes(db, org, new Date()) : null)),
  ]);
  if (!board) return null;
  // What each official said they're available for, for the board's days (as the Scheduler View shows).
  const availability = await groupAvailability(db, org, board.days.map((d) => d.date));
  return (
    <>
      {toSettle.length > 0 && (
        <SubCard title="Technicals & ejections to settle" count={toSettle.length} alert open>
          <SettleList list={toSettle} canAct={!user.actingBy} />
        </SubCard>
      )}
      <GamesToOfficiate org={org} board={board} availability={availability} />
      {crew && (
        <SubCard title="Officials per game" count={crew.some((r) => r.officials !== r.standard) ? "tuned" : "standard"}>
          <CrewSizes officialsOrg={org} rows={crew} canEdit={!user.actingBy} />
        </SubCard>
      )}
      {played && <PlayedGames org={org} played={played} />}
    </>
  );
}
