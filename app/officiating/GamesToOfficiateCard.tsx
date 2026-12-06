import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { officialsBoard } from "@/lib/officiating-schedule";
import { playedGames } from "@/lib/officials-worked";
import { GamesToOfficiate } from "./GamesToOfficiate";
import PlayedGames from "./PlayedGames";

// The Games to officiate card's inside: the board, built only while the card is open; then Played games (who actually
// officiated the last 14 days' games, to fix).
export default async function GamesToOfficiateCard({ org, user }: { org: string; user: SessionUser }) {
  const deps = { pool: db, now: () => new Date() };
  const [board, played] = await Promise.all([officialsBoard(deps, user, org), playedGames(deps, user, org)]);
  if (!board) return null;
  return (
    <>
      <GamesToOfficiate org={org} board={board} />
      {played && <PlayedGames org={org} played={played} />}
    </>
  );
}
