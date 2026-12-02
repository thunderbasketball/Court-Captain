"use client";

import { useState, type ReactNode } from "react";

const pill =
  "inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:bg-zinc-900 dark:text-blue-400";

// "🧰 Job Aids" in the team's card, beside the League's rules and standings: the coaches' how-tos open right here.
export default function JobAidsButton({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={pill}>
        🧰 Job Aids ({count}) <span aria-hidden>{open ? "▴" : "▾"}</span>
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  );
}
