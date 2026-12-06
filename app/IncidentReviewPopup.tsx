"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { IncidentToAnswer } from "@/lib/game-incidents";
import { timeLabel } from "@/lib/time";
import { dialogCls } from "./client-ui";
import { reviewGameIncident } from "./scores/actions";

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const WHO = { player: "Player", coach: "Coach", bench: "Bench", fan: "Fan" } as const;

// Technicals and ejections to confirm (lib/game-incidents incidentsToAnswer; Earl, Dec 6): one side reported it (a Scorer,
// or one of the game's officials), the other side checks it for accuracy: ✓ Confirm (a note optional), or ✗ Reject with a reason (it then
// goes to the League and the officials' Schedulers to settle). Asked until each is answered.
export default function IncidentReviewPopup({ items }: { items: IncidentToAnswer[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [done, setDone] = useState<Record<string, "confirm" | "reject">>({});
  const [notes, setNotes] = useState<Record<string, string>>({}); // each one's note: optional to confirm, required to reject
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const key = items.map((x) => x.id).join(",");
  useEffect(() => {
    if (key && !dialog.current?.open) dialog.current?.showModal();
  }, [key]);
  const answer = (id: string, a: "confirm" | "reject") =>
    start(async () => {
      setError(null);
      const r = await reviewGameIncident(id, a, notes[id] ?? "");
      if (!r.ok) return setError(r.message);
      setDone((d) => ({ ...d, [id]: a }));
    });
  const left = items.filter((x) => !done[x.id]).length;
  const finish = () => {
    dialog.current?.close();
    router.refresh();
  };
  return (
    <dialog ref={dialog} className={dialogCls} onCancel={(e) => e.preventDefault()} aria-labelledby="incident-review-title">
      <div className="flex max-h-[85vh] flex-col p-5">
        <h2 id="incident-review-title" className="text-lg font-semibold">
          🟨🟥 Please check these for accuracy
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          Reported on a game you scored or officiated. Confirm each one (add a note if you like), or type what&apos;s wrong and reject it: the League and the officials&apos; Schedulers settle it.
        </p>
        <ul className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
          {items.map((x) => {
            const ej = x.kind === "ejection";
            return (
              <li key={x.id} className="rounded-xl bg-zinc-50 p-3 text-sm ring-1 ring-zinc-950/5 dark:bg-zinc-800 dark:ring-white/10">
                <p className="text-xs text-zinc-500">
                  {day(x.day)}
                  {x.starts && ` · ${timeLabel(x.starts)}`} · {x.away} at {x.home}
                </p>
                <p className="mt-0.5">
                  <span className={`font-semibold ${ej ? "text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-300"}`}>{ej ? "🟥 Ejection" : "🟨 Technical"}</span> · {x.team}:{" "}
                  <span className="font-medium">{x.name ?? WHO[x.who]}</span>
                  {x.name && x.who !== "player" && ` (${WHO[x.who]})`}
                </p>
                {x.note && <p className="text-xs text-zinc-600 dark:text-zinc-300">{x.note}</p>}
                <p className="text-xs text-zinc-400">Reported by {x.notedBy}</p>
                {done[x.id] ? (
                  <p className={`mt-1.5 text-xs font-semibold ${done[x.id] === "confirm" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-300"}`}>
                    {done[x.id] === "confirm" ? "✓ Confirmed" : "✗ Rejected: sent to the League to settle"}
                  </p>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    <input
                      value={notes[x.id] ?? ""}
                      maxLength={200}
                      onChange={(e) => setNotes({ ...notes, [x.id]: e.target.value })}
                      placeholder="Note (optional to confirm; to reject, say what's wrong)"
                      aria-label="Note"
                      className="w-full rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-white/15 dark:bg-zinc-900"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" disabled={busy} onClick={() => answer(x.id, "confirm")} className="rounded-full bg-emerald-600 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
                        ✓ Confirm
                      </button>
                      <button
                        type="button"
                        disabled={busy || !(notes[x.id] ?? "").trim()}
                        title={(notes[x.id] ?? "").trim() ? undefined : "Type what's wrong first"}
                        onClick={() => answer(x.id, "reject")}
                        className="rounded-full py-1.5 text-sm font-semibold text-red-700 ring-1 ring-red-600/40 disabled:opacity-40 dark:text-red-300"
                      >
                        ✗ Reject
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <button type="button" disabled={left > 0} onClick={finish} className="mt-3 w-full rounded-full bg-thunder-blue px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
          {left > 0 ? `Answer ${left === 1 ? "it" : `all ${left}`} to close` : "Done"}
        </button>
      </div>
    </dialog>
  );
}
