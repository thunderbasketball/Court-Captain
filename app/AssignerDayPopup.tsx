"use client";

import { useEffect, useRef } from "react";
import { dialogCls } from "./client-ui";
import type { AssignerDay } from "@/lib/assigner-day";

const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" });

// 🦓 The Assigner's next Game Day (Earl, Dec 31): at each login, and again 3 hours after it was last seen (1 hour while
// something needs fixing), each officials group they assign
// for: the day's games and referee spots (filled, open) and its officials (confirmed, said no, waiting), gym by gym.
export default function AssignerDayPopup({ days, preview = false }: { days: AssignerDay[]; preview?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const key = days.map((d) => `${d.org}-${d.date}`).join(",");
  // Something to fix (an open spot, an official who said no, or one asking to be replaced): back in an hour, else in 3
  // (Earl, Dec 31); a new login clears it.
  const fix = days.some((d) => d.open > 0 || d.no > 0 || d.replace.length > 0);
  useEffect(() => {
    // View as: shown every time, leaving the real Assigner's timing alone.
    if (!preview) document.cookie = `assigner_day_seen=1; path=/; max-age=${fix ? 3600 : 10800}; SameSite=Lax`;
    if (!dialog.current?.open) dialog.current?.showModal();
  }, [key, fix, preview]);
  return (
    <dialog ref={dialog} className={dialogCls} aria-labelledby="assigner-day-title">
      <div className="flex max-h-[85vh] flex-col p-5">
        <h2 id="assigner-day-title" className="text-lg font-semibold">
          🦓 Your next Game Day
        </h2>
        <div className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto">
          {days.map((d) => (
            <section key={d.org} className="space-y-2">
              <p className="text-sm text-zinc-500">
                {days.length > 1 ? `${d.orgName} · ` : ""}
                <span className="font-semibold text-zinc-900 dark:text-white">{dayLabel(d.date)}</span>
              </p>
              <div className="grid grid-cols-3 gap-2 text-center">
                <Stat n={d.games} label="games" />
                <Stat n={d.filled} of={d.spots} label="spots filled" />
                <Stat n={d.open} label="open spots" tone={d.open > 0 ? "red" : "green"} />
                <Stat n={d.scheduled} label="officials" />
                <Stat n={d.yes} of={d.scheduled} label="confirmed" tone={d.yes === d.scheduled && d.scheduled > 0 ? "green" : undefined} />
                <Stat n={d.waiting + d.no} label={d.no ? `waiting · ${d.no} said no` : "waiting"} tone={d.no > 0 ? "red" : undefined} />
              </div>
              {d.neverIn.length > 0 && (
                <div className="rounded-xl bg-sky-50 p-3 text-sm ring-1 ring-sky-300 dark:bg-sky-950/40 dark:ring-sky-500/40">
                  <p className="font-semibold text-sky-900 dark:text-sky-100">📱 Haven&apos;t logged in to the app yet ({d.neverIn.length})</p>
                  <p className="text-xs text-sky-800 dark:text-sky-200">They can&apos;t confirm their games until they do. Text them how:</p>
                  <ul className="mt-1 space-y-1">
                    {d.neverIn.map((p) => (
                      <li key={p.id} className="flex items-center gap-2">
                        <span className="min-w-0 truncate">{p.name}</span>
                        <a
                          href={loginText(p, d)}
                          className="ml-auto inline-flex min-h-9 shrink-0 items-center rounded-full bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                        >
                          💬 Text how to log in
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {d.replace.length > 0 && (
                <div className="rounded-xl bg-amber-50 p-3 text-sm ring-1 ring-amber-300 dark:bg-amber-950/40 dark:ring-amber-500/40">
                  <p className="font-semibold text-amber-900 dark:text-amber-100">🔁 Asked to be replaced ({d.replace.length})</p>
                  <ul className="mt-1 space-y-1">
                    {d.replace.map((r, i) => (
                      <li key={i}>
                        <span className="font-semibold">{r.official}</span>: {dayLabel(r.date)} {r.time} · {r.place} · {r.game}
                        {r.note && <span className="block text-xs text-zinc-600 dark:text-zinc-300">“{r.note}”</span>}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">Put someone else in their spot on Games to officiate.</p>
                </div>
              )}
              {d.gyms.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {d.gyms.map((g) => (
                    <li key={g.key} className="rounded-xl bg-zinc-50 px-3 py-2 ring-1 ring-zinc-950/5 dark:bg-zinc-800 dark:ring-white/10">
                      <p className="font-semibold">{g.place}</p>
                      <p className="text-xs text-zinc-600 dark:text-zinc-300">
                        {g.games} game{g.games === 1 ? "" : "s"} · {g.filled} of {g.spots} spots filled
                        {g.open > 0 && <span className="font-semibold text-red-600 dark:text-red-400"> · {g.open} open</span>}
                        {g.scheduled > 0 && (
                          <>
                            {" "}
                            · <span className="text-green-700 dark:text-green-400">{g.yes} ✓</span> of {g.scheduled} officials
                            {g.no > 0 && <span className="text-red-600 dark:text-red-400"> · {g.no} ✗</span>}
                          </>
                        )}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
        <p className="mt-3 text-xs text-zinc-500">Assign and see who&apos;s confirmed on Games to officiate.</p>
        <form method="dialog" className="mt-3 flex justify-end">
          <button className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-zinc-900">OK</button>
        </form>
      </div>
    </dialog>
  );
}

// A text to one official who hasn't logged in yet: their Game Day, the group's login link, and the steps.
function loginText(p: AssignerDay["neverIn"][number], d: AssignerDay) {
  const digits = p.cell.replace(/\D/g, "");
  const to = digits.length === 10 ? `+1${digits}` : `+${digits}`;
  const body =
    `Hi ${p.first}, you're scheduled to officiate ${dayLabel(d.date)} for ${d.orgName}. Please log in to the app to see and confirm your games: ${d.loginUrl}\n` +
    `1. Type your cell number. 2. The first time, follow the steps: we email you a code, then you pick a 4-digit PIN. 3. Tap ✓ on each of your games.`;
  return `sms:${to}${/iPhone|iPad|Macintosh/.test(typeof navigator === "undefined" ? "" : navigator.userAgent) ? "&" : "?"}body=${encodeURIComponent(body)}`;
}

function Stat({ n, of, label, tone }: { n: number; of?: number; label: string; tone?: "red" | "green" }) {
  const color = tone === "red" ? "text-red-600 dark:text-red-400" : tone === "green" ? "text-green-700 dark:text-green-400" : "";
  return (
    <div className="rounded-xl bg-zinc-50 px-2 py-2 ring-1 ring-zinc-950/5 dark:bg-zinc-800 dark:ring-white/10">
      <p className={`text-2xl font-bold tabular-nums ${color}`}>
        {n}
        {of != null && <span className="text-sm font-medium text-zinc-500">/{of}</span>}
      </p>
      <p className="text-[11px] text-zinc-500">{label}</p>
    </div>
  );
}
