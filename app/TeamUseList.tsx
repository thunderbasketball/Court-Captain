"use client";

import { useState } from "react";
import Link from "next/link";
import { TZ } from "@/lib/time";
import type { TeamText } from "@/lib/team-use-text";

type TeamUse = { id: string; name: string; views: number; lastVisit: Date | string | null };

// To Do → Teams not using the app: every team with its staff's page views in the last 30 days and their last visit,
// least used first; ⇅ turns it around (most used first). 💬 Text (a team with staff cells) opens, right on its row, a ready
// text for its staff (the team, its League, its schedule live or coming, the login link) to change and send from the
// phone's Messages.
export default function TeamUseList({ teams, base, texts = {} }: { teams: TeamUse[]; base: string; texts?: Record<string, TeamText> }) {
  const [most, setMost] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const list = most ? [...teams].reverse() : teams;
  const last = (d: TeamUse["lastVisit"]) =>
    d ? new Date(d).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" }) : "Never";
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-xs text-zinc-500">
        <span>Page views by each team&apos;s staff, last 30 days · {most ? "most" : "least"} used first</span>
        <button
          type="button"
          onClick={() => setMost(!most)}
          aria-label={most ? "Show least used first" : "Show most used first"}
          title={most ? "Least used first" : "Most used first"}
          className="flex size-7 shrink-0 items-center justify-center rounded-full text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10"
        >
          ⇅
        </button>
      </div>
      <ul className="max-h-72 divide-y divide-zinc-100 overflow-y-auto pr-1 dark:divide-white/5">
        {list.map((t) => (
          <li key={t.id} className="py-1.5 text-sm">
            <div className="flex items-center justify-between gap-2">
              <Link href={`${base}/teams/${t.id}`} className="min-w-0 truncate text-thunder-blue hover:underline">
                {t.name}
              </Link>
              <span className="flex shrink-0 items-center gap-2 text-right text-xs tabular-nums">
                <span>
                  <span className={t.views ? "text-zinc-700 dark:text-zinc-200" : "font-semibold text-red-600 dark:text-red-400"}>
                    {t.views} view{t.views === 1 ? "" : "s"}
                  </span>
                  <span className="text-zinc-500"> · last {last(t.lastVisit)}</span>
                </span>
                {texts[t.id] && (
                  <button
                    type="button"
                    aria-expanded={open === t.id}
                    onClick={() => (open === t.id ? setOpen(null) : (setOpen(t.id), setDraft(texts[t.id].text)))}
                    className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${open === t.id ? "bg-thunder-blue text-white ring-thunder-blue" : "text-thunder-blue ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400"}`}
                  >
                    💬 Text
                  </button>
                )}
              </span>
            </div>
            {open === t.id && texts[t.id] && (
              <div className="mt-2 space-y-2 rounded-lg bg-zinc-50 p-2.5 dark:bg-white/5">
                <p className="text-xs text-zinc-500">
                  To {texts[t.id].cells.length} on its staff. Change it if you like, then Open Messages and tap Send there.
                </p>
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={5}
                  className="w-full rounded-lg bg-white px-2.5 py-2 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10"
                />
                <button
                  type="button"
                  onClick={() => openText(texts[t.id].cells, draft)}
                  className="rounded-full bg-thunder-blue px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Open Messages
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// The phone's Messages with these numbers and the words filled in (iPhones and Android phones take different links).
function openText(cells: string[], body: string) {
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  const b = encodeURIComponent(body);
  window.location.href = apple ? `sms://open?addresses=${cells.join(",")}&body=${b}` : `sms:${cells.join(",")}?body=${b}`;
}
