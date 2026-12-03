"use client";

import { useRef, useState, useTransition } from "react";
import type { RefPlace, RefPreview } from "@/lib/reftown";
import { REFTOWN_HEADER } from "@/lib/reftown-header";
import { dialogCls } from "./client-ui";
import { previewReftown, saveReftownGyms } from "./reftown/actions";
import RefTownPlaces from "./RefTownPlaces";

// ⬇ RefTown on a Game Day (Home → Game Days, the League's own): first a preview of the file, row by row as RefTown gets
// it, with anything questionable flagged (amber rows and a list at the top); ✕ takes a row out of the file (↺ puts it
// back; the schedule isn't changed); Gyms: each court of the day In RefTown or left out (kept for every export) and its
// RefTown names; ⬇ Download from there.
export default function RefTownButton({ org, day, className }: { org: string; day: string; className: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, start] = useTransition();
  const [data, setData] = useState<(RefPreview & { places: RefPlace[] }) | null>(null);
  const [ver, setVer] = useState(0); // a new Gyms list after each load
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setRemoved((r) => {
      const n = new Set(r);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const load = async () => {
    const r = await previewReftown(org, day);
    if (!r.ok) {
      setError(r.message);
      setData(null);
    } else setData(r);
    setVer((v) => v + 1);
  };
  const open = () =>
    start(async () => {
      setError(null);
      setRemoved(new Set());
      await load();
      dialog.current?.showModal();
    });
  const flagged = data?.rows.filter((r) => r?.flags.length && !removed.has(r.id)).length ?? 0;
  const left = (data?.games ?? 0) - removed.size;
  return (
    <>
      <button type="button" disabled={busy} onClick={open} className={className} title="Preview, then download an Excel file of this Game Day's games for RefTown">
        {busy ? "…" : "⬇ RefTown"}
      </button>
      <dialog ref={dialog} className={dialogCls.replace("max-w-lg", "max-w-5xl")} aria-labelledby={`reftown-${day}`}>
        <div className="flex max-h-[85vh] flex-col p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={`reftown-${day}`} className="text-lg font-semibold">
                RefTown export preview
              </h2>
              <p className="text-sm text-zinc-500">
                {new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })}
                {data && ` · ${left} game${left === 1 ? "" : "s"} in the file${removed.size ? ` (${removed.size} taken out)` : ""}`}
              </p>
            </div>
            <button type="button" onClick={() => dialog.current?.close()} className="text-2xl leading-none text-zinc-400 hover:text-zinc-600" aria-label="Close">
              ×
            </button>
          </div>
          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
          {data && (
            <>
              {data.questions.length > 0 ? (
                <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm ring-1 ring-amber-300 dark:bg-amber-500/10 dark:ring-amber-500/40">
                  <p className="font-semibold text-amber-800 dark:text-amber-200">Check before sending{flagged ? ` (${flagged} row${flagged === 1 ? "" : "s"} marked below)` : ""}:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-amber-900 dark:text-amber-100">
                    {data.questions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="mt-3 rounded-lg bg-emerald-50 p-2 text-sm font-medium text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">✓ Nothing to check: ready for RefTown.</p>
              )}
              {/* Gyms: in RefTown or left out, and RefTown's names; saving reloads the preview. */}
              <details className="group mt-3 shrink-0 rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
                <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                  <span>
                    <span className="mr-1 inline-block text-zinc-400 transition group-open:rotate-90">›</span>
                    Gyms ({data.places.filter((p) => !p.excluded).length} of {data.places.length} in RefTown)
                  </span>
                  <span className="text-xs font-normal text-zinc-500">Leave a gym out · RefTown names</span>
                </summary>
                <div className="max-h-[40vh] overflow-y-auto border-t border-zinc-100 p-3 dark:border-white/5">
                  <RefTownPlaces
                    key={ver}
                    places={data.places}
                    showGames
                    onSave={async (list) => {
                      const r = await saveReftownGyms(org, day, list);
                      if (r.ok) await load();
                      return r;
                    }}
                  />
                </div>
              </details>
              <div className="mt-3 min-h-0 flex-1 overflow-auto rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-zinc-100 dark:bg-zinc-800">
                    <tr>
                      <th className="px-2 py-1.5" aria-label="Take out" />
                      {REFTOWN_HEADER.map((h) => (
                        <th key={h} className="px-2 py-1.5 text-left font-semibold whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                      <th className="px-2 py-1.5 text-left font-semibold whitespace-nowrap text-zinc-500">Game (not in file)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r, i) =>
                      r === null ? (
                        <tr key={i}>
                          <td colSpan={10} className="h-3 bg-zinc-50 dark:bg-zinc-900" />
                        </tr>
                      ) : (
                        <tr
                          key={i}
                          className={`border-t border-zinc-100 dark:border-white/5 ${removed.has(r.id) ? "text-zinc-400 line-through opacity-60" : r.flags.length ? "bg-amber-50 dark:bg-amber-500/10" : ""}`}
                        >
                          <td className="px-1 py-1 text-left no-underline">
                            <button
                              type="button"
                              onClick={() => toggle(r.id)}
                              className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${removed.has(r.id) ? "text-thunder-blue ring-thunder-blue/30" : "text-red-600 ring-red-300 hover:bg-red-50"}`}
                              aria-label={removed.has(r.id) ? `Put back ${r.teams}` : `Take out ${r.teams}`}
                              title={removed.has(r.id) ? "Put this row back" : "Take this row out of the file"}
                            >
                              {removed.has(r.id) ? "↺" : "✕"}
                            </button>
                          </td>
                          {r.cells.map((c, j) => (
                            <td key={j} className={`px-2 py-1 whitespace-nowrap ${j === 6 && !c ? "bg-amber-100 dark:bg-amber-500/20" : ""}`}>
                              {c}
                            </td>
                          ))}
                          <td className="px-2 py-1 whitespace-nowrap text-zinc-500">
                            {r.teams}
                            {r.flags.map((f) => (
                              <span key={f} className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                {f}
                              </span>
                            ))}
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex items-center justify-end gap-3">
                <button type="button" onClick={() => dialog.current?.close()} className="text-sm text-zinc-500">
                  Cancel
                </button>
                {left > 0 && (
                  <a
                    href={`/reftown?org=${encodeURIComponent(org)}&day=${day}${removed.size ? `&skip=${[...removed].join(",")}` : ""}`}
                    download
                    onClick={() => dialog.current?.close()}
                    className="rounded-full bg-scenic-navy px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-scenic-navy"
                  >
                    ⬇ Download for RefTown
                  </a>
                )}
              </div>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
