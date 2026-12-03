"use client";

import { useState, useTransition } from "react";
import type { RefPlace } from "@/lib/reftown";
import { Alert } from "./client-ui";
import { inputCls } from "./ui";

export type PlaceSave = { key: string; location: string; subLocation: string; excluded: boolean };
type Result = { ok: true; saved: number; excluded: number } | { ok: false; message: string };

// The courts in the RefTown export (its preview → Gyms; the League's gear → Officials → RefTown names): each court's
// In RefTown checkbox (unchecked: left out of every export until checked again) and what RefTown calls it (Location,
// SubLocation; both blank: the app's names). Saved on the server (lib/reftown writePlaces).
export default function RefTownPlaces({ places, onSave, showGames = false }: { places: RefPlace[]; onSave: (list: PlaceSave[]) => Promise<Result>; showGames?: boolean }) {
  const [list, setList] = useState<PlaceSave[]>(() =>
    places.map((p) => ({ key: p.key, location: p.location ?? "", subLocation: p.subLocation ?? "", excluded: p.excluded })),
  );
  const [busy, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (i: number, patch: Partial<PlaceSave>) => setList((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = () =>
    start(async () => {
      const r = await onSave(list);
      setNote(r.ok ? { ok: true, text: `Saved${r.excluded ? `: ${r.excluded} court${r.excluded === 1 ? "" : "s"} left out of RefTown` : ""}.` } : { ok: false, text: r.message });
    });
  if (!places.length) return <p className="text-sm text-zinc-500">No games on the Grid yet.</p>;
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">Uncheck a court to leave it out of RefTown. Type what RefTown calls it (Location, SubLocation), or leave both blank for the app&apos;s names.</p>
      {places.map((p, i) => {
        const x = list[i];
        return (
          <div key={p.key} className={`rounded-lg p-2 ring-1 ${x.excluded ? "bg-zinc-100 opacity-70 ring-zinc-200 dark:bg-white/5 dark:ring-white/10" : "bg-zinc-50 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10"}`}>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={!x.excluded} onChange={(e) => set(i, { excluded: !e.target.checked })} className="size-4 accent-emerald-600" />
              <span className={x.excluded ? "line-through" : ""}>
                {p.gym} · {p.court}
              </span>
              {showGames && <span className="text-xs font-normal text-zinc-500">({p.games} game{p.games === 1 ? "" : "s"})</span>}
              <span className={`ml-auto text-xs ${x.excluded ? "text-zinc-500" : "text-emerald-700 dark:text-emerald-300"}`}>{x.excluded ? "Left out" : "In RefTown"}</span>
            </label>
            <div className="mt-1.5 grid grid-cols-[2fr_1fr] gap-2">
              <input value={x.location} onChange={(e) => set(i, { location: e.target.value })} maxLength={80} placeholder={p.gym} aria-label={`RefTown Location for ${p.gym}, ${p.court}`} className={inputCls} />
              <input value={x.subLocation} onChange={(e) => set(i, { subLocation: e.target.value })} maxLength={80} placeholder={p.court} aria-label={`RefTown SubLocation for ${p.gym}, ${p.court}`} className={inputCls} />
            </div>
          </div>
        );
      })}
      <button type="button" disabled={busy} onClick={save} className="w-full rounded-full bg-scenic-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-scenic-navy">
        {busy ? "Saving…" : "Save gyms"}
      </button>
      {note && <Alert tone={note.ok ? "green" : "red"}>{note.text}</Alert>}
    </div>
  );
}
