import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { outsideCard } from "@/lib/outside-games";
import OutsideGames from "./OutsideGames";

// 🦓 Other league games (CourtGames; lib/outside-games.ts): the organization's games in another league for an officials
// group, the past 7 days and coming; + adds one.
export default async function OutsideGamesCard({ org, user }: { org: string; user: SessionUser }) {
  const card = await outsideCard({ pool: db, now: () => new Date() }, user, org);
  if (!card) return <p className="text-sm text-zinc-500">Only Owners, Admins and Directors see these games.</p>;
  return <OutsideGames org={org} card={card} />;
}
