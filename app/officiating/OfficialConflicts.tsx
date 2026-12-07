import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { conflictTeams, myConflicts } from "@/lib/official-conflicts";
import { easternDate } from "@/lib/time";
import SubCard from "../SubCard";
import ConflictsForm from "./ConflictsForm";

// 🚫 My team conflicts (Earl, Dec 6): League teams an official shouldn't officiate, each with what the conflict is.
// Only for officials (in an officials group). Their assigners see these on the board; they're never put on those games.
export default async function OfficialConflicts({ user }: { user: SessionUser }) {
  const official = await db.query("select 1 from org_officials where coach_id = $1 limit 1", [user.coachId]);
  if (!official.rowCount) return null;
  const [mine, teams] = await Promise.all([myConflicts(db, user.coachId), conflictTeams(db, user.coachId, easternDate(new Date()))]);
  return (
    <SubCard title="🚫 My team conflicts" count={mine.length}>
      <p className="mb-2 text-xs text-zinc-500">
        A team you shouldn&apos;t officiate (a family member plays on it, you coach it…). Your assigners see it, and you won&apos;t be put on its games.
      </p>
      <ConflictsForm mine={mine} teams={teams} viewOnly={!!user.actingBy} />
    </SubCard>
  );
}
