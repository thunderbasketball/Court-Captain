"use client";

import type { ReactNode } from "react";
import { JerseyNumber } from "../ui";
import type { LeagueRoster, SnapshotPlayer } from "@/lib/roster-snapshot";

const day = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// A team page's League rosters (inside its card): locked at the team's 1st game, read only (Earl, Dec 21). A change goes
// through the team's own Roster; the League approves it (Roster differences, app/RosterDiffs.tsx). Earlier League fixes
// (added / taken off) still show, who did it to Owners and Admins (`who`).
export default function LeagueRosterCards({ rosters, who, marks }: { rosters: LeagueRoster[]; who: boolean; marks?: Record<string, ReactNode> }) {
  return (
    <div className="space-y-4 px-4 pb-4">
      {rosters.map((r) => (
        <section key={r.programId}>
          <p className="text-sm">
            <span className="font-semibold">{r.program}</span>
            <span className="text-zinc-500"> · locked {day(r.firstGame)} (1st game)</span>
          </p>
          <ul className="mt-1 divide-y divide-zinc-100 dark:divide-white/5">
            {r.players.map((p) => (
              <Player key={p.id} p={p} who={who} mark={marks?.[p.id]} />
            ))}
          </ul>
          {!r.players.length && <p className="text-sm text-red-600 dark:text-red-400">No players were on the roster at its 1st game.</p>}
          <p className="mt-2 text-xs text-zinc-500">Locked. To change it, change the team&apos;s Roster; the League approves the change.</p>
        </section>
      ))}
    </div>
  );
}

function Player({ p, who, mark }: { p: SnapshotPlayer; who: boolean; mark?: ReactNode }) {
  const off = p.removedBy !== null;
  const born = p.birthdate && `${Number(p.birthdate.slice(5, 7))}/${Number(p.birthdate.slice(8, 10))}/${p.birthdate.slice(0, 4)}`;
  return (
    <li className="py-1.5 text-sm">
      <span className={off ? "text-zinc-400 line-through" : ""}>
        <span className="inline-flex w-8 justify-center align-middle">
          <JerseyNumber n={p.jersey} />
        </span>
        <span className="font-medium">
          {p.first} {p.last}
        </span>
      </span>
      {!off && mark && <span className="ml-1.5">{mark}</span>}
      <span className="block pl-8 text-xs text-zinc-500">
        {born ? `Born ${born}` : <span className="font-medium text-red-600 dark:text-red-400">no birthdate</span>}
        {p.addedBy && (who ? ` · added by ${p.addedBy}` : " · added by the League")}
        {p.removedBy && (who ? ` · taken off by ${p.removedBy}` : " · taken off by the League")}
      </span>
    </li>
  );
}
