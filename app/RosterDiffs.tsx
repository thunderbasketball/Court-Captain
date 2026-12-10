"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { RosterDiff } from "@/lib/roster-variance";
import { acceptLeagueRosterChanges } from "./league-roster/actions";
import { Toast, useConfirm } from "./client-ui";

// The differences between League rosters and current team rosters (Earl, Dec 10): each an expandable card (tap to open),
// with Accept changes for the League's staff (the League roster becomes the team's roster; checked on the server).

function Lines({ d }: { d: RosterDiff }) {
  return (
    <>
      {d.notOnTeam.length > 0 && (
        <span className="mt-1 block">
          <span className="font-semibold">On the League roster, not on the team:</span> {d.notOnTeam.join(", ")}
        </span>
      )}
      {d.notOnLeague.length > 0 && (
        <span className="mt-1 block">
          <span className="font-semibold">On the team, not on the League roster:</span> {d.notOnLeague.join(", ")}
        </span>
      )}
    </>
  );
}

function Accept({ d }: { d: RosterDiff }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, dialog] = useConfirm();
  if (!d.mayAccept) return <p className="mt-2 text-xs text-red-700/80 dark:text-red-300/80">Only the League&apos;s staff can change the League roster.</p>;
  const go = async () => {
    const ok = await confirm({
      title: "Accept changes to the League roster?",
      message: (
        <>
          {d.team}&apos;s {d.program} League roster will match its team roster now.
          {d.notOnLeague.length > 0 && <span className="mt-2 block">Added: {d.notOnLeague.join(", ")}</span>}
          {d.notOnTeam.length > 0 && <span className="mt-1 block">Taken off: {d.notOnTeam.join(", ")}</span>}
        </>
      ),
      confirmLabel: "Accept changes",
      tone: "warning",
    });
    if (!ok) return;
    start(async () => {
      const r = await acceptLeagueRosterChanges(d.programId, d.teamId);
      if (!r.ok) return setMsg(r.message);
      setMsg(`League roster updated: ${r.added} added, ${r.removed} taken off.`);
      router.refresh();
    });
  };
  return (
    <>
      {dialog}
      {msg && <Toast key={msg} message={msg} />}
      <button
        type="button"
        disabled={busy}
        onClick={go}
        className="mt-2 rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
      >
        {busy ? "Saving…" : "✓ Accept changes to League roster"}
      </button>
    </>
  );
}

function DiffCard({ d, head }: { d: RosterDiff; head: React.ReactNode }) {
  const n = d.notOnTeam.length + d.notOnLeague.length;
  return (
    <details className="group rounded-xl bg-red-50 text-sm text-red-800 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="mr-1 inline-block transition group-open:rotate-90">›</span>
          {head}
        </span>
        <span className="shrink-0 text-xs font-semibold">
          {n} player{n === 1 ? "" : "s"}
        </span>
      </summary>
      <div className="px-3 pb-3 text-xs">
        <Lines d={d} />
        <Accept d={d} />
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
