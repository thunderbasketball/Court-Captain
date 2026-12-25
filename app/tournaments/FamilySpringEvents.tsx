"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FamilyEvent } from "@/lib/team-events";
import { availabilityAction } from "./actions";

// 👪 My family (CourtCredit step 2, Earl Dec 25): the events their player's Spring team selected, with Can go / Can't go.
const day = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
const dates = (e: { startsOn: string; endsOn: string }) =>
  e.startsOn === e.endsOn
    ? day(e.startsOn, { weekday: "short", month: "short", day: "numeric" })
    : `${day(e.startsOn, { weekday: "short", month: "short", day: "numeric" })}–${e.startsOn.slice(0, 7) === e.endsOn.slice(0, 7) ? day(e.endsOn, { day: "numeric" }) : day(e.endsOn, { month: "short", day: "numeric" })}`;

export default function FamilySpringEvents({ teamId, events, viewOnly }: { teamId: string; events: FamilyEvent[]; viewOnly: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!events.length) return null;
  const answer = async (eventId: string, player: string, canGo: boolean | null) => {
    setBusy(`${eventId}:${player}`);
    setError(null);
    const r = await availabilityAction(teamId, eventId, player, canGo);
    setBusy(null);
    if (!r.ok) setError(r.message);
    else router.refresh();
  };
  const waiting = events.reduce((n, e) => n + e.kids.filter((k) => k.canGo === null).length, 0);
  return (
    <div className="space-y-2 rounded-xl p-3 ring-1 ring-zinc-950/10 dark:ring-white/10">
      <p className="text-sm font-semibold">
        🏆 Spring Events
        {waiting > 0 && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">{waiting} to answer</span>}
      </p>
      {events.map((e) => (
        <div key={e.id} className="space-y-1 border-t border-zinc-100 pt-2 first:border-0 first:pt-0 dark:border-white/5">
          <p className="text-sm">
            <span className="font-semibold">{e.name}</span>
            {e.registered && <span className="ml-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">✓ Registered</span>}
          </p>
          <p className="text-xs text-zinc-600 dark:text-zinc-300">
            {dates(e)} · 📍 {e.location}
            {e.link && (
              <a href={e.link} target="_blank" rel="noreferrer" className="ml-1.5 font-medium text-thunder-blue dark:text-blue-400">
                Website ↗
              </a>
            )}
          </p>
          {e.kids.map((k) => (
            <div key={k.id} className="flex flex-wrap items-center gap-1.5 text-sm">
              <span className="min-w-16">{k.name}:</span>
              {(
                [
                  [true, "✅ Can go", "bg-emerald-600 text-white ring-emerald-600"],
                  [false, "❌ Can't go", "bg-red-600 text-white ring-red-600"],
                ] as const
              ).map(([v, label, on]) => (
                <button
                  key={label}
                  type="button"
                  disabled={viewOnly || busy === `${e.id}:${k.id}`}
                  aria-pressed={k.canGo === v}
                  onClick={() => answer(e.id, k.id, k.canGo === v ? null : v)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${k.canGo === v ? on : "bg-white text-zinc-700 ring-zinc-300 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-white/15"}`}
                >
                  {label}
                </button>
              ))}
              {k.canGo === null && <span className="text-xs text-zinc-500">Not answered yet</span>}
            </div>
          ))}
        </div>
      ))}
      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}
