"use client";

import { useEffect, useState } from "react";
import type { AskedOff, RequestDay } from "@/lib/schedule-requests";
import ScheduleRequests from "../../../ScheduleRequests";
import { teamDayOff, teamDayRequests } from "../actions";

// 🕒 Requests on a Matchups team (Earl, Dec 13): opens in place under its game with the team's schedule requests and the
// League's blocks for that Game Day, to change there (the same card as on the team's page; every rule checked on the server).
export default function RequestPanel({
  teamId,
  name,
  day,
  onClose,
  onOff,
}: {
  teamId: string;
  name: string;
  day: string;
  onClose: () => void;
  onOff?: (teamId: string, off: AskedOff[]) => void; // its times off after a change: the board's purple line updates at once
}) {
  const [days, setDays] = useState<RequestDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    teamDayRequests(teamId, day)
      .then((r) => {
        if (gone) return;
        if (!r.ok) return setError(r.message);
        if (!r.days) return setError("Only the League's Schedulers and the team's coaches can change its requests.");
        setDays(r.days);
      })
      .catch(() => !gone && setError("Something went wrong. Please try again."));
    return () => {
      gone = true;
    };
  }, [teamId, day]);
  return (
    <div data-live-busy className="mt-2 rounded-lg bg-white p-2 text-sm ring-1 ring-violet-300 dark:bg-zinc-900 dark:ring-violet-500/40">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">🕒 Requests: {name}</p>
        <button type="button" onClick={onClose} className="shrink-0 text-xs text-zinc-500 underline">
          Close
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-red-700 dark:text-red-300">{error}</p>}
      {!days && !error && <p className="mt-1 text-xs text-zinc-500">Loading…</p>}
      {days && !days.length && <p className="mt-1 text-xs text-zinc-500">The team isn&apos;t entered for this Game Day.</p>}
      {days && days.length > 0 && <ScheduleRequests
          full
          key={day}
          teamId={teamId}
          days={days}
          open
          onSaved={() => void teamDayOff(teamId, day).then((r) => r.ok && onOff?.(teamId, r.off))}
        />}
    </div>
  );
}
