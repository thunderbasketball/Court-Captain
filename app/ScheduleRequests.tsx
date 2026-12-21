"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { RULES_NOTE, hourLabel } from "@/lib/schedule-request-blocks";
import type { RequestDay } from "@/lib/schedule-requests";
import { Toast, useConfirm } from "./client-ui";
import SubCard from "./SubCard";
import { saveLeagueHourBlock, saveScheduleRequest, setScheduleSitOut } from "./schedule-requests/actions";

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// Schedule (top of a team's Games card; its Head and Assistant Coaches and the Scheduler): every upcoming date the team
// plays in its League, then the Brackets. Each date has Sit out; Game Days that take requests also have the League's time
// blocks, up to its limit checked as times the team can't play. The Brackets take no time requests. Each tap saves at once; every
// rule is checked again on the server.
// `open`: starts opened (the Scheduler's 🕒 Requests on Matchups, Dec 13).
// `full`: League staff see every day's time requests even after they close to the team (🕒 on Matchups). Otherwise
// (the team page; Earl, Dec 13) a day whose requests closed to the team shows only Sit out, and with none open the card
// is still called "Schedule requests" (Earl, Dec 21; it was "Sit out"). The League's hour blocks only with `full` (Earl, Dec 13: set from the Scheduler, not the team page).
export default function ScheduleRequests({
  teamId,
  days: initial,
  open: startOpen = false,
  full = false,
  onSaved,
}: {
  teamId: string;
  days: RequestDay[];
  open?: boolean;
  full?: boolean;
  onSaved?: () => void; // after each change is saved (🕒 on Matchups updates the team's purple line)
}) {
  const router = useRouter();
  const [days, setDays] = useState(initial);
  const latest = useRef(initial); // the hours as last tapped, ahead of the screen
  useEffect(() => {
    latest.current = days;
  }, [days]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const asks = (d: RequestDay) => d.requests && (full || (d.open && !d.staffOnly)); // its time requests show
  const anyRequests = days.some(asks);
  const limit = days.find(asks)?.max ?? 2; // the League's limit (each row checks its own)
  const open = days.filter((d) => asks(d) && d.open && !d.off).length;
  const same = (d: RequestDay) => (x: RequestDay) => x.programId === d.programId && x.day === d.day;

  async function toggle(d: RequestDay, key: string) {
    const blocks = d.blocks.includes(key) ? d.blocks.filter((b) => b !== key) : [...d.blocks, key];
    if (blocks.length > d.max) return setError(`Check up to ${d.max} of the ${d.options.length} times; the team must be free for the others.`);
    setDays((list) => list.map((x) => (same(d)(x) ? { ...x, blocks } : x)));
    const r = await saveScheduleRequest(teamId, d.programId, d.day, blocks);
    if (!r.ok) {
      setDays((list) => list.map((x) => (same(d)(x) ? { ...x, blocks: d.blocks } : x)));
      return setError(r.message);
    }
    // Only who set it: a later tap's boxes (already shown) aren't undone by this one's answer.
    setDays((list) => list.map((x) => (same(d)(x) ? { ...x, setBy: x.blocks.length ? r.setBy : null } : x)));
    onSaved?.();
    router.refresh();
  }

  // The League's own blocks (its staff only): tap an hour to block or free it; saved at once.
  async function toggleHour(d: RequestDay, h: number) {
    const now = latest.current.find(same(d))?.league ?? d.league; // the hours as last tapped (taps can outrun a render)
    if (!now) return;
    const was = now;
    const hours = was.hours.includes(h) ? was.hours.filter((x) => x !== h) : [...was.hours, h].sort((a, b) => a - b);
    latest.current = latest.current.map((x) => (same(d)(x) ? { ...x, league: { ...was, hours } } : x));
    setDays((list) => list.map((x) => (same(d)(x) ? { ...x, league: { ...was, hours } } : x)));
    const r = await saveLeagueHourBlock(teamId, d.programId, d.day, hours);
    if (!r.ok) {
      setDays((list) => list.map((x) => (same(d)(x) ? { ...x, league: was } : x)));
      return setError(r.message);
    }
    // Only who set them: a later tap's hours (already shown) aren't undone by this one's answer (Earl, Dec 13: blocks not holding).
    setDays((list) => list.map((x) => (same(d)(x) && x.league ? { ...x, league: { ...x.league, setBy: x.league.hours.length ? r.setBy : null } } : x)));
    onSaved?.();
    router.refresh();
  }

  async function sitOut(d: RequestDay, out: boolean) {
    // Sitting out asks first (Earl, Dec 14); coming back in doesn't.
    if (
      out &&
      !(await confirm({
        title: d.day === "brackets" ? "Sit out the Brackets?" : `Sit out ${day(d.day)}?`,
        message: `Your team won't play ${d.day === "brackets" ? "in the Brackets" : `on ${day(d.day)}`}. The League is told right away and won't schedule you that day. You can uncheck it to come back in.`,
        confirmLabel: "Sit out",
        tone: "warning",
      }))
    )
      return;
    setBusy(true);
    const r = await setScheduleSitOut(teamId, d.programId, d.day, out);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setDays((list) => list.map((x) => (same(d)(x) ? { ...x, off: out ? "team" : null, offBy: null } : x)));
    onSaved?.();
    router.refresh();
  }

  return (
    <SubCard title="Schedule requests" open={startOpen} count={open ? `${open} open` : `${days.length} date${days.length === 1 ? "" : "s"}`}>
      {error && <Toast key={error} message={error} />}
      {confirmDialog}
      <div className="space-y-3 px-4 py-3">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {anyRequests && (
            <>
              Check up to {limit} time{limit === 1 ? "" : "s"} the team <span className="font-semibold">can&apos;t</span> play; it must be available for the
              others.{" "}
            </>
          )}
          Check <span className="font-semibold">Sit out</span> if the team won&apos;t play that week.{anyRequests && " No time requests during the Brackets."}
        </p>
        {anyRequests && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 ring-1 ring-amber-600/20 ring-inset dark:bg-amber-500/10 dark:text-amber-300">
            {RULES_NOTE}
          </p>
        )}
        {/* Each date its own card (Earl, Dec 6): the date on a band at the top, its requests and League blocks inside. */}
        <ul className="space-y-3">
          {days.map((d) => {
            const bracket = d.day === "brackets";
            const out = !!d.off;
            const many = days.some((x) => x.programId !== d.programId);
            return (
              <li
                key={`${d.programId}-${d.day}`}
                className={`overflow-hidden rounded-xl ring-1 ${out ? "ring-red-300 dark:ring-red-500/40" : "ring-zinc-950/10 dark:ring-white/15"}`}
              >
                <div
                  className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 ${
                    out ? "bg-red-50 dark:bg-red-500/10" : "bg-zinc-100 dark:bg-white/10"
                  }`}
                >
                  <span className={`text-base font-bold ${out ? "text-zinc-400 line-through" : ""}`}>
                    <span aria-hidden className="mr-1">
                      📅
                    </span>
                    {bracket ? "Brackets" : day(d.day)}
                    <span className="ml-1 font-normal text-zinc-500">
                      {bracket
                        ? d.bracketDays.length
                          ? `· ${d.bracketDays.map(short).join(", ")}`
                          : "· dates TBD"
                        : d.games && `· ${d.games} game${d.games === 1 ? "" : "s"}`}
                      {many && ` · ${d.program}`}
                    </span>
                  </span>
                  <label
                    className={`flex items-center gap-1.5 text-sm ${out ? "font-medium text-red-700 dark:text-red-400" : ""} ${
                      d.off === "league" ? "opacity-60" : "cursor-pointer"
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-red-600"
                      checked={out}
                      disabled={busy || d.off === "league"}
                      onChange={() => sitOut(d, !out)}
                    />
                    {d.off === "league" ? "Taken out by the League" : "Sit out"}
                  </label>
                </div>
                <div className="space-y-1 px-3 py-2">
                  {asks(d) && !out && (
                    <>
                      {/* Easy to tell these are times the team CAN'T play (Earl, Dec 10). */}
                      <p className="text-sm font-semibold text-red-700 dark:text-red-400">
                        <span aria-hidden className="mr-1">
                          🚫
                        </span>
                        Check the times the team <span className="uppercase underline">can&apos;t</span> play
                      </p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        {d.options.map((b) => {
                          const off = d.blocks.includes(b.key);
                          return (
                            <label
                              key={b.key}
                              className={`flex items-center gap-1.5 py-0.5 text-sm ${off ? "font-medium text-red-700 dark:text-red-400" : ""} ${
                                d.open ? "cursor-pointer" : "opacity-60"
                              }`}
                            >
                              <input type="checkbox" className="size-4 accent-red-600" checked={off} disabled={!d.open} onChange={() => toggle(d, b.key)} />
                              {b.label}
                            </label>
                          );
                        })}
                      </div>
                      {/* What they've asked for, right under the boxes (Earl, Dec 10). */}
                      {d.blocks.length > 0 ? (
                        <p className="mt-1 rounded-lg bg-red-50 px-2.5 py-1.5 text-sm text-red-800 ring-1 ring-red-600/20 ring-inset dark:bg-red-500/10 dark:text-red-300">
                          <span className="font-semibold">Your request:</span> the team can&apos;t play{" "}
                          <span className="font-semibold">
                            {d.options
                              .filter((b) => d.blocks.includes(b.key))
                              .map((b) => b.label)
                              .join(", ")}
                          </span>
                          {d.setBy && <span className="text-red-700/80 dark:text-red-300/80"> · {d.setBy}</span>}
                        </p>
                      ) : (
                        <p className="mt-1 rounded-lg bg-zinc-50 px-2.5 py-1.5 text-sm text-zinc-600 ring-1 ring-zinc-950/10 ring-inset dark:bg-white/5 dark:text-zinc-300">
                          <span className="font-semibold">Your request:</span> none · the team can play any time
                        </p>
                      )}
                      <p className="text-xs text-zinc-400">
                        {d.staffOnly
                          ? `Closed to the team ${day(d.closes)} night · still open to you (League staff)`
                          : d.open
                            ? `Requests close ${day(d.closes)} night`
                            : "Requests closed"}
                      </p>
                    </>
                  )}
                  {!d.requests && !bracket && !out && anyRequests && <p className="text-xs text-zinc-400">No time requests this day</p>}
                  {full && d.league && !out && d.league.options.length > 0 && (
                    <div className="mt-2 rounded-lg bg-violet-50 px-2.5 py-2 ring-1 ring-violet-600/20 ring-inset dark:bg-violet-500/10">
                      <p className="text-xs font-semibold text-violet-800 dark:text-violet-300">
                        League blocks for {bracket ? "the Brackets" : day(d.day)}{" "}
                        <span className="font-normal">· only League staff see these · tap the hours the team can&apos;t play</span>
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {d.league.options.map((h) => {
                          const on = d.league!.hours.includes(h);
                          return (
                            <button
                              key={h}
                              type="button"
                              aria-pressed={on}
                              onClick={() => toggleHour(d, h)}
                              className={`rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ring-1 ${
                                on
                                  ? "bg-red-600 text-white ring-red-600"
                                  : "bg-white text-zinc-700 ring-zinc-300 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-white/20"
                              }`}
                            >
                              {hourLabel(h)}
                            </button>
                          );
                        })}
                      </div>
                      {d.league.hours.length > 0 && <p className="mt-1 text-xs text-zinc-500">Blocked by {d.league.setBy}</p>}
                    </div>
                  )}
                  {out && <p className="text-xs text-red-700 dark:text-red-400">The team isn&apos;t scheduled this week.</p>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </SubCard>
  );
}
