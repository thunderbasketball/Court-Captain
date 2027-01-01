"use client";

import { useEffect, useRef } from "react";
import { dialogCls } from "./client-ui";
import type { Flag, RatingsWeek } from "@/lib/scheduler-ratings";

const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" });

const FLAG: Record<Exclude<Flag, null>, { label: string; cls: string }> = {
  help: { label: "Needs help", cls: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200" },
  watch: { label: "Watch", cls: "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200" },
  good: { label: "Doing well", cls: "bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-200" },
  few: { label: "Too few games", cls: "bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300" },
};

// 🦓 The Scheduler's ratings (Earl, Jan 1): Saturday to Tuesday, once a day (a new login shows it again), the last
// Game Day's officiating ratings by official, lowest first. Who rated is never shown.
export default function SchedulerRatingsPopup({ weeks, preview = false }: { weeks: RatingsWeek[]; preview?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const key = weeks.map((w) => `${w.org}-${w.date}`).join(",");
  useEffect(() => {
    // View as: shown every time, leaving the real Scheduler's timing alone.
    if (!preview) document.cookie = `scheduler_ratings_seen=1; path=/; max-age=86400; SameSite=Lax`;
    if (!dialog.current?.open) dialog.current?.showModal();
  }, [key, preview]);
  return (
    <dialog ref={dialog} className={dialogCls} aria-labelledby="scheduler-ratings-title">
      <div className="flex max-h-[85vh] flex-col p-5">
        <h2 id="scheduler-ratings-title" className="text-lg font-semibold">
          🦓 How the officiating was rated
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Head Coaches rate each game&apos;s officiating 1 to 5. Each official gets the rating of every game they worked. Who rated is never shown.
        </p>
        <div className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto">
          {weeks.map((w) => (
            <section key={w.org} className="space-y-2">
              <p className="text-sm text-zinc-500">
                {weeks.length > 1 ? `${w.orgName} · ` : ""}
                <span className="font-semibold text-zinc-900 dark:text-white">{dayLabel(w.date)}</span>
              </p>
              <div className="grid grid-cols-3 gap-2 text-center">
                <Box value={w.average != null ? w.average.toFixed(1) : "—"} label="average" />
                <Box value={String(w.games)} label="games rated" />
                <Box value={String(w.ratings)} label="ratings" />
              </div>
              <ul className="divide-y divide-zinc-100 rounded-xl ring-1 ring-zinc-950/10 dark:divide-white/5 dark:ring-white/10">
                <li className="grid grid-cols-[1fr_3.5rem_3.5rem] gap-2 px-3 py-1.5 text-[11px] font-semibold text-zinc-500">
                  <span>Official</span>
                  <span className="text-right">That day</span>
                  <span className="text-right">Season</span>
                </li>
                {w.officials.map((o) => (
                  <li key={o.id} className="grid grid-cols-[1fr_3.5rem_3.5rem] items-center gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{o.name}</span>
                      {o.flag && (
                        <span className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${FLAG[o.flag].cls}`}>
                          {FLAG[o.flag].label}
                        </span>
                      )}
                    </span>
                    <span className="text-right tabular-nums">
                      {o.day.average.toFixed(1)}
                      <span className="block text-[10px] text-zinc-500">
                        {o.day.count} game{o.day.count === 1 ? "" : "s"}
                      </span>
                    </span>
                    <span className="text-right tabular-nums">
                      {o.season.average.toFixed(1)}
                      <span className="block text-[10px] text-zinc-500">
                        {o.season.count} game{o.season.count === 1 ? "" : "s"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-zinc-500">
                Needs help: Season average under 3. Watch: half a point or more below their Season that day. Doing well: 4 or better.
                Too few games: under 3 rated.
              </p>
            </section>
          ))}
        </div>
        <form method="dialog" className="mt-4 flex justify-end">
          <button className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900">
            Got it
          </button>
        </form>
      </div>
    </dialog>
  );
}

function Box({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-xl bg-zinc-50 px-2 py-2 ring-1 ring-zinc-950/5 dark:bg-zinc-800 dark:ring-white/10">
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      <p className="text-[11px] text-zinc-500">{label}</p>
    </div>
  );
}
