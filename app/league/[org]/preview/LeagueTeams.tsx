"use client";

// 🏀 Teams (D's At a Glance for an Owner or Admin, below the summary; Earl, Dec 8): the League's teams, closed at first;
// opened: Coed (on top), Boys and Girls, each grade a card (closed) with its teams by name: record and club. A tapped name opens
// its team view right under it.
import type { PublicGroup } from "@/lib/public-league";
import TeamLink from "./TeamLink";
import { GradeTag } from "./GenderView";

export default function LeagueTeams({
  groups,
  clubs,
}: {
  groups: PublicGroup[];
  clubs: Record<string, string>;
}) {
  const total = groups.reduce((n, g) => n + g.teams.length, 0);
  const sides = ["Coed", "Boys", "Girls"]
    .map((side) => ({
      side,
      groups: groups.filter((g) => g.label.includes(side) && g.teams.length),
    }))
    .filter((s) => s.groups.length);
  const clubOf = (id: string, tag: string) =>
    clubs[id] ?? (tag && tag !== "Solo" ? tag : null);
  return (
    <details className="group/t overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="font-bold">
          🏀 Teams <span className="font-normal text-zinc-500">({total})</span>
        </span>
        <span className="text-xl text-zinc-400 transition group-open/t:rotate-90">
          ›
        </span>
      </summary>
      <div className="space-y-4 border-t border-zinc-100 p-3 dark:border-white/5">
        {sides.map((s) => (
          <div key={s.side}>
            <p
              className={`mb-1.5 px-1 text-xs font-black tracking-widest uppercase ${s.side === "Boys" ? "text-sky-600" : s.side === "Girls" ? "text-pink-500" : "text-zinc-500"}`}
            >
              {s.side}{" "}
              <span className="font-semibold text-zinc-400">
                · {s.groups.reduce((n, g) => n + g.teams.length, 0)}
              </span>
            </p>
            <div className="space-y-1.5">
              {s.groups.map((g) => (
                <details
                  key={g.label}
                  className="group/g rounded-xl bg-zinc-50 dark:bg-white/[0.03]"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
                    <GradeTag group={g.label} />
                    <span className="flex items-center gap-2 text-xs text-zinc-500">
                      {g.teams.length} teams{" "}
                      <span className="text-lg text-zinc-400 transition group-open/g:rotate-90">
                        ›
                      </span>
                    </span>
                  </summary>
                  <ul className="divide-y divide-zinc-100 px-3 pb-2 dark:divide-white/5">
                    {[...g.teams]
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((t) => (
                        <li
                          key={t.id}
                          className="flex items-center gap-2 py-1.5 text-sm"
                        >
                          <span className="min-w-0 flex-1">
                            <TeamLink
                              id={t.id}
                              name={t.name}
                              className="block truncate font-semibold"
                            />
                            {clubOf(t.id, t.tag) && (
                              <span className="block truncate text-xs text-zinc-500">
                                {clubOf(t.id, t.tag)}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 font-bold tabular-nums">
                            {t.w}–{t.l}
                          </span>
                        </li>
                      ))}
                  </ul>
                </details>
              ))}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
