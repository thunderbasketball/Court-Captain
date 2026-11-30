"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { MyCheckin } from "@/lib/coach-checkin";
import { requestCheckinAction } from "./actions";

const ROLE = { HeadCoach: "Head Coach", AsstCoach: "Assistant Coach" } as const;
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const at = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

// A coach's Game Day check-in (lib/coach-checkin.ts), at the top of their pages on a day they coach: Check in shows
// their 4-digit code, big, to show the gate (with the armband reminder); each game shows ✓ once the gate checks them in,
// and the code is then used up (hidden; Check in again only for a game at another gym).
// While waiting, it looks again every 15 seconds.
export default function CoachCheckin({ start, viewOnly }: { start: MyCheckin; viewOnly: boolean }) {
  const router = useRouter();
  const [mine, setMine] = useState(start);
  const [seen, setSeen] = useState(start);
  if (start !== seen) {
    setSeen(start);
    setMine(start);
  }
  const [error, setError] = useState<string | null>(null);
  const [busy, run] = useTransition();
  const waiting = !!mine.code && mine.games.some((g) => !g.checkedInAt);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [waiting, router]);
  // The code lasts 60 seconds: a countdown, then it's gone and Check in shows again.
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!mine.code || !mine.expiresAt) return;
    const end = Date.parse(mine.expiresAt);
    const tick = () => {
      const s = Math.ceil((end - Date.now()) / 1000);
      if (s <= 0) setMine((m) => ({ ...m, code: null, expiresAt: null }));
      setLeft(Math.max(0, s));
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [mine.code, mine.expiresAt]);
  const allIn = mine.games.every((g) => g.checkedInAt);
  // Checked in for every game: one green line (tap it for the games).
  if (allIn)
    return (
      <details className="group rounded-xl bg-emerald-50 ring-1 ring-emerald-300 dark:bg-emerald-500/10 dark:ring-emerald-400/30">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
          <span className="font-semibold text-emerald-800 dark:text-emerald-300">✓ Checked in for today · wear your armband</span>
          <span className="text-xs text-emerald-700 transition group-open:rotate-180 dark:text-emerald-400">▾</span>
        </summary>
        <ul className="space-y-1 px-3 pb-2 text-xs">
          {mine.games.map((g) => (
            <li key={`${g.matchupId}-${g.teamId}`}>
              <span className="font-semibold">{clock(g.starts)}</span> {g.home} vs {g.away} · {g.gym}
              {g.court ? ` · ${g.court}` : ""} · in {at(g.checkedInAt!)}
              {g.checkedInBy ? ` by ${g.checkedInBy}` : ""}
            </li>
          ))}
        </ul>
      </details>
    );
  return (
    <section className={`rounded-2xl p-4 ring-1 ${allIn ? "bg-emerald-50 ring-emerald-300 dark:bg-emerald-500/10 dark:ring-emerald-400/30" : "bg-amber-50 ring-amber-300 dark:bg-amber-500/10 dark:ring-amber-400/30"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">🏀 Game day check-in</h2>
          <p className="text-xs text-zinc-600 dark:text-zinc-300">
            {mine.games.length} game{mine.games.length === 1 ? "" : "s"} today
          </p>
        </div>
        {!mine.code && !allIn && (
          <button
            type="button"
            disabled={busy || viewOnly}
            onClick={() =>
              run(async () => {
                setError(null);
                const r = await requestCheckinAction();
                if (!r.ok) return setError(r.message);
                setMine({ code: r.code, requestedAt: r.requestedAt, expiresAt: r.expiresAt, used: r.used, games: r.games });
              })
            }
            className="shrink-0 rounded-full bg-emerald-600 px-5 py-2.5 text-base font-bold text-white shadow-sm disabled:opacity-50"
          >
            {busy ? "…" : "Check in"}
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!mine.code && mine.used && allIn && (
        <p className="mt-3 rounded-xl bg-white p-3 text-center text-sm font-semibold text-emerald-700 ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:text-emerald-400 dark:ring-white/10">
          ✓ You&apos;re checked in. Your code has been used. Wear your coach&apos;s armband.
        </p>
      )}
      {mine.code && (
        <div className="mt-3 rounded-xl bg-white p-3 text-center ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
          <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Show this code at the gate</p>
          <p className="my-1 font-mono text-5xl font-bold tracking-[0.3em] tabular-nums">{mine.code}</p>
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Get your coach&apos;s armband at the gate.</p>
          {left !== null && (
            <p className="mt-1 text-xs text-zinc-500">
              Good for {left} second{left === 1 ? "" : "s"}. Not checked in by then? Tap Check in again.
            </p>
          )}
        </div>
      )}
      <ul className="mt-3 space-y-1.5 text-sm">
        {mine.games.map((g) => (
          <li key={`${g.matchupId}-${g.teamId}`} className="flex items-start justify-between gap-2">
            <span className="min-w-0">
              <span className="font-semibold">{clock(g.starts)}</span> {g.home} vs {g.away}
              <span className="block text-xs text-zinc-500">
                {g.gym}
                {g.court ? ` · ${g.court}` : ""} · {ROLE[g.role]}
              </span>
            </span>
            {g.checkedInAt ? (
              <span className="shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-400">✓ In {at(g.checkedInAt)}</span>
            ) : (
              <span className="shrink-0 text-xs text-zinc-500">Not checked in</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
