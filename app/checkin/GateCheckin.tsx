"use client";

import { useEffect, useState, useTransition } from "react";
import type { GateCoach } from "@/lib/coach-checkin";
import { confirmCheckinAction, gateListAction } from "./actions";

const ROLE = { HeadCoach: "Head Coach", AsstCoach: "Asst Coach" } as const;
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const at = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

// The gate's Coaches check-in (lib/coach-checkin.ts): the coaches who tapped Check in for games at this organization's
// gyms today, in the order they arrived, each with their 4-digit code. Look at the code on the coach's phone: ✓ only
// when it matches (a different code: not that coach), then hand over an armband. A code lasts 60 seconds. Looks again
// every 5 seconds while it's on screen.
export default function GateCheckin({ org, start }: { org: string; start: GateCoach[] }) {
  const [list, setList] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, run] = useTransition();
  const [handed, setHanded] = useState<string | null>(null); // the coach just checked in: the armband reminder
  useEffect(() => {
    const t = setInterval(async () => {
      if (document.hidden) return; // the phone's screen off or another tab: no need to look (Dec 10)
      const r = await gateListAction(org);
      if (r.ok) setList(r.list);
    }, 5_000);
    return () => clearInterval(t);
  }, [org]);
  // Waiting at the gate, in the order they arrived; checked in, collapsed below, by division, level, grade and team.
  const waiting = list.filter((c) => !c.checkedInAt);
  const done = list
    .filter((c) => c.checkedInAt)
    .sort((a, b) => (a.games[0]?.sortKey ?? "").localeCompare(b.games[0]?.sortKey ?? "") || a.name.localeCompare(b.name));
  return (
    <div className="space-y-3">
      <p className="text-xs text-zinc-500">
        Coaches show up here when they tap Check in on their phone. Look at the 4-digit code on their phone: tap ✓ only when it matches the
        code here (a different code means it isn&apos;t that coach). Then give them a coach&apos;s armband. A code lasts 60 seconds.
      </p>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
      {handed && (
        <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">
          ✓ {handed} checked in: give them their armband.
        </p>
      )}
      <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
        Waiting ({waiting.length}) · in order of arrival
      </p>
      {!waiting.length ? (
        <p className="text-sm text-zinc-500">Nobody waiting. Coaches show up here when they tap Check in.</p>
      ) : (
        <ol className="divide-y divide-zinc-100 dark:divide-white/5">
          {waiting.map((c, i) => (
            <li key={c.coachId} className="flex items-center gap-3 py-2">
              <span className="w-5 shrink-0 text-right text-xs text-zinc-400 tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{c.name}</span>
                {c.games.map((g) => (
                  <span key={`${g.matchupId}-${g.teamId}`} className="block truncate text-xs text-zinc-500">
                    {ROLE[g.role]} · {g.team} · {clock(g.starts)} · {g.gym}
                    {g.court ? ` · ${g.court}` : ""}
                  </span>
                ))}
                <span className="block text-[11px] text-zinc-400">Arrived {at(c.arrivedAt)}</span>
              </span>
              {c.code ? (
                <>
                  <span className="shrink-0 rounded-lg bg-zinc-100 px-2 py-1 font-mono text-xl font-bold tracking-widest tabular-nums dark:bg-white/10">{c.code}</span>
                  <button
                    type="button"
                    disabled={busy === c.coachId}
                    aria-label={`Codes match: check ${c.name} in`}
                    onClick={() => {
                      setBusy(c.coachId);
                      setError(null);
                      run(async () => {
                        const r = await confirmCheckinAction(org, c.coachId);
                        setBusy(null);
                        if (!r.ok) return setError(r.message);
                        setHanded(c.name);
                        const l = await gateListAction(org);
                        if (l.ok) setList(l.list);
                      });
                    }}
                    className="flex size-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-emerald-700 ring-2 ring-emerald-500 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
                  >
                    ✓
                  </button>
                </>
              ) : (
                <span className="w-24 shrink-0 text-right text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  {c.expired ? "Code expired: coach taps Check in again" : "Ask for a new code"}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {done.length > 0 && (
        <details className="group rounded-xl bg-zinc-50 ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10">
          <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <span className="text-emerald-700 dark:text-emerald-400">✓ Checked in ({done.length})</span>
            <span className="text-xs text-zinc-500 transition group-open:rotate-180">▾</span>
          </summary>
          <ul className="divide-y divide-zinc-100 px-3 pb-2 dark:divide-white/5">
            {done.map((c) => (
              <li key={c.coachId} className="py-1.5 text-sm">
                <span className="font-semibold">{c.name}</span>
                {c.games.map((g) => (
                  <span key={`${g.matchupId}-${g.teamId}`} className="block truncate text-xs text-zinc-500">
                    {g.division} {g.level} · {g.team} · {ROLE[g.role]} · {clock(g.starts)}
                  </span>
                ))}
                <span className="block text-[11px] text-emerald-700 dark:text-emerald-400">
                  ✓ {at(c.checkedInAt!)}
                  {c.checkedInBy ? ` by ${c.checkedInBy}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
