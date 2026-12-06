"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { WeekGame } from "@/lib/game-confirm";
import { timeLabel } from "@/lib/time";
import { dialogCls } from "./client-ui";
import GymNote from "./GymNote";
import DirectionsLink from "./DirectionsLink";
import { confirmMyWeek } from "./game-confirm-actions";

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric", timeZone: "UTC" });

// A Head or Assistant Coach within 96 hours of their next game: this week's games pop up until they tap the green ✓
// (it can't be closed any other way). A game that changed since they last confirmed is marked Changed.
export default function WeekGamesPopup({ games }: { games: WeekGame[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const key = games.map((g) => `${g.team}:${g.id}`).join(",");

  useEffect(() => {
    if (key && !dialog.current?.open) dialog.current?.showModal();
  }, [key]);

  if (!games.length) return null;
  const days = [...new Set(games.map((g) => g.date))];
  return (
    <dialog ref={dialog} className={dialogCls} onCancel={(e) => e.preventDefault()} aria-labelledby="week-games-title">
      <div className="flex max-h-[85vh] flex-col p-5">
        <div className="flex items-center gap-2">
          <span className="text-2xl" aria-hidden>
            🏀
          </span>
          <h2 id="week-games-title" className="text-lg font-semibold">
            Your games this week
          </h2>
        </div>
        <p className="mt-1 text-sm text-zinc-500">Check the days, times and places, then tap the green ✓ to confirm you&apos;ve seen them.</p>
        <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto">
          {days.map((d) => (
            <section key={d}>
              <h3 className="text-sm font-semibold text-zinc-600 dark:text-zinc-300">{day(d)}</h3>
              <ul className="mt-1 space-y-1.5">
                {games
                  .filter((g) => g.date === d)
                  .map((g) => (
                    <li
                      key={`${g.team}:${g.id}`}
                      className={`rounded-xl p-3 text-sm ring-1 ${g.changed ? "bg-amber-50 ring-amber-300 dark:bg-amber-950/40 dark:ring-amber-700" : "bg-zinc-50 ring-zinc-950/5 dark:bg-zinc-800 dark:ring-white/10"}`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold">{g.starts ? timeLabel(g.starts) : "Time TBD"}</span>
                        {g.changed && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">Changed</span>}
                      </div>
                      <p className="mt-0.5">
                        <span className="font-medium">{g.team}</span> {g.home ? "vs" : "at"} {g.opponent}
                        <span className="text-zinc-500"> · {g.home ? "Home" : "Away"}</span>
                      </p>
                      <p className="text-xs text-zinc-500">
                        {g.gym ? `${g.gym}${g.court ? `, ${g.court}` : ""}` : "Place TBD"}
                        <DirectionsLink href={g.map} />
                      </p>
                      <GymNote note={g.note} />
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="mt-4 flex flex-col items-center gap-1">
          <button
            type="button"
            disabled={busy}
            aria-label="Confirm I've seen my games"
            className="flex size-16 items-center justify-center rounded-full bg-emerald-500 text-3xl font-bold text-white shadow-md ring-4 ring-emerald-200 hover:bg-emerald-600 disabled:opacity-50 dark:ring-emerald-900"
            onClick={() =>
              start(async () => {
                const r = await confirmMyWeek();
                if (!r.ok) return setError(r.message);
                dialog.current?.close();
                router.refresh();
              })
            }
          >
            {busy ? "…" : "✓"}
          </button>
          <span className="text-xs text-zinc-500">I&apos;ve seen my games</span>
        </div>
      </div>
    </dialog>
  );
}
