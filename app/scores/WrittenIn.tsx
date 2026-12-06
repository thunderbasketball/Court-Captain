"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { WrittenIn as Report } from "@/lib/written-in";
import { addGameWrittenIn, removeGameWrittenIn } from "./actions";

const seg = (on: boolean) =>
  `rounded-full px-3 py-1 text-xs font-semibold ring-1 ${on ? "bg-thunder-blue text-white ring-thunder-blue" : "text-zinc-600 ring-zinc-300 dark:text-zinc-300 dark:ring-white/15"}`;

// Players written in (lib/written-in.ts; Earl, Dec 6): under a scored game, its Scorers tap ✍️ Players written in, pick
// the team and say who and why in the box (required). Each goes to the team's organization and the League as a To Do
// warning until they mark it fixed. ✕ takes one off (not yet fixed).
export default function WrittenIn({
  gameId,
  home,
  away,
  list,
  viewOnly,
}: {
  gameId: string;
  home: string;
  away: string;
  list: (Report & { fixedBy: string | null })[];
  viewOnly: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<"home" | "away" | "">("");
  const [details, setDetails] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = () =>
    start(async () => {
      setErr(null);
      const r = await addGameWrittenIn(gameId, { side, details });
      if (!r.ok) return setErr(r.message);
      setDetails("");
      setSide("");
      setOpen(false);
      router.refresh();
    });
  const remove = (id: string) =>
    start(async () => {
      setErr(null);
      const r = await removeGameWrittenIn(id);
      if (!r.ok) return setErr(r.message);
      router.refresh();
    });
  return (
    <div className="space-y-1.5">
      {list.length > 0 && (
        <ul className="space-y-1">
          {list.map((x) => (
            <li key={x.id} className="flex items-start justify-between gap-2 rounded-md bg-violet-50 px-2 py-1 text-xs ring-1 ring-violet-600/20 dark:bg-violet-500/10">
              <span className="min-w-0">
                <span className="font-semibold text-violet-800 dark:text-violet-300">✍️ Players written in</span> · {x.team}
                <span className="block whitespace-pre-line">{x.details}</span>
                <span className="block text-zinc-400">
                  Reported by {x.reportedBy}
                  {x.fixedBy ? ` · fixed by ${x.fixedBy} ✓` : " · sent to the team's organization and the League"}
                </span>
              </span>
              {!viewOnly && !x.fixedBy && (
                <button type="button" disabled={busy} onClick={() => remove(x.id)} aria-label="Take it off" title="Take it off" className="shrink-0 px-1 text-zinc-400 hover:text-red-600 disabled:opacity-40">
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!viewOnly && (
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-xs font-medium text-thunder-blue dark:text-blue-400">
          {open ? "Close" : "+ Players written in"}
        </button>
      )}
      {open && (
        <div className="space-y-2 rounded-lg bg-zinc-50 p-2.5 ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
          <p className="text-xs text-zinc-500">Which team wrote players in on the scoresheet?</p>
          <div className="flex flex-wrap gap-1.5">
            {(["away", "home"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={seg(side === s)}>
                {s === "away" ? away : home}
              </button>
            ))}
          </div>
          <textarea
            value={details}
            maxLength={500}
            rows={3}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Details: the players written in (name, number) and why, e.g. not on the roster, playing up"
            className="w-full rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-white/15 dark:bg-zinc-900"
          />
          <button type="button" disabled={busy || !side || !details.trim()} onClick={save} className="rounded-full bg-thunder-blue px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
            {busy ? "Saving…" : "Report"}
          </button>
        </div>
      )}
      {err && <p className="text-xs text-red-600 dark:text-red-400">{err}</p>}
    </div>
  );
}
