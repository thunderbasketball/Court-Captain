"use client";

import { useEffect, useState, type ReactNode } from "react";
import { onCounts, showDivision, type DivisionCounts } from "./board-events";
import { LevelTag } from "../../../ui";

export type DivisionCard = {
  key: string;
  title: string;
  status: string; // "17 teams · 9 matchups"
  tone: "green" | "warn" | "plain"; // every game scheduled / something to look at / neither
  notes: string[]; // warnings and extra games, shown on the card
  levels?: { level: "REC" | "COMP"; todo: string | null }[]; // each level it plays: what's left besides warnings (null: nothing)
  body: ReactNode;
};

// A Game Day's divisions in the Matchups list, youngest first: one open at a time, moved to the bottom so the others stay on top.
// A change in Matchups updates its card's counts at once (live, until the page's reload brings the saved ones).
export default function DivisionCards({ cards: saved, day }: { cards: DivisionCard[]; day: string }) {
  const [open, setOpen] = useState<string | null>(null);
  // The Grid greys out the other divisions' games while one is open (and shows them all again when it closes).
  useEffect(() => {
    showDivision({ day, division: open });
    return () => showDivision({ day, division: null });
  }, [day, open]);
  const [live, setLive] = useState<{ for: DivisionCard[]; by: Map<string, DivisionCounts> }>({ for: saved, by: new Map() });
  useEffect(
    () =>
      onCounts((c) => {
        if (c.day !== day) return;
        setLive((l) => ({ for: saved, by: new Map(l.for === saved ? l.by : []).set(c.division, c) }));
      }),
    [day, saved],
  );
  const cards = saved.map((c) => {
    const n = live.for === saved ? live.by.get(c.key) : undefined;
    return n ? withCounts(c, n) : c;
  });
  const list = open ? [...cards.filter((c) => c.key !== open), ...cards.filter((c) => c.key === open)] : cards;
  return (
    <div className="space-y-2">
      {list.map((c) => (
        <details
          key={c.key}
          open={c.key === open}
          onToggle={(e) => {
            const isOpen = (e.currentTarget as HTMLDetailsElement).open;
            setOpen((cur) => (isOpen ? c.key : cur === c.key ? null : cur));
          }}
          className={`group overflow-hidden rounded-lg ring-1 ${
            c.tone === "green"
              ? "ring-emerald-300 dark:ring-emerald-400/40"
              : c.tone === "warn"
                ? "ring-red-300 dark:ring-red-400/40"
                : "ring-zinc-200 dark:ring-white/10"
          }`}
        >
          <summary
            className={`block cursor-pointer list-none px-3 py-2 [&::-webkit-details-marker]:hidden ${
              c.tone === "green" ? "bg-emerald-50 dark:bg-emerald-500/10" : c.tone === "warn" ? "bg-red-50 dark:bg-red-500/10" : "bg-zinc-50 dark:bg-white/5"
            }`}
          >
            <span className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold">
                <span className="mr-1 inline-block text-zinc-400 transition [details[open]>summary_&]:rotate-90">›</span>
                {c.title}
              </span>
              <span className={`shrink-0 text-xs ${c.tone === "green" ? "text-emerald-700 dark:text-emerald-300" : "text-zinc-500"}`}>
                {c.tone === "green" && "✓ "}
                {c.status}
              </span>
            </span>
            <LevelLines notes={c.notes} levels={c.levels} />
          </summary>
          <div className="px-3 py-3">{c.body}</div>
        </details>
      ))}
    </div>
  );
}

// Teams that play each other on another Game Day too: told on the card, without taking away its ✓ (late in the season it can't be helped).
const repeatNote = (l: string, n: number) => `🔁 ${l}: ${n} repeat game${n === 1 ? "" : "s"}`;

// The card with Matchups' live counts: its "n TBD" and "n short of their games" warnings and its matchups count.
function withCounts(c: DivisionCard, n: DivisionCounts): DivisionCard {
  const notes = c.notes.filter((x) => !/^(⚠ (REC|COMP): \d+ (TBD|short of their games)|🔁 .*)$/u.test(x));
  const again = (["REC", "COMP"] as const).flatMap((l) => (n.again[l] ? [repeatNote(l, n.again[l])] : []));
  const add = (["REC", "COMP"] as const).flatMap((l) => [
    ...(n.tbd[l] ? [`⚠ ${l}: ${n.tbd[l]} TBD`] : []),
    ...(n.short[l] ? [`⚠ ${l}: ${n.short[l]} short of their games`] : []),
  ]);
  // Kept in the server's order: each level's other warnings first, then TBD and short.
  const all = [...notes.filter((x) => x.startsWith("⚠")), ...add, ...again, ...notes.filter((x) => !x.startsWith("⚠"))];
  const status = c.status.replace(/\d+ matchups?/, `${n.matchups} matchup${n.matchups === 1 ? "" : "s"}`);
  const warn = all.some((x) => x.startsWith("⚠"));
  return { ...c, notes: all, status, tone: warn ? "warn" : c.tone === "warn" ? "plain" : c.tone };
}

// "Extra REC game: 8B EHYA James" with the level as the badge the games carry (REC outlined, COMP black).
// "⚠ COMP: 1 TBD": the warning with its level's badge.
function Note({ text }: { text: string }) {
  const w = /^⚠ (REC|COMP): (.*)$/.exec(text);
  if (w)
    return (
      <>
        ⚠ <LevelTag level={w[1]} className="mx-0.5 align-[1px]" /> {w[2]}
      </>
    );
  const m = /^Extra (REC|COMP) game: (.*)$/.exec(text);
  if (!m) return text;
  return (
    <>
      Extra game <LevelTag level={m[1]} className="mx-0.5 align-[1px]" /> {m[2]}
    </>
  );
}

// Each level on its own line (Earl, Dec 10): REC ✓ Good, or REC then its problems listed below it; the same for COMP.
// Its extra games follow. Notes of no level (none expected) last, as before.
function LevelLines({ notes, levels }: { notes: string[]; levels?: DivisionCard["levels"] }) {
  const line = (n: string) => (
    <span key={n} className={`mt-0.5 block text-xs ${n.startsWith("⚠") ? "font-semibold text-red-700 dark:text-red-300" : "text-violet-700 dark:text-violet-300"}`}>
      <Note text={n} />
    </span>
  );
  if (!levels?.length) return <>{notes.map(line)}</>;
  const of = (l: string) => (n: string) => n.startsWith(`⚠ ${l}: `) || n.startsWith(`🔁 ${l}: `) || n.startsWith(`Extra ${l} game: `);
  const rest = notes.filter((n) => !levels.some((x) => of(x.level)(n)));
  return (
    <>
      {levels.map(({ level, todo }) => {
        const mine = notes.filter(of(level));
        const problems = mine.filter((n) => n.startsWith("⚠"));
        const again = mine.filter((n) => n.startsWith("🔁"));
        const extras = mine.filter((n) => !n.startsWith("⚠") && !n.startsWith("🔁"));
        const good = !problems.length && !todo;
        return (
          <span key={level} className="mt-1 block">
            <span className="flex items-center gap-1.5 text-xs">
              <LevelTag level={level} />
              {good ? (
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">✓ Good</span>
              ) : problems.length ? (
                <span className="font-semibold text-red-700 dark:text-red-300">⚠ Needs a look</span>
              ) : (
                <span className="font-semibold text-amber-700 dark:text-amber-300">Not done yet</span>
              )}
            </span>
            <span className="block pl-3">
              {problems.map((n) => (
                <span key={n} className="mt-0.5 block text-xs font-semibold text-red-700 dark:text-red-300">
                  • {n.slice(`⚠ ${level}: `.length)}
                </span>
              ))}
              {todo && <span className="mt-0.5 block text-xs font-semibold text-amber-700 dark:text-amber-300">• {todo}</span>}
              {again.map((n) => (
                <span key={n} className="mt-1 block w-fit rounded-md bg-orange-600 px-2 py-0.5 text-xs font-bold text-white">
                  🔁 {n.slice(`🔁 ${level}: `.length)}
                </span>
              ))}
              {extras.map((n) => (
                <span key={n} className="mt-0.5 block text-xs text-violet-700 dark:text-violet-300">
                  • Extra game: {n.slice(`Extra ${level} game: `.length)}
                </span>
              ))}
            </span>
          </span>
        );
      })}
      {rest.map(line)}
    </>
  );
}
