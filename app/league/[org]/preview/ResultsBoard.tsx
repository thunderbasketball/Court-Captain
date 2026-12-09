"use client";

// Preview D's Results (Earl, Dec 7: "make the results view look better"), in Season, Live, Boys and Girls.
// A row of Game Day chips (the latest picked) to see any Game Day's finals; that day's headline (date, finals, grades) and
// three highlights (closest game, biggest win, top score); then its finals by grade, each a card in its colors: the
// winner bold with ✓, the scores boxed (the winner's lit). `only`: the games to show (Boys, Girls, a grade, Mine).
import { useState } from "react";
import type { PublicDay, PublicGame, PublicGroup } from "@/lib/public-league";
import { DateBlock, GradeTag, Side } from "./GenderView";
import TeamLink from "./TeamLink";
import { MineMark } from "./mine";
import { dayLabel, score, tint } from "./parts";

export default function ResultsBoard({
  days,
  groups,
  today,
  only,
  title = "Results",
  coedFirst = false,
}: {
  days: PublicDay[];
  groups: PublicGroup[];
  today: string;
  only?: (g: PublicGame) => boolean;
  title?: string;
  coedFirst?: boolean;
}) {
  const list = days
    .filter((d) => d.date <= today)
    .map((d) => ({
      date: d.date,
      games: d.games.filter((g) => g.final && (!only || only(g))),
    }))
    .filter((d) => d.games.length)
    .reverse();
  const [picked, setPicked] = useState<string | null>(null);
  const day = list.find((d) => d.date === picked) ?? list[0];
  const rec = new Map(
    groups.flatMap((g) => g.teams.map((t) => [t.id, `${t.w}–${t.l}`] as const)),
  );

  if (!day)
    return (
      <section>
        <Head title={title} />
        <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-zinc-500 ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
          No scores yet.
        </p>
      </section>
    );

  // Grades in the League's order (Coed first in Boys and Girls).
  const rank = new Map(
    groups.map((g, i) => [
      g.label,
      (coedFirst && g.label.includes("Coed") ? -1000 : 0) + i,
    ]),
  );
  const labels = [...new Set(day.games.map((g) => g.group))].sort(
    (a, b) => (rank.get(a) ?? 999) - (rank.get(b) ?? 999),
  );
  const scored = day.games.filter(
    (g) =>
      !g.final!.forfeit && g.final!.home !== null && g.final!.away !== null,
  );
  const margin = (g: PublicGame) => Math.abs(g.final!.home! - g.final!.away!);
  const top = (g: PublicGame) => Math.max(g.final!.home!, g.final!.away!);
  const pickBy = (f: (g: PublicGame) => number, low = false) =>
    scored.length
      ? scored.reduce((a, b) => ((low ? f(b) < f(a) : f(b) > f(a)) ? b : a))
      : null;
  const highlights = [
    {
      emoji: "😬",
      label: "Closest game",
      g: pickBy(margin, true),
      note: (g: PublicGame) => `by ${margin(g)}`,
    },
    {
      emoji: "💥",
      label: "Biggest win",
      g: pickBy(margin),
      note: (g: PublicGame) => `by ${margin(g)}`,
    },
    {
      emoji: "🔥",
      label: "Top score",
      g: pickBy(top),
      note: (g: PublicGame) => `${top(g)} points`,
    },
  ].filter((h) => h.g);

  return (
    <section>
      <Head title={title} />
      {/* Game Day chips. */}
      {list.length > 1 && (
        <div className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]">
          {list.map((d) => (
            <button
              key={d.date}
              type="button"
              onClick={() => setPicked(d.date)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-bold whitespace-nowrap ring-1 transition ${
                d.date === day.date
                  ? "bg-zinc-900 text-white ring-zinc-900 dark:bg-white dark:text-zinc-900"
                  : "bg-white text-zinc-700 ring-zinc-950/10 dark:bg-zinc-950 dark:text-zinc-200 dark:ring-white/15"
              }`}
            >
              {d.date === today ? "Today" : dayLabel(d.date)}
            </button>
          ))}
        </div>
      )}

      {/* The day's headline and highlights. */}
      <div className="mb-3 overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-800 p-4 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <DateBlock date={day.date} />
          <span className="min-w-0">
            <span className="block text-[11px] font-bold tracking-[0.25em] text-white/70 uppercase">
              {day.date === today ? "Today's finals" : "Final scores"}
            </span>
            <span className="block truncate text-xl leading-tight font-black">
              {dayLabel(day.date, true)}
            </span>
            <span className="text-xs text-white/80">
              {day.games.length} games · {labels.length}{" "}
              {labels.length === 1 ? "grade" : "grades"}
            </span>
          </span>
        </div>
        {highlights.length > 0 && (
          <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
            {highlights.map((h) => {
              const g = h.g!;
              const s = score(g)!;
              const [w, l] = s.homeWon
                ? [
                    [g.homeId, g.home],
                    [g.awayId, g.away],
                  ]
                : [
                    [g.awayId, g.away],
                    [g.homeId, g.home],
                  ];
              return (
                <div
                  key={h.label}
                  className="w-56 shrink-0 rounded-xl bg-black/20 p-3 ring-1 ring-white/10"
                >
                  <p className="text-[10px] font-bold tracking-widest text-white/70 uppercase">
                    {h.emoji} {h.label} · {h.note(g)}
                  </p>
                  <p className="mt-1 truncate text-sm font-bold">
                    <TeamLink id={w[0]} name={w[1]!} />
                  </p>
                  <p className="truncate text-sm text-white/70">
                    over <TeamLink id={l[0]} name={l[1]!} />
                  </p>
                  <p className="mt-1 text-xl font-black tabular-nums">
                    {s.text}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Finals by grade. */}
      <div className="grid gap-2 sm:grid-cols-2">
        {labels.map((label) => {
          const games = day.games.filter((g) => g.group === label);
          return (
            <div
              key={label}
              className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10"
            >
              <div
                className={`flex items-center justify-between px-3 py-2 ${tint(label).soft}`}
              >
                <GradeTag group={label} />
                <span className="text-[11px] font-semibold text-zinc-500">
                  {games.length} final{games.length === 1 ? "" : "s"}
                </span>
              </div>
              <ul className="divide-y divide-zinc-100 dark:divide-white/5">
                {games.map((g, i) => {
                  const s = score(g);
                  const f = g.final!;
                  const box = (pts: number | null, won?: boolean) => (
                    <span
                      className={`grid h-7 w-9 place-items-center rounded-md text-sm font-black tabular-nums ${won ? "bg-emerald-600 text-white" : "bg-zinc-100 text-zinc-500 dark:bg-white/10"}`}
                    >
                      {pts}
                    </span>
                  );
                  return (
                    <MineMark
                      key={i}
                      ids={[g.homeId, g.awayId]}
                      as="li"
                      className="flex items-center gap-2 px-3 py-2 text-sm"
                    >
                      <span className="min-w-0 flex-1 space-y-1">
                        <Side
                          id={g.homeId}
                          name={g.home}
                          rec={g.homeId ? rec.get(g.homeId) : undefined}
                          won={s?.homeWon}
                          lost={s?.awayWon}
                        />
                        <Side
                          id={g.awayId}
                          name={g.away}
                          rec={g.awayId ? rec.get(g.awayId) : undefined}
                          won={s?.awayWon}
                          lost={s?.homeWon}
                        />
                      </span>
                      {f.forfeit ? (
                        <span className="shrink-0 rounded-md bg-zinc-100 px-2 py-1 text-xs font-bold text-zinc-500 dark:bg-white/10">
                          Forfeit
                        </span>
                      ) : (
                        <span className="flex shrink-0 flex-col gap-1">
                          {box(f.home, s?.homeWon)}
                          {box(f.away, s?.awayWon)}
                        </span>
                      )}
                    </MineMark>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Head({ title }: { title: string }) {
  return (
    <h3 className="mb-3 flex items-baseline gap-2 px-1">
      <span aria-hidden>🏁</span>
      <span className="text-xl font-black tracking-tight">{title}</span>
    </h3>
  );
}
