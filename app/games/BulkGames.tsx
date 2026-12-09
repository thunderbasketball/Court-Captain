"use client";

import { useState, useTransition } from "react";
import { MAX_BULK } from "@/lib/outside-games";
import { addOutsideGamesAction } from "./actions";

const input = "w-full rounded-md bg-white px-2 py-1.5 text-sm ring-1 ring-zinc-950/15 dark:bg-zinc-900 dark:ring-white/15";
const label = "block text-xs font-medium text-zinc-600 dark:text-zinc-300";
const LENGTHS = [30, 40, 45, 50, 55, 60, 70, 75, 80, 90, 120];
// A line: games back to back from its start, each `minutes` long, `count` of them, each with `officials`.
type Line = { start: string; minutes: string; officials: string; count: string };
const FIRST: Line = { start: "09:00", minutes: "60", officials: "2", count: "1" };
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => (m >= 24 * 60 ? null : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}`;
};
const ampm = (t: string) => (Number(t.slice(0, 2)) < 12 ? "AM" : "PM");
// The line's games' start times (stops at midnight).
const starts = (l: Line) => {
  const out: string[] = [];
  if (!/^\d{2}:\d{2}$/.test(l.start)) return out;
  for (let i = 0, n = Math.min(MAX_BULK, Math.max(0, Math.floor(Number(l.count) || 0))); i < n; i++) {
    const t = toTime(toMin(l.start) + i * (Number(l.minutes) || 60));
    if (!t) break;
    out.push(t);
  }
  return out;
};

// Add games (Earl, Dec 6): the court and date, then lines of Start · Game length · Officials · How many games, back to
// back. + Add row copies the last line, starting at its next slot. Saved all at once (all or none, saying which game).
export default function BulkGames({
  org,
  courts,
  groups,
  onSaved,
  onClose,
}: {
  org: string;
  courts: { key: string; name: string }[];
  groups: { slug: string; name: string }[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ courtKey: courts[0]?.key ?? "", date: "", officialsOrg: groups[0]?.slug ?? "" });
  const [lines, setLines] = useState<Line[]>([FIRST]);
  const [done, setDone] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setLine = (i: number, k: keyof Line) => (e: { target: { value: string } }) => setLines((r) => r.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)));
  const games = lines.flatMap((l) => starts(l).map((time) => ({ time, minutes: l.minutes, officials: l.officials })));
  const addRow = () =>
    setLines((r) => {
      const last = r[r.length - 1];
      const s = starts(last);
      const next = s.length ? toTime(toMin(s[s.length - 1]) + (Number(last.minutes) || 60)) : last.start;
      return next ? [...r, { ...last, start: next }] : r;
    });
  const save = () =>
    start(async () => {
      setErr(null);
      setDone(null);
      const officialsOrg = groups.some((g) => g.slug === f.officialsOrg) ? f.officialsOrg : (groups[0]?.slug ?? "");
      const r = await addOutsideGamesAction(org, { officialsOrg, courtKey: f.courtKey, date: f.date, games });
      if (!r.ok) return setErr(r.message);
      // Saved: the form starts over (Earl, Dec 6), saying how many went in.
      setDone(`✓ ${games.length} game${games.length === 1 ? "" : "s"} added.`);
      setF((x) => ({ ...x, date: "" }));
      setLines([FIRST]);
      onSaved();
    });
  return (
    <div className="space-y-3 rounded-xl bg-zinc-50 p-3 ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 sm:col-span-1">
          <span className={label}>Court</span>
          <select value={f.courtKey} onChange={set("courtKey")} className={input}>
            {courts.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="col-span-2 sm:col-span-1">
          <span className={label}>Date</span>
          <input type="date" value={f.date} onChange={set("date")} className={input} />
        </label>
        {groups.length > 1 && (
          <label className="col-span-2">
            <span className={label}>Officials group</span>
            <select value={groups.some((g) => g.slug === f.officialsOrg) ? f.officialsOrg : groups[0].slug} onChange={set("officialsOrg")} className={input}>
              {groups.map((g) => (
                <option key={g.slug} value={g.slug}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="space-y-2">
        <div className="grid grid-cols-[1fr_1fr_1fr_4.5rem_1.25rem] gap-1.5">
          <span className={label}>Start (Eastern)</span>
          <span className={label}>Game length</span>
          <span className={label}>Officials</span>
          <span className={label}>Games</span>
          <span />
        </div>
        {lines.map((l, i) => {
          const s = starts(l);
          return (
            <div key={i}>
              <div className="grid grid-cols-[1fr_1fr_1fr_4.5rem_1.25rem] items-center gap-1.5">
                <input type="time" step={300} value={l.start} onChange={setLine(i, "start")} aria-label={`Row ${i + 1} start`} className={input} />
                <select value={l.minutes} onChange={setLine(i, "minutes")} aria-label={`Row ${i + 1} game length`} className={input}>
                  {LENGTHS.map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
                <select value={l.officials} onChange={setLine(i, "officials")} aria-label={`Row ${i + 1} officials`} className={input}>
                  <option value="1">1 official</option>
                  <option value="2">2 officials</option>
                  <option value="3">3 officials</option>
                </select>
                <input type="number" min={1} max={MAX_BULK} value={l.count} onChange={setLine(i, "count")} aria-label={`Row ${i + 1} number of games`} className={input} />
                {lines.length > 1 ? (
                  <button type="button" onClick={() => setLines((x) => x.filter((_, j) => j !== i))} aria-label={`Take off row ${i + 1}`} className="text-zinc-400 hover:text-red-600">
                    ✕
                  </button>
                ) : (
                  <span />
                )}
              </div>
              {s.length > 0 && (
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  {s.length} game{s.length === 1 ? "" : "s"}: {s.map((t, j) => `${clock(t)}${j === s.length - 1 || ampm(s[j + 1]) !== ampm(t) ? ` ${ampm(t)}` : ""}`).join(", ")}
                </p>
              )}
            </div>
          );
        })}
        <button type="button" onClick={addRow} className="text-sm font-semibold text-scenic-navy dark:text-white">
          + Add row
        </button>
      </div>
      {games.length > MAX_BULK && <p className="text-xs text-red-600 dark:text-red-400">Up to {MAX_BULK} games at a time.</p>}
      <p className="text-xs text-zinc-500">All are saved, or none if one can&apos;t go in (it says which).</p>
      {err && <p className="text-sm text-red-600 dark:text-red-400">{err}</p>}
      {done && !err && <p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{done}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || !games.length || games.length > MAX_BULK}
          onClick={save}
          className="rounded-full bg-scenic-navy px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? "Saving…" : `Add ${games.length} game${games.length === 1 ? "" : "s"}`}
        </button>
        <button type="button" onClick={onClose} className="rounded-full px-3.5 py-1.5 text-sm text-zinc-600 ring-1 ring-zinc-950/15 dark:text-zinc-300 dark:ring-white/20">
          Done
        </button>
      </div>
    </div>
  );
}
