import { db } from "@/lib/db";
import { teamFollowers } from "@/lib/team-followers";

// A team's follower number on its page (lib/team-followers.ts): devices of its staff, families and followers, each once.
// Its page is for its staff and the organization's, so it says how many are which.
export default async function TeamFollowers({ leagueTeamIds }: { leagueTeamIds: string[] }) {
  if (!leagueTeamIds.length) return null;
  const c = await teamFollowers(db, leagueTeamIds, new Date());
  if (!c.total) return <p className="text-sm text-zinc-500 dark:text-zinc-400">⭐ No followers yet</p>;
  const parts = [c.staff && `${c.staff} staff`, c.family && `${c.family} ${c.family === 1 ? "family" : "families"}`, c.follow && `${c.follow} following`].filter(Boolean);
  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-300">
      <span className="font-semibold">
        ⭐ {c.total} {c.total === 1 ? "follower" : "followers"}
      </span>
      {parts.length > 0 && <span className="text-zinc-500 dark:text-zinc-400"> · {parts.join(" · ")}</span>}
    </p>
  );
}
