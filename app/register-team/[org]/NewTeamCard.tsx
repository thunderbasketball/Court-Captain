"use client";

import { useState, type ReactNode } from "react";

// "Register a NEW Team" on an event's page, under the organization's own teams (Earl, Dec 27): opens the new-team form.
export default function NewTeamCard({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-900 dark:ring-white/10">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
        onClick={() => setOpen(!open)}
      >
        <span className="font-semibold">Register a NEW Team</span>
        <span aria-hidden className={`text-zinc-400 transition ${open ? "rotate-90" : ""}`}>
          ›
        </span>
      </button>
      {open && <div className="px-5 pb-5">{children}</div>}
    </section>
  );
}
