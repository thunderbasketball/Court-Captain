"use client";

import { useState, useTransition } from "react";
import type { LogEntry, SentTo, WeeklyEmail } from "@/lib/weekly-emails";
import {
  loadWeeklyEmailLog,
  loadWeeklyEmails,
  saveWeeklyEmailAction,
  sendWeeklyTestAction,
} from "../actions";
import { Alert } from "../../../client-ui";

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
]; // as lib/weekly-emails.ts
const TIMES = Array.from(
  { length: 96 },
  (_, i) =>
    `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`,
);
const timeLabel = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

// A League's gear → Weekly Emails Setup (lib/weekly-emails.ts; Directors of Events): each email that goes out on its own
// each week, a card that loads when opened: on or off and Send test to me, day and time (Eastern; saved as changed),
// who it goes to now, and the email itself (fixed text) folded away.
export default function WeeklyEmailsSetup({ id }: { id: string }) {
  const [list, setList] = useState<WeeklyEmail[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const load = () =>
    start(async () => {
      setError(null);
      const r = await loadWeeklyEmails(id);
      if (!r.ok) return setError(r.message);
      setList(r.emails);
    });
  return (
    <details
      className="group/w overflow-hidden rounded-xl bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10"
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open && !list) load();
      }}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 font-semibold select-none [&::-webkit-details-marker]:hidden">
        <span>
          📧 Weekly Emails Setup{" "}
          <span className="font-normal text-zinc-500">
            (
            {list
              ? `${list.filter((e) => e.enabled).length} of ${list.length} on`
              : "open to see"}
            )
          </span>
        </span>
      </summary>
      <div className="space-y-2 border-t border-zinc-100 p-3 dark:border-white/5">
        <p className="text-xs text-zinc-500">
          Emails that go out on their own each week (Eastern time), each to only
          the people it&apos;s for, in Bcc.
        </p>
        {busy && !list && <p className="text-sm text-zinc-500">Loading…</p>}
        {error && <Alert tone="red">{error}</Alert>}
        {list?.map((e) => (
          <EmailCard key={e.kind} id={id} e={e} onSaved={load} />
        ))}
      </div>
    </details>
  );
}

// One weekly email, compact: its title with On/Off and Send test; who it goes to; Every <day> at <time> on one line
// (each change saves at once); the message (fixed text) folded away until opened.
function EmailCard({
  id,
  e,
  onSaved,
}: {
  id: string;
  e: WeeklyEmail;
  onSaved: () => void;
}) {
  const [enabled, setEnabled] = useState(e.enabled);
  const [weekday, setWeekday] = useState(e.weekday);
  const [time, setTime] = useState(e.time);
  const [weekdays, setWeekdays] = useState(e.weekdays);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const save = (
    next: { enabled: boolean; weekday: number; time: string },
    days = weekdays,
  ) => {
    setEnabled(next.enabled);
    setWeekday(next.weekday);
    setTime(next.time);
    setWeekdays(days);
    start(async () => {
      setNote(null);
      const r = await saveWeeklyEmailAction(id, e.kind, {
        ...next,
        ...(e.pickDays ? { weekdays: days } : {}),
        message: "",
      });
      if (!r.ok) {
        setEnabled(e.enabled);
        setWeekday(e.weekday);
        setTime(e.time);
        setWeekdays(e.weekdays);
        return setNote({ ok: false, text: r.message });
      }
      onSaved();
    });
  };
  const test = () =>
    start(async () => {
      setNote(null);
      const r = await sendWeeklyTestAction(id, e.kind);
      if (r.ok) onSaved(); // the Sent log picks up the test
      setNote(
        r.ok
          ? {
              ok: true,
              text: `Test sent to you (it lists the ${r.would} it would go to right now).`,
            }
          : { ok: false, text: r.message },
      );
    });
  const pick =
    "rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-white/15 dark:bg-zinc-900";
  return (
    <div
      className={`space-y-1.5 rounded-lg p-3 ring-1 ${enabled ? "bg-blue-50/50 ring-thunder-blue/30 dark:bg-blue-500/5" : "bg-zinc-50 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10"}`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">{e.title}</p>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={test}
            className="rounded-full px-2.5 py-0.5 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 disabled:opacity-40 dark:text-blue-400"
          >
            Send test to me
          </button>
          <label className="flex items-center gap-1.5 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4"
              checked={enabled}
              disabled={busy}
              onChange={(x) =>
                save({ enabled: x.target.checked, weekday, time })
              }
            />
            {enabled ? "On" : "Off"}
          </label>
        </div>
      </div>
      {e.when ? (
        <p className="text-sm">
          Goes out {e.when.replace(/, ([^,]*)$/, " and $1")}{" "}
          <span className="text-xs text-zinc-500">Eastern</span>
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span>Every{e.daily && " day"}</span>
          {e.pickDays && (
            <span className="flex gap-1" role="group" aria-label="Days">
              {DAYS.map((d, i) => {
                const on = weekdays.includes(i);
                return (
                  <button
                    key={d}
                    type="button"
                    disabled={busy || (on && weekdays.length === 1)}
                    aria-pressed={on}
                    title={
                      on && weekdays.length === 1
                        ? "At least one day"
                        : `${on ? "Don't send" : "Send"} on ${d}`
                    }
                    onClick={() =>
                      save(
                        { enabled, weekday, time },
                        on
                          ? weekdays.filter((x) => x !== i)
                          : [...weekdays, i].sort(),
                      )
                    }
                    className={`rounded-md px-1.5 py-1 text-xs font-semibold ring-1 ${on ? "bg-thunder-blue text-white ring-thunder-blue" : "bg-white text-zinc-600 ring-zinc-300 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-white/15"}`}
                  >
                    {d.slice(0, 3)}
                  </button>
                );
              })}
            </span>
          )}
          {!e.daily && !e.pickDays && (
            <select
              value={weekday}
              disabled={busy}
              onChange={(x) =>
                save({ enabled, weekday: Number(x.target.value), time })
              }
              aria-label="Day"
              className={pick}
            >
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          )}
          <span>at</span>
          <select
            value={time}
            disabled={busy}
            onChange={(x) => save({ enabled, weekday, time: x.target.value })}
            aria-label="Time"
            className={pick}
          >
            {TIMES.map((t) => (
              <option key={t} value={t}>
                {timeLabel(t)}
              </option>
            ))}
          </select>
          <span className="text-xs text-zinc-500">
            Eastern
            {e.repeatHours &&
              `, then every ${e.repeatHours} hours until confirmed or the game starts`}
          </span>
        </div>
      )}
      <p className="text-xs text-zinc-500">
        To {e.audience}, in Bcc. Right now:{" "}
        <span className="font-semibold text-zinc-700 dark:text-zinc-200">
          {e.now.emails} coach{e.now.emails === 1 ? "" : "es"} ({e.now.teams}{" "}
          teams)
        </span>
        {e.now.noEmail > 0 && ` · ${e.now.noEmail} with no coach email`}.
      </p>
      <details className="group/m rounded-md bg-white ring-1 ring-zinc-950/5 dark:bg-zinc-900 dark:ring-white/10">
        <summary className="flex cursor-pointer list-none items-center justify-between px-2.5 py-1.5 text-xs font-medium select-none [&::-webkit-details-marker]:hidden">
          <span>
            ✉️ The email:{" "}
            <span className="font-normal text-zinc-500">{e.subject}</span>
          </span>
          <span
            aria-hidden
            className="text-zinc-400 transition group-open/m:rotate-90"
          >
            ▶
          </span>
        </summary>
        <div className="border-t border-zinc-100 px-2.5 py-2 text-xs whitespace-pre-line text-zinc-700 dark:border-white/5 dark:text-zinc-200">
          {e.example}
          <p className="mt-2">
            <span className="inline-block rounded-full bg-thunder-blue px-3 py-1 font-semibold text-white">
              {e.button}
            </span>{" "}
            <span className="text-zinc-500">
              (to the League&apos;s login page)
            </span>
          </p>
        </div>
      </details>
      <SentLog
        id={id}
        kind={e.kind}
        last={e.lastSent}
        key={e.last?.at ?? "none"}
      />
      <p className="text-xs text-zinc-500">
        {e.next ? `Next: ${when(e.next)}` : "Off: nothing goes out"}
        {busy && " · Saving…"}
      </p>
      {note && <Alert tone={note.ok ? "green" : "red"}>{note.text}</Alert>}
    </div>
  );
}

// What "took action" means for each email (lib/weekly-emails.ts actedSince).
const ACTION: Record<string, string> = {
  "confirm-schedule": "Confirmed their games",
  "schedule-change": "Confirmed the change",
  "roster-incomplete": "Roster complete",
  "get-registered": "Registered",
  "rate-officials": "Rated their games",
};

// Opened send (Earl, Dec 6): the teams it was about, each ✓ done since it went out or ⏳ not yet (not done first, by
// name), with who it went to for that team; then everyone it went to.
function TeamsActed({ sentTo, done }: { sentTo: SentTo[]; done: string[] }) {
  const people = new Map<string, string[]>();
  for (const p of sentTo) for (const t of p.teams) people.set(t, [...(people.get(t) ?? []), p.name || p.email]);
  const teams = [...people.keys()].sort((a, b) => Number(done.includes(a)) - Number(done.includes(b)) || a.localeCompare(b));
  return (
    <div className="mb-1">
      <p className="mb-1 font-semibold text-zinc-700 dark:text-zinc-200">
        Teams ({teams.length}): <span className="text-emerald-700 dark:text-emerald-400">✓ {done.length} done</span> ·{" "}
        <span className="text-amber-700 dark:text-amber-400">⏳ {teams.length - done.length} not yet</span>
      </p>
      <ul className="divide-y divide-zinc-100 dark:divide-white/5">
        {teams.map((t) => {
          const ok = done.includes(t);
          return (
            <li key={t} className="flex flex-wrap justify-between gap-x-2 py-0.5">
              <span className={ok ? "font-semibold text-emerald-700 dark:text-emerald-400" : "font-medium"}>
                {ok ? "✓" : "⏳"} {t}
              </span>
              <span className="text-zinc-500">{people.get(t)!.join(", ")}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// An email's 📜 Sent log, folded away and loaded when opened (lib/weekly-emails.ts weeklyEmailLog): each send, newest
// first: when, Scheduled or a test (by whom), how many; each opens in place to who it went to (name, teams, email). Its
// title shows the last time it really went out (not a test).
function SentLog({
  id,
  kind,
  last,
}: {
  id: string;
  kind: string;
  last: WeeklyEmail["lastSent"];
}) {
  const [log, setLog] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const load = () =>
    start(async () => {
      setError(null);
      const r = await loadWeeklyEmailLog(id, kind);
      if (!r.ok) return setError(r.message);
      setLog(r.log);
    });
  return (
    <details
      className="group/l rounded-md bg-white ring-1 ring-zinc-950/5 dark:bg-zinc-900 dark:ring-white/10"
      onToggle={(x) => {
        if ((x.currentTarget as HTMLDetailsElement).open && !log) load();
      }}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between px-2.5 py-1.5 text-xs font-medium select-none [&::-webkit-details-marker]:hidden">
        <span>
          📜 Sent log{" "}
          <span className="font-normal text-zinc-500">
            {last ? (
              <>
                Last went out{" "}
                <span className="font-semibold text-zinc-700 dark:text-zinc-200">
                  {when(last.at)}
                </span>
                , {last.recipients} coach{last.recipients === 1 ? "" : "es"}
                {last.error && (
                  <span className="font-semibold text-red-600">
                    {" "}
                    · Not sent
                  </span>
                )}
              </>
            ) : (
              "Not sent yet"
            )}
          </span>
        </span>
        <span
          aria-hidden
          className="text-zinc-400 transition group-open/l:rotate-90"
        >
          ▶
        </span>
      </summary>
      <div className="space-y-1 border-t border-zinc-100 px-2.5 py-2 text-xs dark:border-white/5">
        {busy && !log && <p className="text-zinc-500">Loading…</p>}
        {error && <Alert tone="red">{error}</Alert>}
        {log?.length === 0 && (
          <p className="text-zinc-500">
            Nothing has gone out yet. Each send shows here: when, and every
            coach it went to.
          </p>
        )}
        {log?.map((s, i) => (
          <details
            key={`${s.at}-${i}`}
            className="group/s rounded ring-1 ring-zinc-950/5 dark:ring-white/10"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-2 py-1 select-none [&::-webkit-details-marker]:hidden">
              <span>
                <span className="font-semibold">{when(s.at)}</span>
                {" · "}
                {s.scheduled
                  ? `${s.recipients} coach${s.recipients === 1 ? "" : "es"}`
                  : `Test to ${s.by.replace(/ \(test\)$/, "")}`}
                {/* Took action since (Earl, Dec 6): teams that did what it asked after it went out. */}
                {s.acted && s.acted.teams > 0 && (
                  <span
                    className={`ml-1.5 rounded-full px-1.5 py-0.5 font-semibold ${
                      s.acted.done.length === s.acted.teams
                        ? "bg-emerald-600 text-white"
                        : s.acted.done.length
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : "bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300"
                    }`}
                  >
                    ✓ {s.acted.done.length} of {s.acted.teams} teams took action
                  </span>
                )}
                {s.error && (
                  <span className="font-semibold text-red-600">
                    {" "}
                    · Not sent
                  </span>
                )}
              </span>
              <span
                aria-hidden
                className="text-zinc-400 transition group-open/s:rotate-90"
              >
                ▶
              </span>
            </summary>
            <div className="border-t border-zinc-100 px-2 py-1.5 dark:border-white/5">
              {s.error && <p className="mb-1 text-red-600">{s.error}</p>}
              {!s.scheduled && (
                <p className="mb-1 text-zinc-500">
                  A test, sent only to them (it would have gone to{" "}
                  {s.recipients}).
                </p>
              )}
              {s.acted && s.acted.teams > 0 && (
                <p className="mb-1 text-zinc-500">
                  {ACTION[kind] ?? "Took action"} since it went out: {s.acted.done.length} of {s.acted.teams} teams ({Math.round((100 * s.acted.done.length) / s.acted.teams)}%).
                </p>
              )}
              {s.acted && s.acted.teams > 0 && s.sentTo && <TeamsActed sentTo={s.sentTo} done={s.acted.done} />}
              {s.acted && s.acted.teams > 0 && (
                <p className="mt-2 mb-1 font-semibold text-zinc-700 dark:text-zinc-200">Sent to ({s.sentTo?.length ?? 0})</p>
              )}
              {s.sentTo ? (
                <ul className="divide-y divide-zinc-100 dark:divide-white/5">
                  {s.sentTo.map((p) => (
                    <li
                      key={p.email}
                      className="flex flex-wrap justify-between gap-x-2 py-0.5"
                    >
                      <span>
                        <span className="font-medium">{p.name || "—"}</span>
                        {p.teams.length > 0 && (
                          <span className="text-zinc-500">
                            {" "}
                            ·{" "}
                            {p.teams.map((t, j) => (
                              <span key={t}>
                                {j > 0 && ", "}
                                {s.acted ? (
                                  s.acted.done.includes(t) ? (
                                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">✓ {t}</span>
                                  ) : (
                                    <span>{t}</span>
                                  )
                                ) : (
                                  t
                                )}
                              </span>
                            ))}
                          </span>
                        )}
                      </span>
                      <span className="text-zinc-500">{p.email}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-zinc-500">
                  Who it went to wasn&apos;t recorded (sent before the Sent
                  log).
                </p>
              )}
            </div>
          </details>
        ))}
      </div>
    </details>
  );
}
