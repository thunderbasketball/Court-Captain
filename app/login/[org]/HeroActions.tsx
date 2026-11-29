"use client";

// The banner's buttons (PublicHero). A button with something to show opens it right under the buttons, in the banner
// (one at a time; tap it again to close), instead of jumping down the page or to another page. One without falls back
// to its link.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { HeroAction } from "@/lib/public-org";

export default function HeroActions({ actions, panels, first }: { actions: HeroAction[]; panels: Record<string, ReactNode>; first: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      {actions.map((a, i) => {
        const on = open === a.key;
        const cls = on
          ? "rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-zinc-900 shadow ring-2 ring-white"
          : i === 0 && first
            ? "rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-zinc-900 shadow hover:bg-white/90"
            : "rounded-full bg-white/10 px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-white/40 ring-inset hover:bg-white/20";
        if (panels[a.key])
          return (
            <button key={a.key} type="button" aria-expanded={on} onClick={() => setOpen(on ? null : a.key)} className={cls}>
              {a.label} <span aria-hidden>{on ? "▴" : "▾"}</span>
            </button>
          );
        return a.href.startsWith("#") ? (
          <a key={a.key} href={a.href} className={cls}>
            {a.label}
          </a>
        ) : (
          <Link key={a.key} href={a.href} className={cls}>
            {a.label}
          </Link>
        );
      })}
      {open && panels[open] && (
        <div className="mt-2 w-full basis-full rounded-2xl bg-white p-4 text-left text-zinc-900 shadow-xl dark:bg-zinc-900 dark:text-zinc-100">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">{actions.find((a) => a.key === open)?.label}</h2>
            <button type="button" onClick={() => setOpen(null)} className="rounded-full px-2 text-lg leading-none text-zinc-400 hover:text-zinc-700" aria-label="Close">
              ×
            </button>
          </div>
          {panels[open]}
        </div>
      )}
    </>
  );
}
