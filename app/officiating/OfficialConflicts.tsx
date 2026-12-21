import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { conflictTeams, myConflicts } from "@/lib/official-conflicts";
import { easternDate } from "@/lib/time";
import SubCard from "../SubCard";
import ConflictsForm from "./ConflictsForm";

// 🚫 My team conflicts (Earl, Dec 6): League teams an official shouldn't officiate, each with what the conflict is.
// Only for officials (in an officials group). Their assigners see these on the board; they're never put on those games.
// `bare`: without its own sub-card (inside a card of the same name: the new view's Official view).
export default async function OfficialConflicts({ user, bare = false }: { user: SessionUser; bare?: boolean }) {
  const official = await db.query("select 1 from org_officials where coach_id = $1 limit 1", [user.coachId]);
  if (!official.rowCount) return null;
  const [mine, teams] = await Promise.all([myConflicts(db, user.coachId), conflictTeams(db, user.coachId, easternDate(new Date()))]);
  const body = (
    <>
      <p className="mb-2 text-xs text-zinc-500">
        A team you shouldn&apos;t officiate (a family member plays on it, you coach it…). Your assigners see it, and you won&apos;t be put on its games.
      </p>
      {/* Marking is the official's own: while someone views the app as them (View as), it's shown only. */}
      {user.actingBy && <p className="mb-2 text-xs text-amber-700 dark:text-amber-300">Viewing as them: only they can add or remove a team.</p>}
      <ConflictsForm mine={mine} teams={teams} viewOnly={!!user.actingBy} />
    </>
  );
  if (bare) return body;
  return (
    <SubCard title="🚫 My team conflicts" count={mine.length}>
      {body}
    </SubCard>
  );
}
