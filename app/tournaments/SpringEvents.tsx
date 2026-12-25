"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useState } from "react";
import type { EventOption, SelectedEvent, SpringEvents as Data } from "@/lib/team-events";
import { ordinal } from "@/lib/grades";
import { creditsLabel } from "@/lib/tournament-rules";
import { availabilityAction, registeredAction, removeEventAction, selectEventAction, teamCreditsAction } from "./actions";

// 🏆 Spring Events on a Spring team's page (CourtCredit step 2, Earl Dec 25): its selected events with each player's
// ✅ / ❌, and Select Events (expands in place) with the events this team can pick and its credits.
const LEVEL_TINT: Record<string, string> = {
  Local: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
  Regional: "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300",
  National: "bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-300",
};
const btn = "rounded-full bg-thunder-blue px-3 py-1 text-xs font-semibold text-white disabled:opacity-40";
const quiet = "px-1 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200";

const day = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
const dates = (e: { startsOn: string; endsOn: string }) =>
  e.startsOn === e.endsOn
    ? day(e.startsOn, { weekday: "short", month: "short", day: "numeric" })
    : `${day(e.startsOn, { weekday: "short", month: "short", day: "numeric" })}–${e.startsOn.slice(0, 7) === e.endsOn.slice(0, 7) ? day(e.endsOn, { day: "numeric" }) : day(e.endsOn, { month: "short", day: "numeric" })}`;
const cr = (n: number) => `${creditsLabel(n)} credit${n === 1 ? "" : "s"}`;

// The card's data, replaced by each step's answer (only the card redraws).
const Fresh = createContext<(d: Data) => void>(() => {});

function useAct() {
  const router = useRouter();
  const fresh = useContext(Fresh);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<{ ok: boolean; message?: string; data?: Data | null }>) => {
    setBusy(true);
    setError(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) setError(r.message ?? "Please try again.");
    else if (r.data) fresh(r.data);
    else router.refresh();
    return r.ok;
  };
  return { busy, error, act };
}

function EventLine({ e }: { e: { name: string; level: string; startsOn: string; endsOn: string; location: string; credits: number; link: string | null } }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <p className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold">{e.name}</span>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${LEVEL_TINT[e.level]}`}>{e.level}</span>
        {e.link && (
          <a href={e.link} target="_blank" rel="noreferrer" className="text-xs font-medium text-thunder-blue dark:text-blue-400">
            Website ↗
          </a>
        )}
      </p>
      <p className="text-xs text-zinc-600 dark:text-zinc-300">
        {dates(e)} · 📍 {e.location} · <span className="font-semibold">{cr(e.credits)}</span>
      </p>
    </div>
  );
}

export default function SpringEvents({ data: first, viewOnly }: { data: Data; viewOnly: boolean }) {
  const [data, setData] = useState(first);
  return (
    <Fresh.Provider value={setData}>
      <Card data={data} viewOnly={viewOnly} />
    </Fresh.Provider>
  );
}

function Card({ data, viewOnly }: { data: Data; viewOnly: boolean }) {
  const left = data.allowed === null ? null : Math.round((data.allowed - data.used) * 100) / 100;
  const can = !viewOnly && (data.may === "director" || data.may === "head");
  return (
    <div className="space-y-3 px-4 pb-4 text-sm">
      <p className={`rounded-lg px-3 py-2 font-semibold ${left !== null && left < 0 ? "bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300" : "bg-zinc-50 dark:bg-white/5"}`}>
        {data.allowed === null
          ? `No credits set for ${data.level ?? "this team"} yet${data.may === "director" ? " (set them on the Season's levels, or below)" : ""}.`
          : `Credits: ${creditsLabel(data.used)} used · ${creditsLabel(left!)} left of ${creditsLabel(data.allowed)}`}
        {data.basis && <span className="block text-xs font-normal text-zinc-500">{data.basis}</span>}
      </p>
      {!viewOnly && data.may === "director" && <TeamCredits teamId={data.teamId} own={data.ownCredits ? data.allowed : null} />}

      {data.selected.length === 0 ? (
        <p className="text-zinc-500">No events selected yet.{can ? " Open Select Events below." : ""}</p>
      ) : (
        <div className="divide-y divide-zinc-100 rounded-lg ring-1 ring-zinc-950/10 dark:divide-white/5 dark:ring-white/10">
          {data.selected.map((e) => (
            <Selected key={e.id} e={e} data={data} viewOnly={viewOnly} />
          ))}
        </div>
      )}

      <details className="group rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 font-semibold [&::-webkit-details-marker]:hidden">
          <span>Select Events</span>
          <span className="text-xs font-normal text-zinc-500">
            {data.options.filter((o) => o.ok).length} open to {data.team}
            {left !== null ? ` · ${creditsLabel(left)} credits left` : ""}
          </span>
        </summary>
        <div className="space-y-2 border-t border-zinc-950/5 px-3 py-2 dark:border-white/10">
          <p className="text-xs text-zinc-500">
            {data.level ?? "Its level"} {data.gender} {data.grade ? `${ordinal(data.grade)} grade` : ""}: events at this level or below with its grade. One event a day.
            {data.may === "head" ? " Only the Head Coach selects." : ""}
          </p>
          {data.options.length === 0 && data.selected.length === 0 ? (
            <p className="text-zinc-500">No events this team can select right now.</p>
          ) : (
            byWeekend(data).map(([sat, rows]) => (
              <div key={sat} className="overflow-hidden rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
                <div className="flex items-center justify-between bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white">
                  <span>Weekend of {day(sat, { weekday: "short", month: "short", day: "numeric" })}</span>
                  <span className="text-white/70">
                    {rows.some((r) => r.picked) ? `✓ ${rows.filter((r) => r.picked).length} selected · ` : ""}
                    {rows.length} event{rows.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="divide-y divide-zinc-100 dark:divide-white/5">
                  {rows.map((r) =>
                    r.picked ? (
                      <PickedRow key={r.e.id} e={r.e as SelectedEvent} data={data} viewOnly={viewOnly} />
                    ) : (
                      <OptionRow key={r.e.id} o={r.e as EventOption} data={data} can={can} />
                    ),
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </details>
    </div>
  );
}

function Selected({ e, data, viewOnly }: { e: SelectedEvent; data: Data; viewOnly: boolean }) {
  const { busy, error, act } = useAct();
  const director = !viewOnly && data.may === "director";
  const canRemove = !viewOnly && (director || (data.may === "head" && !e.registered));
  const yes = e.players.filter((p) => p.canGo === true).length;
  const no = e.players.filter((p) => p.canGo === false).length;
  return (
    <div className="space-y-2 px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <EventLine e={e} />
        <div className="flex shrink-0 items-center gap-1">
          {e.registered ? (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">✓ Registered</span>
          ) : null}
          {director && (
            <button type="button" disabled={busy} className={quiet} onClick={() => act(() => registeredAction(data.teamId, e.id, !e.registered))}>
              {e.registered ? "Not registered" : "Mark registered"}
            </button>
          )}
          {canRemove && (
            <button
              type="button"
              disabled={busy}
              className={quiet}
              aria-label={`Take ${e.name} off`}
              onClick={() => {
                if (confirm(`Take ${e.name} off ${data.team}'s events?`)) act(() => removeEventAction(data.teamId, e.id));
              }}
            >
              ✕
            </button>
          )}
        </div>
      </div>
      <p className="text-[11px] text-zinc-500">
        Selected by {e.selectedBy}
        {e.registered ? ` · registered by ${e.registered.by}` : ""} · {yes} ✅ {no} ❌ {e.players.length - yes - no} no answer
      </p>
      {e.players.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {e.players.map((p) => (
            <li key={p.id} className="flex items-center gap-1 rounded-full bg-zinc-50 py-0.5 pr-1 pl-2 text-xs ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10">
              <span className={p.canGo === null ? "text-zinc-500" : "font-medium"} title={p.by ? `Answered by ${p.by}` : "No answer yet"}>
                {p.name}
              </span>
              {viewOnly ? (
                <span aria-label={p.canGo === true ? "can go" : p.canGo === false ? "can't go" : "no answer"}>{p.canGo === true ? "✅" : p.canGo === false ? "❌" : "⚪"}</span>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={p.canGo === true}
                    aria-label={`${p.name} can go`}
                    className={`rounded-full px-1 ${p.canGo === true ? "bg-emerald-100 dark:bg-emerald-500/20" : "opacity-40 hover:opacity-100"}`}
                    onClick={() => act(() => availabilityAction(data.teamId, e.id, p.id, p.canGo === true ? null : true))}
                  >
                    ✅
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={p.canGo === false}
                    aria-label={`${p.name} can't go`}
                    className={`rounded-full px-1 ${p.canGo === false ? "bg-red-100 dark:bg-red-500/20" : "opacity-40 hover:opacity-100"}`}
                    onClick={() => act(() => availabilityAction(data.teamId, e.id, p.id, p.canGo === false ? null : false))}
                  >
                    ❌
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}

// The weekend an event belongs to: the Saturday nearest its start (as on the Tournaments card).
function weekendOf(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  const shift = [-1, -2, -3, 3, 2, 1, 0][d.getUTCDay()];
  return new Date(d.getTime() + shift * 86_400_000).toISOString().slice(0, 10);
}
// Select Events: the events it can pick and the ones it picked, together by weekend and date.
function byWeekend(data: Data) {
  const all = [...data.selected.map((e) => ({ e, picked: true })), ...data.options.map((e) => ({ e, picked: false }))].sort(
    (a, b) => a.e.startsOn.localeCompare(b.e.startsOn) || a.e.endsOn.localeCompare(b.e.endsOn) || a.e.name.localeCompare(b.e.name),
  );
  const groups = new Map<string, typeof all>();
  for (const r of all) groups.set(weekendOf(r.e.startsOn), [...(groups.get(weekendOf(r.e.startsOn)) ?? []), r]);
  return [...groups];
}

// A selected event in Select Events: marked, with ✕ to take it off (same rules as above).
function PickedRow({ e, data, viewOnly }: { e: SelectedEvent; data: Data; viewOnly: boolean }) {
  const { busy, error, act } = useAct();
  const canRemove = !viewOnly && (data.may === "director" || (data.may === "head" && !e.registered));
  return (
    <div className="flex items-start justify-between gap-2 bg-emerald-50/60 px-2 py-1.5 dark:bg-emerald-500/10">
      <div className="min-w-0">
        <EventLine e={e} />
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white">✓ {e.registered ? "Registered" : "Selected"}</span>
        {canRemove && (
          <button
            type="button"
            disabled={busy}
            className={quiet}
            aria-label={`Take ${e.name} off`}
            onClick={() => {
              if (confirm(`Take ${e.name} off ${data.team}'s events?`)) act(() => removeEventAction(data.teamId, e.id));
            }}
          >
            ✕
          </button>
        )}
      </div>
    </div>
  );
}

// One event to pick: Select opens a confirm step in place (Earl, Dec 25: a tap shouldn't lock it in at once).
function OptionRow({ o, data, can }: { o: EventOption; data: Data; can: boolean }) {
  const { busy, error, act } = useAct();
  const [confirming, setConfirming] = useState(false);
  const after = data.allowed === null ? null : Math.round((data.allowed - data.used - o.credits) * 100) / 100;
  return (
    <div className={`px-2 py-1.5 ${o.ok ? "" : "opacity-60"} ${confirming ? "bg-indigo-50/70 dark:bg-indigo-500/10" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <EventLine e={o} />
          {o.why && <p className="text-xs font-medium text-amber-700 dark:text-amber-400">{o.why}</p>}
          {o.note && <p className="text-xs text-purple-700 dark:text-purple-300">{o.note}</p>}
        </div>
        {can && !confirming && (
          <button type="button" disabled={!o.ok} className={btn} onClick={() => setConfirming(true)}>
            Select
          </button>
        )}
      </div>
      {confirming && (
        <div className="mt-2 space-y-2 rounded-lg bg-white p-2.5 text-xs ring-1 ring-indigo-200 dark:bg-zinc-900 dark:ring-indigo-500/30">
          <p className="font-semibold">
            Add {o.name} to {data.team}&apos;s events?
          </p>
          <p className="text-zinc-600 dark:text-zinc-400">
            Uses {creditsLabel(o.credits)} credits
            {after !== null && `; ${creditsLabel(after)} left after`}. Its families get an email asking who can go.
          </p>
          <p className="text-zinc-600 dark:text-zinc-400">
            Other teams going: {o.others.length ? o.others.join(", ") : "none yet"}
          </p>
          {error && <p className="font-semibold text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} className={btn} onClick={() => act(() => selectEventAction(data.teamId, o.id))}>
              {busy ? "Adding…" : "Confirm"}
            </button>
            <button type="button" disabled={busy} className={quiet} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TeamCredits({ teamId, own }: { teamId: string; own: number | null }) {
  const { busy, error, act } = useAct();
  const [value, setValue] = useState(own === null ? "" : String(own));
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="font-semibold">This team&apos;s credits</span>
      <input
        inputMode="decimal"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Season level's"
        className="w-28 rounded border border-zinc-300 bg-white px-1.5 py-1 dark:border-white/15 dark:bg-zinc-900"
      />
      <button type="button" disabled={busy} className={btn} onClick={() => act(() => teamCreditsAction(teamId, value))}>
        Save
      </button>
      <span className="text-zinc-500">Blank = its Season level&apos;s number.</span>
      {error && <span className="font-semibold text-red-600">{error}</span>}
    </div>
  );
}
