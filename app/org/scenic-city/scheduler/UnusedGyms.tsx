"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setGymUnusedAction } from "./actions";

export type UnusedGymRow = { key: string; name: string; host: string; by: string };

// A gym's "Unused" checkbox on the Grid: switches it off the Grid for this Game Day (only while it has no games placed).
export function UnusedCheckbox({ day, gymKey, name }: { day: string; gymKey: string; name: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end" onClick={(e) => e.stopPropagation()}>
      <label className="flex cursor-pointer items-center gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-300" title={`Hide ${name} from the Grid this day`}>
        <input
          type="checkbox"
          className="size-3.5"
          disabled={busy}
          checked={false}
          onChange={() =>
            start(async () => {
              setError(null);
              const r = await setGymUnusedAction(day, gymKey, true);
              if (!r.ok) return setError(r.message);
              router.refresh();
            })
          }
        />
        Unused
      </label>
      {error && <span className="text-[11px] text-red-600">{error}</span>}
    </span>
  );
}

// Unused gyms this Game Day: each checked; uncheck to show it on the Grid again.
export function UnusedGymsList({ day, gyms, readOnly }: { day: string; gyms: UnusedGymRow[]; readOnly: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!gyms.length) return <p className="text-xs text-zinc-500">None. Check Unused on a gym with no games to hide it from the Grid this day.</p>;
  return (
    <div className="space-y-1">
      <p className="text-xs text-zinc-500">Hidden from the Grid this day. Uncheck to show one again.</p>
      <ul className="space-y-1">
        {gyms.map((g) => (
          <li key={g.key}>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4"
                checked
                disabled={busy || readOnly}
                onChange={() =>
                  start(async () => {
                    setError(null);
                    const r = await setGymUnusedAction(day, g.key, false);
                    if (!r.ok) return setError(r.message);
                    router.refresh();
                  })
                }
              />
              <span className="min-w-0">
                <span className="font-medium">{g.name}</span>
                <span className="block text-xs text-zinc-500">
                  {g.host} · set unused by {g.by}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
