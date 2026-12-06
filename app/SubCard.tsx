import type { ReactNode } from "react";
import { genderOf, genderTint } from "./ui";

const Chevron = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden className="size-5 shrink-0 text-zinc-400 transition-transform [details[open]>summary_&]:rotate-180">
    <path
      fillRule="evenodd"
      d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
      clipRule="evenodd"
    />
  </svg>
);

// A card inside a Home card (Registrations, Teams, To Do…): its title with a count in brackets, flashing red while it
// has something to fix (`alert`), or steady amber to stand out (`warn`), opening and closing on its own. `action`: buttons on the title line that don't toggle it.
export default function SubCard({
  title,
  count,
  alert = false,
  warn = false,
  open = false,
  action,
  actionWhenOpen = false,
  sub,
  children,
}: {
  actionWhenOpen?: boolean; // show `action` (e.g. a gear) only while the card is open
  title: string;
  count?: ReactNode;
  alert?: boolean;
  warn?: boolean;
  open?: boolean;
  action?: ReactNode;
  sub?: ReactNode; // a line under the title, shown closed too (e.g. a gym's key indicators)
  children: ReactNode;
}) {
  return (
    <div className="relative">
      <details
        className={`group/s overflow-hidden rounded-xl ring-1 ${
          alert
            ? "bg-white ring-red-300 dark:bg-zinc-900 dark:ring-red-500/40"
            : warn
              ? "bg-amber-50 ring-amber-300 dark:bg-amber-500/10 dark:ring-amber-500/40"
              : (genderTint(genderOf(title)) ?? "bg-white ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10") // Boys blue, Girls pink, Coed green
        }`}
        open={open}
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 select-none [&::-webkit-details-marker]:hidden">
          <span
            className={`min-w-0 font-semibold ${action && !actionWhenOpen ? "pr-14" : ""} ${alert ? "animate-pulse text-red-600 dark:text-red-400" : warn ? "text-amber-800 dark:text-amber-300" : ""}`}
          >
            {title}
            {count !== undefined && count !== null && <span className={`font-normal ${warn ? "text-amber-700 dark:text-amber-400" : "text-zinc-500"}`}> ({count})</span>}
            {sub && <span className="mt-1 block font-normal">{sub}</span>}
          </span>
          <Chevron />
        </summary>
        <div className="border-t border-zinc-100 p-3 dark:border-white/5">{children}</div>
      </details>
      {action && (
        <div className={`absolute top-1.5 right-11 ${actionWhenOpen ? "hidden [div:has(>details[open])>&]:block" : ""}`}>{action}</div>
      )}
    </div>
  );
}
