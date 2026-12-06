"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { GamePeople, Incident } from "@/lib/game-incidents";
import { addGameIncident, loadIncidentPeople, removeGameIncident } from "./actions";

const pick = "rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-white/15 dark:bg-zinc-900";
const seg = (on: boolean) =>
  `rounded-full px-3 py-1 text-xs font-semibold ring-1 ${on ? "bg-thunder-blue text-white ring-thunder-blue" : "text-zinc-600 ring-zinc-300 dark:text-zinc-300 dark:ring-white/15"}`;
const WHO = { player: "Player", coach: "Coach", bench: "Bench", fan: "Fan" } as const;

// A game's technicals and ejections (lib/game-incidents.ts): each noted one (an ejection with which of theirs it is in the
// League and the rule's penalty), and, for its Scorers, + Technical or ejection, opening in place: the team, Technical
// or Ejection, who it's on (required: a player or coach from the team's lists, or the name of the bench member or fan),
// a note. Optional, as many as needed (the form stays open after each Add); ✕ takes one off.
export function IncidentList({ list }: { list: Incident[] }) {
  if (!list.length) return null;
  return (
    <ul className="space-y-1">
      {list.map((x) => (
        <IncidentLine key={x.id} x={x} />
      ))}
    </ul>
  );
}

function IncidentLine({ x, onRemove, busy }: { x: Incident; onRemove?: () => void; busy?: boolean }) {
  const ej = x.kind === "ejection";
  return (
    <li className={`flex items-start justify-between gap-2 rounded-md px-2 py-1 text-xs ring-1 ${ej ? "bg-red-50 ring-red-600/20 dark:bg-red-500/10" : "bg-amber-50 ring-amber-600/20 dark:bg-amber-500/10"}`}>
      <span className="min-w-0">
        <span className={`font-semibold ${ej ? "text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-300"}`}>{ej ? "🟥 Ejection" : "🟨 Technical"}</span>
        {" · "}
        {x.team}: {x.name ?? WHO[x.who]}
        {x.name && x.who !== "player" && ` (${WHO[x.who]})`}
        {x.note && <span className="text-zinc-500"> · {x.note}</span>}
        {x.penalty && <span className="block font-medium text-red-700 dark:text-red-300">{x.penalty}</span>}
        <span className="block text-zinc-400">Noted by {x.notedBy}</span>
        {/* Where it stands with the other side (a Scorer's report: the officials confirm; an official's: the Scorer). */}
        <span className={`block ${x.disputed ? "font-medium text-red-700 dark:text-red-300" : x.waiting ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-400"}`}>
          {x.waiting ? "⏳ " : x.disputed ? "⚠ " : "✓ "}
          {x.status}
        </span>
      </span>
      {onRemove && (
        <button type="button" disabled={busy} onClick={onRemove} aria-label="Take it off" title="Take it off" className="shrink-0 px-1 text-zinc-400 hover:text-red-600 disabled:opacity-40">
          ✕
        </button>
      )}
    </li>
  );
}

export default function Incidents({
  gameId,
  home,
  away,
  list,
  viewOnly,
  as = "scorer",
}: {
  gameId: string;
  home: string;
  away: string;
  list: Incident[];
  viewOnly: boolean;
  as?: "scorer" | "official"; // noting as a Scorer (Scores) or one of the game's officials (their games)
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<GamePeople | null>(null);
  const [side, setSide] = useState<"home" | "away" | "">("");
  const [kind, setKind] = useState<"technical" | "ejection" | "">("");
  const [who, setWho] = useState<keyof typeof WHO | "">("");
  const [person, setPerson] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [added, setAdded] = useState(0); // added while open
  const [matched, setMatched] = useState(false); // the last one matched the other side's report: confirmed it
  const [busy, start] = useTransition();
  const toggle = () => {
    setOpen((o) => !o);
    if (!people)
      start(async () => {
        const r = await loadIncidentPeople(gameId, as);
        if (!r.ok) return setErr(r.message);
        setPeople(r.people);
      });
  };
  const team = people?.find((p) => p.side === side);
  const choices = who === "player" ? team?.players : who === "coach" ? team?.coaches : null;
  // Every one says who it's on: a player or coach from the list, or the name of the bench member or fan.
  const ready = !!side && !!kind && !!who && (choices ? !!person : !!name.trim());
  const add = () =>
    start(async () => {
      setErr(null);
      const r = await addGameIncident(gameId, { side, kind, who, person, name, note }, as);
      if (!r.ok) return setErr(r.message);
      setMatched(!!("matched" in r && r.matched));
      // Stays open for the next one (the team and kind kept); who and the note cleared.
      setPerson("");
      setName("");
      setNote("");
      setAdded((n) => n + 1);
      router.refresh();
    });
  const remove = (id: string) =>
    start(async () => {
      setErr(null);
      const r = await removeGameIncident(id);
      if (!r.ok) return setErr(r.message);
      router.refresh();
    });
  return (
    <div className="space-y-1.5">
      {list.length > 0 && (
        <ul className="space-y-1">
          {list.map((x) => (
            // ✕: the side that reported it, until the other side answers.
            <IncidentLine key={x.id} x={x} busy={busy} onRemove={viewOnly || x.source !== as || !x.waiting ? undefined : () => remove(x.id)} />
          ))}
        </ul>
      )}
      {!viewOnly && (
        <button type="button" onClick={toggle} aria-expanded={open} className="text-xs font-medium text-thunder-blue dark:text-blue-400">
          {open ? "Close" : "+ Technical or ejection"}
        </button>
      )}
      {open && (
        <div className="space-y-2 rounded-lg bg-zinc-50 p-2.5 ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
          {!people && !err && <p className="text-xs text-zinc-500">Loading the teams…</p>}
          {people && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {(["away", "home"] as const).map((s) => (
                  <button key={s} type="button" aria-pressed={side === s} onClick={() => (setSide(s), setPerson(""))} className={seg(side === s)}>
                    {s === "away" ? away : home}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" aria-pressed={kind === "technical"} onClick={() => setKind("technical")} className={seg(kind === "technical")}>
                  🟨 Technical
                </button>
                <button type="button" aria-pressed={kind === "ejection"} onClick={() => setKind("ejection")} className={seg(kind === "ejection")}>
                  🟥 Ejection
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(WHO) as (keyof typeof WHO)[]).map((w) => (
                  <button key={w} type="button" aria-pressed={who === w} onClick={() => (setWho(w), setPerson(""))} className={seg(who === w)}>
                    {WHO[w]}
                  </button>
                ))}
              </div>
              {choices && (
                <select value={person} onChange={(e) => setPerson(e.target.value)} aria-label={`Which ${who}`} className={`${pick} w-full`} disabled={!side}>
                  <option value="">{side ? `Pick the ${who}…` : "Pick the team first"}</option>
                  {choices.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
              {choices && side && !choices.length && <p className="text-xs text-zinc-500">No {who}s on this team&apos;s list.</p>}
              {(who === "bench" || who === "fan") && (
                <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={who === "bench" ? "Who on the bench (name)" : "The fan's name, or how to know them"} className={`${pick} w-full`} />
              )}
              <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="What happened (optional)" className={`${pick} w-full`} />
              <button
                type="button"
                disabled={busy || !ready}
                onClick={add}
                className="rounded-full bg-thunder-blue px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
              >
                {busy ? "Saving…" : "Add"}
              </button>
              {added > 0 && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  {matched ? `That matched ${as === "scorer" ? "the officials'" : "the Scorer's"} report: confirmed. ` : ""}Added {added}. Add another, or Close.
                </p>
              )}
            </>
          )}
          {err && <p className="text-xs text-red-600 dark:text-red-400">{err}</p>}
        </div>
      )}
    </div>
  );
}
