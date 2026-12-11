import { money } from "@/lib/official-pay";
import type { PayDay } from "@/lib/official-pay-report";
import SubCard from "./SubCard";

// 💵 Officials' Pay (lib/official-pay-report.ts): a card a date, newest first (the latest one played, or today's, open): what's owed in all and
// at each gym, then each official by last name with their games and pay.
const long = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const games = (n: number) => `${n} game${n === 1 ? "" : "s"}`;
export const payDate = (w: Pick<PayDay, "day">) => long(w.day);
// The date people look at first: the latest one played (or today's); before any, the next one.
export const latestPay = (days: PayDay[]) => days.find((d) => !d.toCome) ?? days[days.length - 1];

export default function OfficialPayReport({ days }: { days: PayDay[] }) {
  const latest = latestPay(days);
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">
        Each official&apos;s games at your gyms on each date, at the League&apos;s current pay for their Level. Games they said they can&apos;t make
        aren&apos;t counted.
      </p>
      {days.map((w) => (
        <SubCard key={w.day} title={payDate(w)} count={`${w.toCome ? "coming up · " : ""}${money(w.owed)}`} open={w === latest}>
          <div className="space-y-3 text-sm">
            <p>
              <span className="text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{money(w.owed)}</span>{" "}
              <span className="text-zinc-500">
                owed · {w.officials.length} official{w.officials.length === 1 ? "" : "s"} · {games(w.games)}{w.toCome ? " to play" : ""}
              </span>
            </p>
            {(w.nobody > 0 || w.unpriced > 0) && (
              <ul className="space-y-0.5 text-xs text-amber-800 dark:text-amber-300">
                {w.nobody > 0 && <li>{games(w.nobody)} with no official down: not in the total.</li>}
                {w.unpriced > 0 && <li>{w.unpriced} without a pay rate (the League sets it, or their Level isn&apos;t set): not in the total.</li>}
              </ul>
            )}
            {w.gyms.length > 0 && (
              <ul className="space-y-0.5">
                {w.gyms.map((g, n) => (
                  <li key={n} className="flex justify-between gap-2">
                    <span className="min-w-0">
                      {g.name} <span className="text-xs text-zinc-500">· {games(g.games)}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">{money(g.owed)}</span>
                  </li>
                ))}
              </ul>
            )}
            {w.officials.length ? (
              <ul className="space-y-2">
                {w.officials.map((o) => (
                  <li key={o.id} className="rounded-lg bg-zinc-50 p-2 ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 font-semibold">
                        {o.name}{" "}
                        <span className="text-xs font-normal text-zinc-500">
                          {o.level ? `· ${o.level} ` : ""}· {games(o.games)}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{money(o.owed)}</span>
                    </div>
                    {/* Which gym: said once above when there's only one. */}
                    <ul className="mt-0.5 text-xs text-zinc-500">
                      {w.gyms.length > 1 && o.lines.map((l, n) => (
                        <li key={n} className="flex justify-between gap-2">
                          <span className="min-w-0">
                            {l.gym} · {games(l.games)}
                          </span>
                          <span className="shrink-0 tabular-nums">{money(l.cents)}</span>
                        </li>
                      ))}
                    </ul>
                    {o.unpriced > 0 && <p className="text-xs text-amber-800 dark:text-amber-300">{games(o.unpriced)} without a pay rate</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-zinc-500">No officials down for these games.</p>
            )}
          </div>
        </SubCard>
      ))}
    </div>
  );
}
