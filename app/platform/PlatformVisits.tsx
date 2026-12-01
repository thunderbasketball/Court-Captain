"use client";

import { useState } from "react";
import { PLATFORM_VISIT_RANGES, type PlatformVisitRange, type PlatformVisitStats } from "@/lib/platform-visits";
import BarChart from "../BarChart";
import { card } from "../ui";

// The top of the CourtCaptain page: visits to every organization's pages together (lib/platform-visits.ts), for the
// Last 24 Hrs (per hour), Last 7 Days (per day) and Last 12 Weeks (per week). `start` is Eastern wall-clock time.
const fmt = (start: string, opts: Intl.DateTimeFormatOptions) => new Date(`${start}:00Z`).toLocaleString("en-US", { timeZone: "UTC", ...opts });
const BUCKET: Record<PlatformVisitRange, Intl.DateTimeFormatOptions> = {
  day: { weekday: "short", hour: "numeric" },
  week: { weekday: "short", month: "short", day: "numeric" },
  weeks: { month: "short", day: "numeric" },
};
const TICK: Record<PlatformVisitRange, Intl.DateTimeFormatOptions> = {
  day: { hour: "numeric" },
  week: { weekday: "short" },
  weeks: { month: "short", day: "numeric" },
};
const PER: Record<PlatformVisitRange, string> = { day: "hour", week: "day", weeks: "week" };

export default function PlatformVisits({ stats }: { stats: Record<PlatformVisitRange, PlatformVisitStats> }) {
  const [range, setRange] = useState<PlatformVisitRange>("week");
  const s = stats[range];
  const visits = (n: number) => `${n} visit${n === 1 ? "" : "s"}`;
  return (
    <section className={`${card} mb-4 p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Visits to CourtCaptain</h2>
          <p className="text-xs text-zinc-500">Page views on every organization&apos;s pages, per {PER[range]} (Eastern time)</p>
        </div>
        <div role="tablist" aria-label="Time range" className="flex rounded-full bg-zinc-100 p-0.5 text-xs dark:bg-white/10">
          {PLATFORM_VISIT_RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              role="tab"
              aria-selected={range === r.key}
              onClick={() => setRange(r.key)}
              className={`rounded-full px-2.5 py-1 font-medium whitespace-nowrap ${
                range === r.key ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-white" : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 mb-3 flex gap-6">
        {[
          [s.views, "Visits"],
          [s.people, "Different people"],
          [s.orgs, "Organizations"],
        ].map(([n, what]) => (
          <p key={what}>
            <span className="block text-2xl font-semibold tabular-nums">{n}</span>
            <span className="text-xs text-zinc-500">{what}</span>
          </p>
        ))}
      </div>
      <BarChart
        key={range}
        bars={s.buckets.map((b) => ({
          key: b.start,
          n: b.n,
          label: `${range === "weeks" ? "Week of " : ""}${fmt(b.start, BUCKET[range])}: ${visits(b.n)}`,
        }))}
        summary={`${visits(s.views)} in the ${PLATFORM_VISIT_RANGES.find((r) => r.key === range)!.label.toLowerCase()}`}
        first={fmt(s.buckets[0].start, TICK[range])}
        last={fmt(s.buckets.at(-1)!.start, TICK[range])}
        ariaLabel={`Visits per ${PER[range]}`}
      />
    </section>
  );
}
