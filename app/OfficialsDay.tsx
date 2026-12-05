import { money, type HostOfficial } from "@/lib/official-pay";
import { formatCell } from "@/lib/phone";
import { timeLabel } from "@/lib/time";
import { EmailLink, PhoneLink } from "./ui";

export type OfficialsGame = { id: string; starts: string | null; home: string; away: string; gym: string | null; court: string | null };

// Home's Officials card (under Scores, on a Game Day): the officials at its gyms today (the hosting site pays them): each one's cell and email, Level, the games they'll work
// and what's owed for the day (the League's rate for their Level; games they can't make aren't counted).
export default function OfficialsDay({ officials, games }: { officials: HostOfficial[]; games: OfficialsGame[] }) {
  const byId = new Map(games.map((g) => [g.id, g]));
  if (!officials.length) return <p className="text-sm text-zinc-500">No officials assigned to these games yet.</p>;
  return (
    <ul className="space-y-2">
      {officials.map((o) => (
        <li key={o.id} className="rounded-lg bg-zinc-50 p-2 text-sm ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
          <div className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 font-semibold">
              {o.name} {o.level && <span className="text-xs font-normal text-zinc-500">· {o.level}</span>}
            </span>
            <span className="shrink-0 text-right">
              <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{money(o.owed)}</span>
              <span className="block text-[11px] text-zinc-500">
                owed{o.unpriced ? ` + ${o.unpriced} game${o.unpriced === 1 ? "" : "s"} without a rate` : ""}
              </span>
            </span>
          </div>
          <p className="text-xs">
            <PhoneLink cell={o.cell} label={formatCell(o.cell)} />
            {o.email && (
              <>
                {" · "}
                <EmailLink email={o.email} />
              </>
            )}
          </p>
          <ul className="mt-1 space-y-0.5 text-xs">
            {o.games.map((x) => {
              const g = byId.get(x.matchupId);
              if (!g) return null;
              return (
                <li key={x.matchupId} className={`flex gap-2 ${x.response === "no" ? "text-red-600 line-through dark:text-red-400" : ""}`}>
                  <span className="w-14 shrink-0 tabular-nums">{g.starts ? timeLabel(g.starts) : "TBA"}</span>
                  <span className="min-w-0">
                    {g.away} at {g.home}
                    <span className="text-zinc-500">
                      {" · "}
                      {g.gym}
                      {g.court && g.court !== "Main" ? `, ${g.court}` : ""}
                      {x.cents !== null && x.response !== "no" ? ` · ${money(x.cents)}` : ""}
                    </span>
                    {x.response === "no" && <span className="ml-1 no-underline">(can&apos;t make it)</span>}
                    {x.response === "yes" && <span className="ml-1 text-emerald-700 dark:text-emerald-400">✓</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}
