"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { dialogCls } from "./client-ui";
import { answerGameAction } from "./officiating/actions";

export type AssignmentItem = { id: string; kind: string; day: string; time: string; place: string; home: string; away: string; position: number; partner: string | null; group: string };

// Officials: games you were put on, to accept (Earl, Dec 6). Each: ✓ Accept, or ✗ Can't make it (the assigner sees it and
// finds someone else). Asked the next time they open the app, until each is answered (it can't be closed otherwise).
export default function AcceptAssignmentsPopup({ items }: { items: AssignmentItem[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [done, setDone] = useState<Record<string, "yes" | "no">>({});
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const key = items.map((x) => x.id).join(",");
  useEffect(() => {
    if (key && !dialog.current?.open) dialog.current?.showModal();
  }, [key]);
  const answer = (id: string, a: "yes" | "no") =>
    start(async () => {
      setError(null);
      const r = await answerGameAction(id, a);
      if (!r.ok) return setError(r.message);
      setDone((d) => ({ ...d, [id]: a }));
    });
  const left = items.filter((x) => !done[x.id]).length;
  // ✓ Accept all (Earl, Dec 6): every game not answered yet, one after another; stops at the first the server refuses.
  const acceptAll = () =>
    start(async () => {
      setError(null);
      for (const x of items.filter((y) => !done[y.id])) {
        const r = await answerGameAction(x.id, "yes");
        if (!r.ok) return setError(r.message);
        setDone((d) => ({ ...d, [x.id]: "yes" }));
      }
    });
  const finish = () => {
    dialog.current?.close();
    router.refresh();
  };
  return (
    <dialog ref={dialog} className={dialogCls} onCancel={(e) => e.preventDefault()} aria-labelledby="accept-assignments-title">
      <div className="flex max-h-[85vh] flex-col p-5">
        <h2 id="accept-assignments-title" className="text-lg font-semibold">
          🦓 Your new games to officiate
        </h2>
        <p className="mt-1 text-sm text-zinc-500">You were put on these games. Accept each one, or tell your assigner you can&apos;t make it.</p>
        {left > 1 && (
          <button
            type="button"
            disabled={busy}
            onClick={acceptAll}
            className="mt-3 w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm disabled:opacity-60"
          >
            ✓ Accept all {left}
          </button>
        )}
        <ul className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
          {items.map((g) => (
            <li key={g.id} className="rounded-xl bg-zinc-50 p-3 text-sm ring-1 ring-zinc-950/5 dark:bg-zinc-800 dark:ring-white/10">
              <p className="font-semibold">
                {g.day} · {g.time}
              </p>
              <p>
                {g.kind !== "League" && <span className="mr-1 rounded bg-orange-100 px-1 text-[10px] font-bold text-orange-800 uppercase">{g.kind}</span>}
                {g.away ? `${g.home} vs ${g.away}` : g.home}
              </p>
              <p className="text-xs text-zinc-500">{g.place}</p>
              <p className="text-xs text-zinc-500">
                Referee {g.position} · {g.partner ? `with ${g.partner}` : "partner not set yet"} · {g.group}
              </p>
              {done[g.id] ? (
                <p className={`mt-1.5 text-xs font-semibold ${done[g.id] === "yes" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-300"}`}>
                  {done[g.id] === "yes" ? "✓ Accepted" : "✗ Can't make it: your assigner will find someone"}
                </p>
              ) : (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" disabled={busy} onClick={() => answer(g.id, "yes")} className="rounded-full bg-emerald-600 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
                    ✓ Accept
                  </button>
                  <button type="button" disabled={busy} onClick={() => answer(g.id, "no")} className="rounded-full py-1.5 text-sm font-semibold text-red-700 ring-1 ring-red-600/40 disabled:opacity-40 dark:text-red-300">
                    ✗ Can&apos;t make it
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <button type="button" disabled={left > 0} onClick={finish} className="mt-3 w-full rounded-full bg-thunder-blue px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
          {left > 0 ? `Answer ${left === 1 ? "it" : `all ${left}`} to close` : "Done"}
        </button>
      </div>
    </dialog>
  );
}
