import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { officialGamesToReport } from "@/lib/game-incidents";
import { easternDate, timeLabel } from "@/lib/time";
import Incidents from "../scores/Incidents";
import OfficialNotes from "../scores/OfficialNotes";
import { officialNotes } from "@/lib/official-notes";
import SubCard from "../SubCard";

const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

// 🟨 Technicals & ejections (Earl, Dec 6): an official's League games from the past week (through today), each with what's
// been noted on it and + Technical or ejection, reported as the game's official; the Scorer confirms or rejects it.
export default async function OfficialIncidents({ user }: { user: SessionUser }) {
  const games = await officialGamesToReport(db, user.coachId, easternDate(new Date()));
  if (!games.length) return null;
  const notes = await officialNotes(db, games.map((g) => g.id));
  const n = games.reduce((k, g) => k + g.incidents.length, 0);
  const waiting = games.some((g) => g.incidents.some((x) => x.disputed));
  return (
    <SubCard title="Past games: 🟨 technicals, ejections & notes" count={`${games.length} game${games.length === 1 ? "" : "s"}${n ? ` · ${n} noted` : ""}`} warn={waiting}>
      <p className="mb-2 text-xs text-zinc-500">Your League games from the past 7 days. Under a game, tap + Technical or ejection to report one (the Scorer confirms it), or + Game note for anything the League or the host should know.</p>
      <ul className="divide-y divide-zinc-100 dark:divide-white/5">
        {games.map((g) => (
          <li key={g.id} className="space-y-1.5 py-2 text-sm">
            <p className="text-xs text-zinc-500">
              {dayLabel(g.day)}
              {g.starts && ` · ${timeLabel(g.starts)}`} · {g.program}
            </p>
            <p className="font-medium">
              {g.away} <span className="font-normal text-zinc-500">at</span> {g.home}
            </p>
            <Incidents gameId={g.id} home={g.home} away={g.away} list={g.incidents} viewOnly={!!user.actingBy} as="official" />
            {/* Notes for the League and the host (lib/official-notes). */}
            <OfficialNotes gameId={g.id} list={notes.filter((x) => x.matchupId === g.id)} me={user.coachId} viewOnly={!!user.actingBy} />
          </li>
        ))}
      </ul>
    </SubCard>
  );
}
