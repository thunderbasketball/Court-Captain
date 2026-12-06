"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setGymBallsAction } from "./gym-notes-actions";

// A gym's basketballs (lib/gym-notes.ts), above its Availability in Facilities → Gyms: ticked, the gym provides the game
// basketballs; unticked (or never set), each team's coaches bring their own. Saves at once; shown on every game there with the gym's note.
export default function GymBallsCheck({ gymId, balls, by, viewOnly = false }: { gymId: string; balls: "gym" | "coaches" | null; by: string | null; viewOnly?: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const toggle = (on: boolean) =>
    start(async () => {
      setErr(null);
      const r = await setGymBallsAction(gymId, on ? "gym" : "coaches");
      if (!r.ok) return setErr(r.message);
      router.refresh();
    });
  return (
    <div className="mb-3 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" className="size-4" checked={balls === "gym"} disabled={viewOnly || busy} onChange={(e) => toggle(e.target.checked)} />
        <span className="font-medium">🏀 We provide the game basketballs</span>
      </label>
      <p className="ml-6 text-xs text-zinc-500">
        {balls === "gym"
          ? `Games here say the gym provides the basketballs, NO outside balls allowed · set by ${by}`
          : `Games here say coaches bring their own basketballs${by ? ` · set by ${by}` : " (unticked)"}`}
      </p>
      {err && <p className="ml-6 text-xs text-red-600 dark:text-red-400">{err}</p>}
    </div>
  );
}
