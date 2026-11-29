"use client";

// A Game Day's published versions (lib/schedule-snapshots): one card each, newest first (REC or COMP, who published it,
// when, how many changes since). Loaded when the card is opened. Each version opens in place to what's different now
// (added, removed, changed: time, gym, court, teams, home and away), then the schedule as it was published. `stamp`: the
// Scheduler's fingerprint (lib/scheduler-stamp): when it changes (a publish here or anywhere), an opened card reloads.
import { useEffect, useRef, useState, useTransition } from "react";
import type { Snapshot } from "@/lib/schedule-snapshots";
import { LevelTag } from "../../../ui";
import { loadSnapshots } from "./actions";

const KIND = {
  added: ["New", "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"],
  removed: ["Removed", "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300"],
  changed: ["Changed", "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"],
} as const;
const at = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const timeText = (t: string | null) => {
  if (!t) return "TBA";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

export default function Snapshots({ programId, day, stamp }: { programId: string; day: string; stamp?: string | null }) {
  const [list, setList] = useState<Snapshot[] | null | undefined>(undefined);
  const [busy, start] = useTransition();
  const load = () => start(async () => setList(await loadSnapshots(programId, day)));
  const opened = useRef(false);
  const seen = useRef(stamp);
  useEffect(() => {
    if (seen.current === stamp) return;
    seen.current = stamp;
    if (opened.current) start(async () => setList(await loadSnapshots(programId, day)));
  }, [stamp, programId, day]);
  return (
    <details
      className="group/v overflow-hidden rounded-xl bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10"
      onToggle={(e) => {
        opened.current = (e.currentTarget as HTMLDetailsElement).open;
        if (opened.current) load();
      }}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="font-semibold">Published versions{list ? ` (${list.length})` : ""}</span>
        <span aria-hidden className="text-zinc-400 transition group-open/v:rotate-90">
          ›
        </span>
      </summary>
      <div className="space-y-2 border-t border-zinc-950/5 px-3 py-3 dark:border-white/5">
        {list === undefined || (busy && !list) ? (
          <p className="text-sm text-zinc-500">Loading…</p>
        ) : list === null ? (
          <p className="text-sm text-zinc-500">Only the League&apos;s schedulers see these.</p>
        ) : !list.length ? (
          <p className="text-sm text-zinc-500">None yet: a copy is kept each time REC or COMP is published for this Game Day.</p>
        ) : (
          list.map((s, i) => (
            <details key={s.id} name={`snap-${day}`} className="group/s rounded-lg bg-zinc-50 ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
              <summary className="flex cursor-pointer list-none items-start gap-2 px-2.5 py-2 text-sm [&::-webkit-details-marker]:hidden">
                <LevelTag level={s.level} className="mt-0.5" />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">
                    Published {at(s.at)} by {s.by}
                  </span>
                  {i === 0 && <span className="ml-1.5 text-xs text-zinc-500">(latest)</span>}
                  <span className={`block text-xs ${s.changes.length ? "font-semibold text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}`}>
                    {s.changes.length ? `${s.changes.length} change${s.changes.length === 1 ? "" : "s"} since` : "✓ No changes since"} · {s.games.length} games then
                  </span>
                </span>
                <span aria-hidden className="text-zinc-400 transition group-open/s:rotate-90">
                  ›
                </span>
              </summary>
              <div className="space-y-3 border-t border-zinc-950/5 px-2.5 py-2.5 dark:border-white/10">
                {s.changes.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">What&apos;s different now</p>
                    <ul className="space-y-1.5">
                      {s.changes.map((c, n) => (
                        <li key={n} className="text-sm">
                          <span className={`mr-1.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${KIND[c.kind][1]}`}>{KIND[c.kind][0]}</span>
                          <span className="font-medium">{c.game}</span>
                          <span className="block text-xs text-zinc-500">{c.when}</span>
                          {c.kind === "changed" && c.what.map((w) => <span key={w} className="block text-xs text-amber-800 dark:text-amber-300">{w}</span>)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div>
                  <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">As published</p>
                  <ul className="divide-y divide-zinc-100 text-sm dark:divide-white/5">
                    {s.games.map((g) => (
                      <li key={g.id} className="py-1">
                        <span className="font-medium">
                          {timeText(g.starts)} · {g.home} vs {g.away}
                        </span>
                        <span className="block text-xs text-zinc-500">
                          {g.group} · {g.gym ? `${g.gym}${g.court ? `, ${g.court}` : ""}` : "gym to be set"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </details>
          ))
        )}
      </div>
    </details>
  );
}
