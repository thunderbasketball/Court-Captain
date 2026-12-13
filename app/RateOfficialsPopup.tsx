"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { GameToRate } from "@/lib/official-ratings";
import { timeLabel } from "@/lib/time";
import { dialogCls } from "./client-ui";
import { rateGames } from "./official-ratings-actions";

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const WORDS = ["", "Worst", "Poor", "OK", "Good", "Best"];

// Head Coaches: rate the officiating of each game their team played, 1 (worst) to 5 (best). Anonymous. Asked until each
// is rated (it can't be closed any other way); Save once every game has a rating.
export default function RateOfficialsPopup({ games }: { games: GameToRate[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const saved = useRef(false);
  const key = games.map((g) => g.id).join(",");
  useEffect(() => {
    if (key && !dialog.current?.open) dialog.current?.showModal();
  }, [key]);
  const done = games.every((g) => ratings[g.id]);
  const save = () =>
    start(async () => {
      setError(null);
      const r = await rateGames(games.map((g) => ({ id: g.id, rating: ratings[g.id] })));
      if (!r.ok) return setError(r.message);
      saved.current = true;
      dialog.current?.close();
      router.refresh();
    });
  return (
    <dialog ref={dialog} className={dialogCls} onCancel={(e) => e.preventDefault()}
      // Closed any other way before saving (a phone's Back pressed twice): it comes right back (Dec 12: never missed).
      onClose={() => {
        if (!saved.current) setTimeout(() => dialog.current && !dialog.current.open && dialog.current.showModal(), 0);
      }}
      aria-labelledby="rate-officials-title"
    >
      <div className="flex max-h-[85vh] flex-col p-5">
        <h2 id="rate-officials-title" className="text-lg font-semibold">
          🦓 Rate the officiating
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          How was the officiating in this game? 1 is the worst, 5 the best. Your answer is anonymous: no one sees who rated.
        </p>
        <ul className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
          {games.map((g) => (
            <li key={g.id} className="rounded-xl bg-zinc-50 p-3 text-sm ring-1 ring-zinc-950/5 dark:bg-zinc-800 dark:ring-white/10">
              <p className="text-xs text-zinc-500">
                {day(g.day)} · {timeLabel(g.starts)}
                {g.gym && ` · ${g.gym}`}
              </p>
              <p className="font-medium">
                {g.team} vs {g.opponent}
              </p>
              <div className="mt-2 grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={`Officiating for ${g.team} vs ${g.opponent}`}>
                {[1, 2, 3, 4, 5].map((n) => {
                  const on = ratings[g.id] === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setRatings({ ...ratings, [g.id]: n })}
                      className={`rounded-lg py-1.5 text-center ring-1 ${on ? "bg-thunder-blue text-white ring-thunder-blue" : "bg-white ring-zinc-300 dark:bg-zinc-900 dark:ring-white/15"}`}
                    >
                      <span className="block text-base font-semibold">{n}</span>
                      <span className={`block text-[10px] ${on ? "text-white/80" : "text-zinc-500"}`}>{WORDS[n]}</span>
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
        {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <button type="button" disabled={busy || !done} onClick={save} className="mt-3 w-full rounded-full bg-thunder-blue px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
          {busy ? "Saving…" : done ? "Save ratings" : `Rate ${games.length === 1 ? "the game" : `all ${games.length} games`} to save`}
        </button>
      </div>
    </dialog>
  );
}
