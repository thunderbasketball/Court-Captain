"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Todo } from "@/lib/platform-health";
import { addTodo, moveTodo, removeTodo, setTodoDone } from "./actions";
import { Alert } from "../client-ui";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

// CourtCaptain's To do list: open items in order (▲ ▼ to move), tick one when it's done (it moves to Done, with who and
// when), + adds one at the end, right here.
export default function TodoList({ items }: { items: Todo[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [showDone, setShowDone] = useState(false);
  const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError(r.message ?? "Something went wrong.");
      after?.();
      router.refresh();
    });
  const open = items.filter((t) => !t.doneAt);
  const done = items.filter((t) => t.doneAt);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-zinc-500">{open.length} open, most pressing first.</p>
        <button
          type="button"
          aria-label="Add an item"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
          className="grid size-8 place-items-center rounded-full bg-thunder-blue text-lg leading-none font-bold text-white"
        >
          +
        </button>
      </div>
      {adding && (
        <form
          className="space-y-2 rounded-xl bg-zinc-50 p-3 dark:bg-white/5"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => addTodo(text, note), () => (setText(""), setNote(""), setAdding(false)));
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="What needs doing" className="w-full rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10" />
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} placeholder="Details (optional)" className="w-full rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10" />
          <button type="submit" disabled={busy || !text.trim()} className="rounded-full bg-thunder-blue px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
            Add
          </button>
        </form>
      )}
      {error && <Alert tone="red">{error}</Alert>}
      <ol className="divide-y divide-zinc-100 dark:divide-white/5">
        {open.map((t, i) => (
          <li key={t.id} className="flex items-start gap-2 py-2">
            <input type="checkbox" aria-label={`Done: ${t.text}`} disabled={busy} onChange={() => run(() => setTodoDone(t.id, true))} className="mt-1 size-4 accent-thunder-blue" />
            <span className="min-w-0 flex-1 text-sm">
              <span className="font-medium">
                {i + 1}. {t.text}
              </span>
              {t.note && <span className="block text-xs text-zinc-500">{t.note}</span>}
              <span className="block text-[11px] text-zinc-400">
                Added {day(t.addedAt)} by {t.addedBy}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-0.5 text-zinc-400">
              <button type="button" aria-label="Move up" disabled={busy || i === 0} onClick={() => run(() => moveTodo(t.id, "up"))} className="rounded px-1.5 hover:text-zinc-800 disabled:opacity-30 dark:hover:text-white">
                ▲
              </button>
              <button type="button" aria-label="Move down" disabled={busy || i === open.length - 1} onClick={() => run(() => moveTodo(t.id, "down"))} className="rounded px-1.5 hover:text-zinc-800 disabled:opacity-30 dark:hover:text-white">
                ▼
              </button>
            </span>
          </li>
        ))}
      </ol>
      {done.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowDone(!showDone)} className="text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-white">
            {showDone ? "▾" : "▸"} Done ({done.length})
          </button>
          {showDone && (
            <ul className="mt-1 divide-y divide-zinc-100 dark:divide-white/5">
              {done.map((t) => (
                <li key={t.id} className="flex items-start gap-2 py-1.5 text-sm text-zinc-500">
                  <input type="checkbox" checked aria-label={`Not done: ${t.text}`} disabled={busy} onChange={() => run(() => setTodoDone(t.id, false))} className="mt-1 size-4 accent-thunder-blue" />
                  <span className="min-w-0 flex-1">
                    <span className="line-through">{t.text}</span>
                    <span className="block text-[11px]">
                      Done {day(t.doneAt!)} by {t.doneBy}
                    </span>
                  </span>
                  <button type="button" disabled={busy} onClick={() => run(() => removeTodo(t.id))} className="text-xs text-red-600 hover:underline">
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
