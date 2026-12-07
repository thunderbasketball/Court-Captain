"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { COLOR_KEYS, LEAGUE_COLORS, type LeagueColor } from "@/lib/league-colors";
import { setLeagueColorAction } from "./actions";

// The officials group picks the slot color for a league's games on its Games to officiate board: saved on tap
// (shows at once; put back with the reason if refused). Tapping the picked one again goes back to Automatic.
export default function LeagueColorPicker({ officialsOrg, forOrg, color }: { officialsOrg: string; forOrg: string; color: LeagueColor | null }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [picked, setPicked] = useState(color);
  const [msg, setMsg] = useState<string | null>(null);
  const pick = (c: LeagueColor | null) => {
    const before = picked;
    setPicked(c);
    start(async () => {
      const r = await setLeagueColorAction(officialsOrg, forOrg, c);
      if (!r.ok) {
        setPicked(before);
        setMsg(r.message);
      } else {
        setMsg(null);
        router.refresh();
      }
    });
  };
  return (
    <div className="mt-2">
      <p className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
        <span>Board color:</span>
        {COLOR_KEYS.map((k) => (
          <button
            key={k}
            type="button"
            disabled={busy}
            aria-label={LEAGUE_COLORS[k].name}
            aria-pressed={picked === k}
            title={LEAGUE_COLORS[k].name}
            onClick={() => pick(picked === k ? null : k)}
            className={`size-6 rounded-full ${LEAGUE_COLORS[k].swatch} ${picked === k ? "ring-2 ring-zinc-900 ring-offset-2 dark:ring-white dark:ring-offset-zinc-900" : "opacity-70 hover:opacity-100"}`}
          />
        ))}
        <span className="ml-1">{picked ? LEAGUE_COLORS[picked].name : "Automatic"}</span>
      </p>
      {msg && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{msg}</p>}
    </div>
  );
}
