"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { OfficialNote } from "@/lib/official-notes";
import { addGameOfficialNote, removeGameOfficialNote } from "./actions";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Officials' game notes (lib/official-notes.ts; Earl, Dec 6): each note with who wrote it and when. For the game's
// officials (`me`: their id), + Game note opens a box to write one (as many as needed); ✕ takes off their own.
// Seen by the League's and the hosting organization's staff (read only there: no `me`).
export default function OfficialNotes({ gameId, list, me, viewOnly = false }: { gameId: string; list: OfficialNote[]; me?: string; viewOnly?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const add = () =>
    start(async () => {
      setErr(null);
      const r = await addGameOfficialNote(gameId, text);
      if (!r.ok) return setErr(r.message);
      setText("");
      setOpen(false);
      router.refresh();
    });
  const remove = (id: string) =>
    start(async () => {
      setErr(null);
      const r = await removeGameOfficialNote(id);
      if (!r.ok) return setErr(r.message);
      router.refresh();
    });
  const canWrite = !!me && !viewOnly;
  if (!list.length && !canWrite) return null;
  return (
    <div className="space-y-1.5">
      {list.length > 0 && (
        <ul className="space-y-1">
          {list.map((x) => (
            <li key={x.id} className="flex items-start justify-between gap-2 rounded-md bg-sky-50 px-2 py-1 text-xs ring-1 ring-sky-600/20 dark:bg-sky-500/10">
              <span className="min-w-0">
                <span className="font-semibold text-sky-800 dark:text-sky-300">📝 Official&apos;s note</span>
                <span className="block whitespace-pre-line text-zinc-700 dark:text-zinc-200">{x.note}</span>
                <span className="block text-zinc-400">
                  {x.by} · {when(x.at)}
                </span>
              </span>
              {canWrite && x.byId === me && (
                <button type="button" disabled={busy} onClick={() => remove(x.id)} aria-label="Take it off" title="Take it off" className="shrink-0 px-1 text-zinc-400 hover:text-red-600 disabled:opacity-40">
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-xs font-medium text-thunder-blue dark:text-blue-400">
          {open ? "Close" : "+ Game note"}
        </button>
      )}
      {open && (
        <div className="space-y-2 rounded-lg bg-zinc-50 p-2.5 ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
          <textarea
            value={text}
            maxLength={500}
            rows={3}
            autoFocus
            onChange={(e) => setText(e.target.value)}
            placeholder="Anything the League or the host should know: a delay, the court, a bench, a crowd, equipment…"
            className="w-full rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-white/15 dark:bg-zinc-900"
          />
          <p className="text-xs text-zinc-500">Seen by the League and the hosting organization&apos;s staff.</p>
          <button type="button" disabled={busy || !text.trim()} onClick={add} className="rounded-full bg-thunder-blue px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
            {busy ? "Saving…" : "Save note"}
          </button>
        </div>
      )}
      {err && <p className="text-xs text-red-600 dark:text-red-400">{err}</p>}
    </div>
  );
}
