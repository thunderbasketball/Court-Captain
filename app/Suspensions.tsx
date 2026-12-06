import type { GameSuspension } from "@/lib/suspensions";

// Who's suspended for a game (lib/game-incidents suspensionMap; Earl, Dec 6), under it on a schedule: ⛔ the team, then
// the rule's line ("SUSPENDED: Bo Fay (coach). 1st ejection (Dec 5): sits out this game…").
export default function Suspensions({ list }: { list?: readonly GameSuspension[] }) {
  if (!list?.length) return null;
  return (
    <span className="mt-0.5 block space-y-0.5">
      {list.map((x, i) => (
        <span key={i} className="block rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/10 dark:text-red-300">
          ⛔ {x.team}: {x.line.replace(/^SUSPENDED: /, "Suspended: ")}
        </span>
      ))}
    </span>
  );
}
