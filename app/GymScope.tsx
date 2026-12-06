"use client";

import { useState, type ReactNode } from "react";

// Our gyms / All gyms on a hosting site's 🦓 Officiating at our gyms (app/OfficialReview.tsx): both lists come from the
// server; this only picks which one shows.
export default function GymScope({ ours, all, counts }: { ours: ReactNode; all: ReactNode; counts: [number, number] }) {
  const [scope, setScope] = useState<"ours" | "all">("ours");
  const pill = (on: boolean) =>
    `rounded-full px-3 py-1 text-xs font-semibold ring-1 ${on ? "bg-thunder-blue text-white ring-thunder-blue" : "bg-white text-thunder-blue ring-thunder-blue/30 dark:bg-zinc-900 dark:text-blue-400"}`;
  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="Which gyms" className="flex gap-1.5">
        <button type="button" role="radio" aria-checked={scope === "ours"} onClick={() => setScope("ours")} className={pill(scope === "ours")}>
          Our gyms ({counts[0]})
        </button>
        <button type="button" role="radio" aria-checked={scope === "all"} onClick={() => setScope("all")} className={pill(scope === "all")}>
          All gyms ({counts[1]})
        </button>
      </div>
      {scope === "ours" ? ours : all}
    </div>
  );
}
