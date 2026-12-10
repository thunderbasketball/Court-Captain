import type { WeekStaff, WeekTeam } from "@/lib/game-confirm";
import { TextIcon } from "./CardIcons";
import SubCard from "./SubCard";

// At a Glance (Earl, Dec 10): this week's teams by whether they've confirmed their games. Not confirmed first (by first
// game), each with 💬 Text team staff, opening to its staff and when each was last in the app; then the confirmed teams,
// each with when it confirmed.
const ROLE: Record<string, string> = { HeadCoach: "Head Coach", AsstCoach: "Assistant Coach", AsstCoach2: "Assistant Coach", Manager: "Team Manager", TeamParent: "Team Parent" };

function Staff({ list }: { list: WeekStaff[] }) {
  if (!list.length) return <p className="px-3 pb-2 text-xs text-zinc-500">No staff on this team.</p>;
  return (
    <ul className="space-y-1 px-3 pb-2 text-xs">
      {list.map((s, i) => (
        <li key={i}>
          <span className="font-semibold">{s.name}</span>
          <span className="text-zinc-500"> · {ROLE[s.role] ?? s.role}</span>
          <span className={`block ${s.lastIn ? "text-zinc-500" : "font-semibold text-red-700 dark:text-red-300"}`}>
            {s.lastIn ? `Last in the app ${s.lastIn}` : "Never in the app"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Team({ t }: { t: WeekTeam }) {
  return (
    <li className="flex items-start gap-2">
      <details
        className={`group min-w-0 flex-1 rounded-lg ring-1 ${t.confirmed ? "bg-emerald-50 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/30" : "bg-red-50 ring-red-200 dark:bg-red-500/10 dark:ring-red-500/30"}`}
      >
        <summary className="block cursor-pointer list-none px-3 py-2 [&::-webkit-details-marker]:hidden">
          <span className="text-sm font-semibold">
            <span className="mr-1 inline-block text-zinc-400 transition group-open:rotate-90">›</span>
            {t.team}
          </span>
          {t.confirmed ? (
            <span className="ml-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">✓ confirmed {t.confirmedAt}</span>
          ) : null}
          <span className="block pl-3 text-xs text-zinc-500">
            {t.org} · 1st game {t.firstGame}
          </span>
        </summary>
        <Staff list={t.staff} />
      </details>
      <TextIcon cells={t.staff.map((s) => s.cell)} label={`Text ${t.team} staff`} />
    </li>
  );
}

export default function WeekConfirmations({ teams }: { teams: WeekTeam[] }) {
  const waiting = teams.filter((t) => !t.confirmed);
  const done = teams.filter((t) => t.confirmed).sort((a, b) => a.team.localeCompare(b.team));
  return (
    <SubCard
      title="📅 Game confirmations this week"
      count={waiting.length ? `${waiting.length} not confirmed · ${done.length} of ${teams.length}` : `all ${teams.length} confirmed`}
      warn={waiting.length > 0}
    >
      <div className="space-y-3 p-3">
        <p className="text-xs text-zinc-500">
          Teams with a published game in the next 7 days. A team confirms when one of its coaches taps the green ✓ on their games pop-up; a changed game asks
          again. Tap a team for its staff; 💬 texts its staff.
        </p>
        {waiting.length > 0 && (
          <section>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-red-700 dark:text-red-300">⚠ Not confirmed ({waiting.length})</p>
              <span className="flex items-center gap-1.5 text-xs text-zinc-500">
                Text all their staff
                <TextIcon cells={waiting.flatMap((t) => t.staff.map((s) => s.cell))} label="Text the staff of every team not confirmed" />
              </span>
            </div>
            <ul className="space-y-1.5">
              {waiting.map((t) => (
                <Team key={t.teamId} t={t} />
              ))}
            </ul>
          </section>
        )}
        {done.length > 0 && (
          <details className="group/done">
            <summary className="cursor-pointer list-none text-sm font-semibold text-emerald-700 dark:text-emerald-300 [&::-webkit-details-marker]:hidden">
              <span className="mr-1 inline-block transition group-open/done:rotate-90">›</span>✓ Confirmed ({done.length})
            </summary>
            <ul className="mt-1.5 space-y-1.5">
              {done.map((t) => (
                <Team key={t.teamId} t={t} />
              ))}
            </ul>
          </details>
        )}
      </div>
    </SubCard>
  );
}
