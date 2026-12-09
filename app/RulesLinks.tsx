"use client";

// "📖 League rules": each League's rules the team plays in (lib/league-rules.ts), on its team page, My teams, Teams and
// Teams & standings. Tapping opens them right here (one at a time; tap again to close), never another page: the rules page's
// text with its search, a Google Doc or PDF shown inside; only some other website's link opens in a new tab.
import { useEffect, useState, useTransition } from "react";
import type { LeagueRules } from "@/lib/league-rules";
import type { RulesSection } from "@/lib/rules-doc";
import { rulesView } from "@/lib/rules-link";
import RulesSearch from "./rules/[id]/RulesSearch";
import { loadRules } from "./rules/actions";

const pill =
  "inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:bg-zinc-900 dark:text-blue-400";

// `startOpen`: the first League's rules open from the start (the League page's Rules card), loaded right away.
export default function RulesLinks({ rules, className = "", startOpen = false }: { rules: LeagueRules[] | undefined; className?: string; startOpen?: boolean }) {
  const [open, setOpen] = useState<string | null>(startOpen ? (rules?.[0]?.id ?? null) : null);
  const [loaded, setLoaded] = useState<Record<string, RulesSection[] | string>>({}); // sections, or why they can't show
  const [busy, start] = useTransition();
  // Opened from the start: load its rules page's text once.
  const first = startOpen ? rules?.[0] : undefined;
  useEffect(() => {
    if (!first?.href.startsWith("/rules/")) return;
    start(async () => {
      const x = await loadRules(first.id);
      setLoaded((m) => ({ ...m, [first.id]: x.ok ? x.sections : x.message }));
    });
  }, [first?.id, first?.href]);
  if (!rules?.length) return null;
  const label = (r: LeagueRules) => (rules.length > 1 ? `${r.name} rules` : "League rules");
  const shown = rules.find((r) => r.id === open);
  const tap = (r: LeagueRules) => {
    if (open === r.id) return setOpen(null);
    setOpen(r.id);
    if (r.href.startsWith("/rules/") && !loaded[r.id])
      start(async () => {
        const x = await loadRules(r.id);
        setLoaded((m) => ({ ...m, [r.id]: x.ok ? x.sections : x.message }));
      });
  };
  return (
    <div className={className}>
      <div className="flex flex-wrap gap-1.5">
        {rules.map((r) => {
          const embed = r.href.startsWith("/") || !!rulesView(r.href);
          return embed ? (
            <button key={r.id} type="button" aria-expanded={open === r.id} onClick={() => tap(r)} className={pill}>
              📖 {label(r)} <span aria-hidden>{open === r.id ? "▴" : "▾"}</span>
            </button>
          ) : (
            <a key={r.id} href={r.href} target="_blank" rel="noopener" className={pill}>
              📖 {label(r)} ↗
            </a>
          );
        })}
      </div>
      {shown && (
        <div className="mt-2 rounded-xl bg-zinc-50 p-3 text-left dark:bg-white/5">
          {shown.href.startsWith("/rules/") ? (
            typeof loaded[shown.id] === "string" ? (
              <p className="text-sm text-zinc-500">{loaded[shown.id] as string}</p>
            ) : loaded[shown.id] ? (
              <RulesSearch sections={loaded[shown.id] as RulesSection[]} inline={shown.id} />
            ) : (
              <p className="text-sm text-zinc-500">{busy ? "Loading the rules…" : ""}</p>
            )
          ) : (
            // A Google Doc's preview, or the League's PDF.
            <iframe src={rulesView(shown.href) ?? shown.href} title={`${shown.name} rules`} loading="lazy" className="h-[70vh] w-full rounded-lg bg-white ring-1 ring-zinc-950/10 dark:ring-white/10" />
          )}
        </div>
      )}
    </div>
  );
}
