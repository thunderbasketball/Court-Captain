"use client";

import { useEffect, useRef, useState } from "react";
import { dialogCls } from "./client-ui";
import type { EmailImpact } from "@/lib/weekly-emails";

// What each email asked teams to do (lib/weekly-emails.ts actedSince).
const DID: Record<string, string> = {
  "confirm-schedule": "confirmed their games",
  "schedule-change": "confirmed the change",
  "roster-incomplete": "finished their roster",
  "get-registered": "registered",
  "rate-officials": "rated their games",
};
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// 📈 Your emails' impact (Earl, Dec 6): for the League's Directors of Events, each weekly email's latest send (past 7
// days) that teams acted on since: ✓ n of m teams and which. Once per visit (at most every 6 hours, a cookie); the full lists
// stay on each email's 📜 Sent log.
export default function EmailImpactPopup({ items }: { items: EmailImpact[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<string | null>(null);
  const key = items.map((x) => `${x.id}-${x.done.length}`).join(",");
  useEffect(() => {
    // Once per visit: a 6-hour cookie tells the server not to look again until then (phones keep session cookies for days).
    document.cookie = "email_impact_seen=1; path=/; max-age=21600; SameSite=Lax"; // 6 hours
    if (!dialog.current?.open) dialog.current?.showModal();
  }, [key]);
  return (
    <dialog ref={dialog} className={dialogCls} aria-labelledby="email-impact-title">
      <div className="flex max-h-[85vh] flex-col p-5">
        <h2 id="email-impact-title" className="text-lg font-semibold">
          📈 Your emails are working
        </h2>
        <p className="mt-1 text-sm text-zinc-500">Teams that did what the email asked after it went out.</p>
        <ul className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
          {items.map((x) => {
            const pct = Math.round((100 * x.done.length) / x.teams);
            return (
              <li key={x.id} className="rounded-xl bg-zinc-50 p-3 text-sm ring-1 ring-zinc-950/5 dark:bg-zinc-800 dark:ring-white/10">
                <p className="font-semibold">{x.title}</p>
                <p className="text-xs text-zinc-500">
                  {x.program} · sent {when(x.at)} to {x.coaches} coach{x.coaches === 1 ? "" : "es"}
                </p>
                <p className="mt-1.5">
                  <span className="text-2xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">{x.done.length}</span>
                  <span className="text-zinc-500"> of {x.teams} teams </span>
                  {DID[x.kind]} <span className="text-zinc-500">({pct}%)</span>
                </p>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                  <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
                </div>
                <button type="button" onClick={() => setOpen(open === x.id ? null : x.id)} className="mt-1.5 text-xs font-medium text-scenic-navy underline dark:text-white">
                  {open === x.id ? "Hide teams" : "Which teams"}
                </button>
                {open === x.id && (
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {x.done.map((t) => (
                      <li key={t} className="font-semibold text-emerald-700 dark:text-emerald-400">
                        ✓ {t}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-zinc-500">Who hasn&apos;t yet: the League&apos;s gear → 📧 Weekly Emails Setup → 📜 Sent log.</p>
        <button type="button" onClick={() => dialog.current?.close()} className="mt-3 rounded-lg bg-scenic-navy px-4 py-2 text-sm font-semibold text-white">
          Close
        </button>
      </div>
    </dialog>
  );
}
