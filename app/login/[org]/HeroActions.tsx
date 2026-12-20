"use client";

// The banner's menu (PublicHero; Earl, Dec 20): a ☰ at the top right, beside Share, holds what used to be the banner's
// buttons (Open <name> when logged in, Register a new team, Teams & standings, Become an official…). Tapping ☰ opens the
// list right in the banner (no pop-up); an item with something to show opens it there in place of the list (tap ☰ or ×
// to close); one without goes to its link.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { HeroAction } from "@/lib/public-org";

export default function HeroActions({
  actions,
  panels,
  open: openLink,
}: {
  actions: HeroAction[];
  panels: Record<string, ReactNode>;
  open?: { href: string; label: string }; // logged in: Open <name> →
}) {
  const [shown, setShown] = useState<"menu" | string | null>(null);
  if (!actions.length && !openLink) return null;
  const item =
    "flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm font-semibold text-zinc-900 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-white/10";
  const panel = shown && shown !== "menu" ? panels[shown] : null;
  return (
    <>
      <button
        type="button"
        aria-label="Menu"
        aria-expanded={shown !== null}
        onClick={() => setShown((x) => (x ? null : "menu"))}
        className="absolute top-3 right-14 grid size-9 place-items-center rounded-full text-white ring-1 ring-white/40 hover:bg-white/15"
      >
        {shown ? (
          <span aria-hidden className="text-xl leading-none">
            ×
          </span>
        ) : (
          <svg aria-hidden viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M3 5h14M3 10h14M3 15h14" />
          </svg>
        )}
      </button>
      {shown === "menu" && (
        <nav aria-label="Menu" className="mx-3 mb-3 rounded-2xl bg-white p-1.5 sm:mx-8 sm:mb-6 shadow-xl animate-[spotlight-in_0.2s_ease-out] dark:bg-zinc-900">
          {openLink && (
            <Link href={openLink.href} className={item}>
              {openLink.label} <span aria-hidden>→</span>
            </Link>
          )}
          {actions.map((a) =>
            panels[a.key] ? (
              <button key={a.key} type="button" onClick={() => setShown(a.key)} className={item}>
                {a.label} <span aria-hidden className="text-zinc-400">›</span>
              </button>
            ) : a.href.startsWith("#") ? (
              <a key={a.key} href={a.href} onClick={() => setShown(null)} className={item}>
                {a.label} <span aria-hidden className="text-zinc-400">›</span>
              </a>
            ) : (
              <Link key={a.key} href={a.href} className={item}>
                {a.label} <span aria-hidden className="text-zinc-400">›</span>
              </Link>
            ),
          )}
        </nav>
      )}
      {panel && (
        <div className="mx-3 mb-3 rounded-2xl bg-white p-4 text-left sm:mx-8 sm:mb-6 text-zinc-900 shadow-xl dark:bg-zinc-900 dark:text-zinc-100">
          <div className="mb-2 flex items-center justify-between gap-2">
            <button type="button" onClick={() => setShown("menu")} className="text-sm font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
              ‹ Menu
            </button>
            <h2 className="text-sm font-semibold">{actions.find((a) => a.key === shown)?.label}</h2>
            <button type="button" onClick={() => setShown(null)} className="rounded-full px-2 text-lg leading-none text-zinc-400 hover:text-zinc-700" aria-label="Close">
              ×
            </button>
          </div>
          {panel}
        </div>
      )}
    </>
  );
}
