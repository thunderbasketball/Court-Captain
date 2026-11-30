"use client";

import { useState, useTransition } from "react";
import { setAvailabilityAction } from "./actions";

type Day = { date: string; allDay: boolean; hours: number[]; setAt: string | null; setBy?: string | null };
const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const ap = (h: number) => (h < 12 ? "AM" : "PM");
const h12 = (h: number) => ((h + 11) % 12) + 1;
// "9–10 AM", "11 AM–12 PM", "8–9 PM"
const hourLabel = (h: number) => `${h12(h)}${ap(h) === ap(h + 1) ? "" : ` ${ap(h)}`}–${h12(h + 1)} ${ap(h + 1)}`;
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

// An official's availability: a card per upcoming Game Day (open within 7 days, else closed), each a list of checkboxes:
// All day on top, each hour from 9 AM to 9 PM, Not available at the bottom. Saved at once. Read only while viewing as them.
// `coachId`: another official's (the group's staff set it for them; who set each day shows).
export default function AvailabilityCard({
  org,
  days: start,
  canEdit,
  today,
  coachId,
}: {
  org: string;
  days: Day[];
  canEdit: boolean;
  today: string;
  coachId?: string;
}) {
  const [days, setDays] = useState(start);
  const [busy, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!days.length) return <p className="text-sm text-zinc-500">No upcoming Game Days yet.</p>;
  const save = (date: string, allDay: boolean, hours: number[]) => {
    const before = days;
    setError(null);
    setDays(days.map((d) => (d.date === date ? { ...d, allDay, hours, setAt: new Date().toISOString(), setBy: null } : d)));
    run(async () => {
      const r = await setAvailabilityAction(org, date, allDay, hours, coachId);
      if (!r.ok) {
        setDays(before);
        setError(r.message);
      }
    });
  };
  const label = (checked: boolean, tone = "text-emerald-700 dark:text-emerald-400") =>
    `flex items-center gap-2 py-1 text-sm ${checked ? `font-medium ${tone}` : ""} ${canEdit ? "cursor-pointer" : "opacity-60"}`;
  const week = new Date(`${today}T12:00:00Z`);
  week.setUTCDate(week.getUTCDate() + 7);
  const soon = week.toISOString().slice(0, 10);
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">
        {coachId
          ? "Open a Game Day and check All day, the hours they can officiate, or Not available. Saved as you check."
          : "Open a Game Day and check All day, the hours you can officiate, or Not available. Saved as you check."}
      </p>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {days.map((d) => {
        const all = d.allDay || HOURS.every((h) => d.hours.includes(h));
        const none = !all && !d.hours.length && !!d.setAt;
        const summary = all ? "All day" : d.hours.length ? `${d.hours.length} hour${d.hours.length === 1 ? "" : "s"}` : none ? "Not available" : "Not set";
        return (
          // A card per Game Day: the next 7 days open, later ones closed.
          <details key={d.date} open={d.date <= soon} className="group/day overflow-hidden rounded-xl bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-sm [&::-webkit-details-marker]:hidden">
              <span className="font-semibold">{dayLabel(d.date)}</span>
              <span className={`text-xs ${all || d.hours.length ? "font-semibold text-emerald-700 dark:text-emerald-400" : none ? "font-semibold text-red-600 dark:text-red-400" : "text-zinc-500"}`}>
                {summary} <span className="inline-block transition group-open/day:rotate-180">▾</span>
              </span>
            </summary>
            <div className="flex flex-col border-t border-zinc-100 px-3 py-2 dark:border-white/5">
              <label className={`${label(all)} border-b border-zinc-100 pb-2 dark:border-white/5`}>
                <input type="checkbox" className="size-4 accent-emerald-600" checked={all} disabled={!canEdit || busy} onChange={() => save(d.date, !all, all ? [] : HOURS)} />
                All day
              </label>
              {HOURS.map((h) => {
                const on = all || d.hours.includes(h);
                return (
                  <label key={h} className={label(on)}>
                    <input
                      type="checkbox"
                      className="size-4 accent-emerald-600"
                      checked={on}
                      disabled={!canEdit || busy}
                      onChange={() => {
                        const now = all ? [...HOURS] : d.hours;
                        const next = on ? now.filter((x) => x !== h) : [...now, h];
                        save(d.date, next.length === HOURS.length, next);
                      }}
                    />
                    {hourLabel(h)}
                  </label>
                );
              })}
              <label className={`${label(none, "text-red-600 dark:text-red-400")} mt-1 border-t border-zinc-100 pt-2 dark:border-white/5`}>
                <input type="checkbox" className="size-4 accent-red-600" checked={none} disabled={!canEdit || busy} onChange={() => save(d.date, false, [])} />
                Not available
              </label>
              {d.setBy && d.setAt && <p className="pt-1 text-[11px] text-zinc-500">Set by {d.setBy}</p>}
            </div>
          </details>
        );
      })}
    </div>
  );
}
