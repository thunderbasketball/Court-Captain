"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { GymNoteRow } from "@/lib/gym-notes";
import { saveGymNoteAction } from "./gym-notes-actions";

const NOTE_MAX = 100; // as lib/gym-notes.ts
const box =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base dark:border-white/15 dark:bg-zinc-900";
const ends = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Home's 📌 Gym notes (lib/gym-notes.ts), the top card for an organization's Facilities managers: each gym with its note
// (1 or 2 bullet points, shown on every game there until it ends) and Edit, opening in place: the two bullets, Ends Just
// today or a date and time, Save, and Remove note.
export default function GymNotesCard({ gyms, viewOnly = false }: { gyms: GymNoteRow[]; viewOnly?: boolean }) {
  if (!gyms.length) return <p className="text-sm text-zinc-500">Add your gyms (Facilities) to post notes on their games.</p>;
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">A note shows on every game at that gym (team cards, Game Days, Scores, the public schedule) until it ends. Who brings the basketballs is set on each gym in Facilities → Gyms.</p>
      <ul className="space-y-2">
        {gyms.map((g) => (
          <GymRow key={`${g.gymId}:${g.setAt ?? ""}`} g={g} viewOnly={viewOnly} />
        ))}
      </ul>
    </div>
  );
}

function GymRow({ g, viewOnly }: { g: GymNoteRow; viewOnly: boolean }) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [b1, setB1] = useState(g.bullets?.[0] ?? "");
  const [b2, setB2] = useState(g.bullets?.[1] ?? "");
  const [until, setUntil] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("21:00");
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = (remove = false) =>
    start(async () => {
      setErr(null);
      const r = await saveGymNoteAction(g.gymId, { bullets: remove ? [] : [b1, b2], ends: until ? "until" : "today", date, time });
      if (!r.ok) return setErr(r.message);
      setEdit(false);
      router.refresh();
    });
  const has = !!g.bullets?.length;
  return (
    <li className={`rounded-lg p-3 text-sm ring-1 ${has ? "bg-amber-50 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30" : "bg-zinc-50 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">{g.gym}</p>
          {has ? (
            <>
              {g.bullets!.map((b, i) => (
                <p key={i}>• {b}</p>
              ))}
              <p className="text-xs text-zinc-500">
                Until {ends(g.expiresAt!)} · posted by {g.setBy}
              </p>
            </>
          ) : (
            <p className="text-xs text-zinc-500">No note</p>
          )}
        </div>
        {!viewOnly && !edit && (
          <button type="button" onClick={() => setEdit(true)} className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400">
            {has ? "Edit" : "+ Note"}
          </button>
        )}
      </div>
      {!edit && err && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{err}</p>}
      {edit && (
        <div className="mt-2 space-y-2">
          {[
            [b1, setB1, "e.g. Park in the back lot; front doors locked"],
            [b2, setB2, "Second bullet point (optional)"],
          ].map(([v, set, ph], i) => (
            <label key={i} className="flex items-center gap-2">
              <span aria-hidden className="text-zinc-400">
                •
              </span>
              <input
                value={v as string}
                onChange={(e) => (set as (s: string) => void)(e.target.value.slice(0, NOTE_MAX))}
                placeholder={ph as string}
                maxLength={NOTE_MAX}
                aria-label={`Bullet point ${i + 1}`}
                className={box}
              />
            </label>
          ))}
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-medium text-zinc-600 dark:text-zinc-300">Ends</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name={`ends-${g.gymId}`} checked={!until} onChange={() => setUntil(false)} className="size-4" /> Just today
            </label>
            <label className="flex flex-wrap items-center gap-2">
              <input type="radio" name={`ends-${g.gymId}`} checked={until} onChange={() => setUntil(true)} className="size-4" /> Until
              <input type="date" value={date} onChange={(e) => (setDate(e.target.value), setUntil(true))} aria-label="Ends on" className="rounded-lg border border-zinc-300 bg-white px-2 py-1 dark:border-white/15 dark:bg-zinc-900" />
              <input type="time" value={time} onChange={(e) => (setTime(e.target.value), setUntil(true))} aria-label="Ends at" className="rounded-lg border border-zinc-300 bg-white px-2 py-1 dark:border-white/15 dark:bg-zinc-900" />
            </label>
          </fieldset>
          {err && <p className="text-xs text-red-600 dark:text-red-400">{err}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy || !(b1.trim() || b2.trim())}
              onClick={() => save()}
              className="rounded-full bg-thunder-blue px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy ? "Saving…" : "Save note"}
            </button>
            {has && (
              <button type="button" disabled={busy} onClick={() => save(true)} className="text-sm font-medium text-red-600 dark:text-red-400">
                Remove note
              </button>
            )}
            <button type="button" onClick={() => setEdit(false)} className="text-sm text-zinc-500">
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
