"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { RosterDiff, RosterLine, RosterRow } from "@/lib/roster-variance";
import { acceptLeagueRosterChanges } from "./league-roster/actions";
import { Toast, useConfirm } from "./client-ui";

// The differences between League rosters and current team rosters (Earl, Dec 10): each a card that opens to both
// rosters line for line, with Approve (one line, or all) for the League's staff (the League roster becomes the team's roster; checked on the server).

const born = (d: string | null) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}/${d.slice(0, 4)}` : "no birthdate");
const amber = "rounded bg-amber-200 px-0.5 font-semibold text-amber-900 dark:bg-amber-500/30 dark:text-amber-100";

// One player's number, name and birthdate. What the team changed stands out.
function Cell({ p, none, number = false, birthdate = false, name = false }: { p: RosterLine | null; none: string; number?: boolean; birthdate?: boolean; name?: boolean }) {
  if (!p) return <span className="min-w-0 text-zinc-400 italic">{none}</span>;
  return (
    <span className="grid min-w-0 grid-cols-[2rem_1fr] gap-x-1 text-zinc-800 sm:grid-cols-[2rem_1fr_auto] dark:text-zinc-200">
      <span className="tabular-nums text-zinc-500">{p.number ? <span className={number ? amber : ""}>#{p.number}</span> : "–"}</span>
      <span className={`min-w-0 break-words ${name ? "font-semibold" : ""}`}>
        {p.first} {p.last}
      </span>
      <span className={`col-start-2 tabular-nums sm:col-start-3 ${p.birthdate ? "text-zinc-500" : "text-red-600 dark:text-red-400"}`}>
        <span className={birthdate ? amber : ""}>{born(p.birthdate)}</span>
      </span>
    </span>
  );
}

const cols = "grid grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)] gap-x-1 sm:grid-cols-[minmax(0,1fr)_7rem_minmax(0,1fr)] sm:gap-x-2";
// A roster's line: its own box, joined to the lines above and below.
const panel = "min-w-0 border-x border-b border-zinc-300 px-2 py-1.5 dark:border-white/15";

// Both rosters, line for line: number, name and birthdate on the League's locked roster and on the team's now. Each line
// that changed has its own Approve; then Approve all.
function Compare({ d }: { d: RosterDiff }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, dialog] = useConfirm();
  const save = (only?: { first: string; last: string }[]) =>
    start(async () => {
      const r = await acceptLeagueRosterChanges(d.programId, d.teamId, only);
      if (!r.ok) return setMsg(r.message);
      setMsg(`Locked roster updated: ${[r.added && `${r.added} added`, r.removed && `${r.removed} taken off`, r.changed && `${r.changed} changed`].filter(Boolean).join(", ") || "nothing to change"}.`);
      router.refresh();
    });
  const all = async () => {
    const names = (change: (c: RosterRow) => boolean, side: "locked" | "team") =>
      d.rows
        .filter(change)
        .map((x) => x[side]!)
        .map((p) => `${p.first} ${p.last}${p.takenOff ? " (the League took this player off before)" : ""}`)
        .join(", ");
    const add = names((x) => x.change === "add" || x.change === "name", "team");
    const off = names((x) => x.change === "off" || x.change === "name", "locked");
    const fixed = names((x) => x.change === "details", "team");
    const ok = await confirm({
      title: "Approve every change?",
      message: (
        <>
          {d.team}&apos;s locked {d.program} roster will match its team roster now.
          {add && <span className="mt-2 block">Added, justification verified: {add}</span>}
          {off && <span className="mt-1 block">Taken off: {off}</span>}
          {fixed && <span className="mt-1 block">New number or birthdate: {fixed}</span>}
        </>
      ),
      confirmLabel: "Approve all",
      tone: "warning",
    });
    if (ok) save();
  };
  const why = (x: RosterRow) =>
    x.change === "add"
      ? `⚠ INELIGIBLE until the League verifies the roster justification${x.team?.takenOff ? " (the League took this player off)" : ""}`
      : x.change === "name"
        ? "⚠ INELIGIBLE: name changed, until the League verifies it"
        : x.change === "off"
          ? "No longer on the team roster"
          : x.change === "details"
            ? `New ${[x.number && "number", x.birthdate && "birthdate"].filter(Boolean).join(" and ")}`
            : null;
  return (
    <>
      {dialog}
      {msg && <Toast key={msg} message={msg} />}
      {/* Two separate rosters, side by side, their lines level; each changed line's Approve stands between them. */}
      <ul className="mt-1">
        <li className={`${cols} font-semibold text-zinc-900 dark:text-zinc-100`}>
          <span className={`${panel} rounded-t-lg border-t bg-white dark:bg-zinc-900`}>
            🔒 Locked roster <span className="font-normal text-zinc-500">({d.locked.length})</span>
          </span>
          <span />
          <span className={`${panel} rounded-t-lg border-t bg-white dark:bg-zinc-900`}>
            Team roster <span className="font-normal text-zinc-500">({d.current.length})</span>
          </span>
        </li>
        {d.rows.map((x, i) => {
          const end = i === d.rows.length - 1 ? "rounded-b-lg" : "";
          const tone = x.change === "add" || x.change === "name" ? "bg-red-100 dark:bg-red-950" : x.change ? "bg-amber-50 dark:bg-amber-950" : "bg-white dark:bg-zinc-900";
          const note = x.change && <span className="mt-0.5 block font-semibold">{why(x)}</span>;
          return (
            <li key={i} className={cols}>
              <div className={`${panel} ${tone} ${end}`}>
                <Cell p={x.locked} none="Not on the locked roster" name={x.change === "off" || x.change === "name"} />
                {x.change === "off" && note}
              </div>
              <div className="flex items-center justify-center py-1">
                {x.change && d.mayAccept && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => save([x.locked, x.team].flatMap((p) => (p ? [{ first: p.first, last: p.last }] : [])))}
                    className="rounded-full bg-white px-2 py-1 font-semibold whitespace-nowrap text-thunder-blue ring-1 ring-thunder-blue/40 disabled:opacity-50 dark:bg-zinc-900 dark:text-blue-400"
                  >
                    {x.change === "off" ? "✓ Take off" : "✓ Approve"}
                  </button>
                )}
              </div>
              <div className={`${panel} ${tone} ${end}`}>
                <Cell p={x.team} none="Not on the team" number={x.number} birthdate={x.birthdate} name={x.change === "add" || x.change === "name"} />
                {x.change !== "off" && note}
              </div>
            </li>
          );
        })}
      </ul>
      {d.mayAccept ? (
        <button
          type="button"
          disabled={busy}
          onClick={all}
          className="mt-2 rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
        >
          {busy ? "Saving…" : "✓ Approve all changes"}
        </button>
      ) : (
        <p className="mt-2 text-xs text-red-700/80 dark:text-red-300/80">Only the League&apos;s staff can change the locked roster.</p>
      )}
    </>
  );
}

function DiffCard({ d, head }: { d: RosterDiff; head: React.ReactNode }) {
  const n = d.rows.filter((x) => x.change).length;
  return (
    <details className="group rounded-xl bg-red-50 text-sm text-red-800 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="mr-1 inline-block transition group-open:rotate-90">›</span>
          {head}
        </span>
        <span className="shrink-0 text-xs font-semibold">
          {n} change{n === 1 ? "" : "s"}
        </span>
      </summary>
      <div className="px-3 pb-3 text-xs">
        <Compare d={d} />
      </div>
    </details>
  );
}

// On a team's Roster card.
export function TeamRosterWarning({ diffs }: { diffs: RosterDiff[] }) {
  if (!diffs.length) return null;
  return (
    <div className="mx-4 mb-3 space-y-2">
      {diffs.map((d) => (
        <DiffCard
          key={d.programId}
          d={d}
          head={
            <span className="font-semibold">
              ⚠ Different from the League roster{diffs.length > 1 && <span className="font-normal"> · {d.program}</span>}
            </span>
          }
        />
      ))}
    </div>
  );
}

// At a Glance: each team, linked to its page.
export function RosterDiffList({ list }: { list: RosterDiff[] }) {
  return (
    <div className="space-y-2">
      {list.map((d) => (
        <DiffCard
          key={`${d.teamId}-${d.programId}`}
          d={d}
          head={
            <>
              <Link href={d.href} className="font-semibold text-thunder-blue hover:underline dark:text-blue-400">
                {d.team}
              </Link>
              <span className="ml-1 text-xs text-zinc-500">· {d.program}</span>
            </>
          }
        />
      ))}
    </div>
  );
}
