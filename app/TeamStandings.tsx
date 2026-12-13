"use client";

// The team's own grade standings right on its team page (Earl, Dec 13): for each League it plays in, its grade's teams by
// Power Index with wins and losses, the team itself highlighted, and where it stands ("3rd of 8"). The same public
// numbers as 🏆 League standings & schedule; loaded once the page shows.
import { useEffect, useState } from "react";
import type { TeamLeague } from "@/lib/league-rules";
import type { PublicDay, PublicGroup } from "@/lib/public-league";

import { loadPublicProgram } from "./league/actions";
import { CollapseCard } from "./ui";

// A team's played games, scores only (Earl, Dec 13: the details aren't needed): date, vs or at the opponent, and W/L
// with its score first.
function Scores({ id, days }: { id: string; days: PublicDay[] | null }) {
  const games = (days ?? []).flatMap((d) =>
    d.games.filter((x) => x.final && (x.homeId === id || x.awayId === id)).map((x) => ({ ...x, date: d.date })),
  );
  if (!games.length) return <p className="px-3 pb-2 text-xs text-zinc-500">No scores yet.</p>;
  const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <ul className="mx-2 mb-2 divide-y divide-zinc-100 rounded-lg bg-white text-sm ring-1 ring-zinc-950/5 dark:divide-white/5 dark:bg-zinc-900 dark:ring-white/10">
      {games.map((x, i) => {
        const home = x.homeId === id;
        const f = x.final!;
        const [tag, text] = f.forfeit
          ? (f.forfeit === "home") === home
            ? (["L", "Forfeit"] as const)
            : (["W", "Forfeit win"] as const)
          : (() => {
              const us = (home ? f.home : f.away) ?? 0;
              const them = (home ? f.away : f.home) ?? 0;
              return [us > them ? "W" : us < them ? "L" : "T", `${us}–${them}`] as const;
            })();
        return (
          <li
            key={i}
            className={`flex items-center gap-2 px-3 py-1.5 ${tag === "W" ? "bg-emerald-50 dark:bg-emerald-500/10" : tag === "L" ? "bg-red-50 dark:bg-red-500/10" : ""}`}
          >
            <span className="w-14 shrink-0 text-xs text-zinc-500">{short(x.date)}</span>
            <span className="min-w-0 flex-1 truncate">
              <span className="text-zinc-500">{home ? "vs" : "at"}</span> {home ? x.away : x.home}
            </span>
            <span className={`shrink-0 font-bold ${tag === "W" ? "text-emerald-700 dark:text-emerald-300" : tag === "L" ? "text-red-700 dark:text-red-300" : "text-zinc-600"}`}>
              {tag} {text}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const place = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10]}`;

export default function TeamStandings({ leagues, open = false }: { leagues: TeamLeague[] | undefined; open?: boolean }) {
  const list = (leagues ?? []).filter((l) => l.teamId);
  const [groups, setGroups] = useState<Record<string, PublicGroup | null>>({});
  const [sched, setSched] = useState<Record<string, { days: PublicDay[] | null }>>({}); // each League's schedule (a team's season)
  const key = list.map((l) => `${l.org}:${l.id}:${l.teamId}`).join(",");
  useEffect(() => {
    let live = true;
    for (const l of key ? key.split(",") : []) {
      const [org, id, team] = l.split(":");
      loadPublicProgram(org, id).then((r) => {
        if (!live) return;
        const g = r.ok ? (r.groups.find((x) => x.teams.some((t) => t.id === team)) ?? null) : null;
        setGroups((m) => ({ ...m, [`${id}:${team}`]: g }));
        if (r.ok) setSched((m) => ({ ...m, [id]: { days: r.schedule } }));
      });
    }
    return () => {
      live = false;
    };
  }, [key]);
  return (
    <>
      {list.map((l) => {
        const g = groups[`${l.id}:${l.teamId}`];
        if (g === null) return null; // not public, or not in a grade yet
        const at = g ? g.teams.findIndex((t) => t.id === l.teamId) : -1;
        const played = g?.teams.some((t) => t.w + t.l > 0);
        return (
          <CollapseCard
            key={`${l.id}:${l.teamId}`}
            inner
            open={open}
            title={`🏆 Standings${g ? ` · ${g.label}` : ""}${list.length > 1 ? ` (${l.name})` : ""}`}
            badge={
              g && at >= 0 && played ? (
                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {place(at + 1)} of {g.teams.length}
                </span>
              ) : undefined
            }
          >
          <div className="px-4 pb-4">
            {!g ? (
              <p className="mt-1 text-sm text-zinc-500">Loading…</p>
            ) : (
              <>
                <div className="text-sm">
                  <div className="grid grid-cols-[1.5rem_1fr_2rem_2rem_2.75rem] px-2 py-1 text-xs text-zinc-500">
                    <span>#</span>
                    <span className="font-medium">Team</span>
                    <span className="text-center font-medium text-emerald-700 dark:text-emerald-300">W</span>
                    <span className="text-center font-medium text-red-700 dark:text-red-300">L</span>
                    <span className="text-center font-medium" title="Power Index (0–1000)">
                      PI
                    </span>
                  </div>
                  {/* Tap a team: its scores open under it, one at a time (Earl, Dec 13). */}
                  <ol className="divide-y divide-zinc-100 rounded-xl bg-zinc-50 dark:divide-white/5 dark:bg-white/5">
                    {g.teams.map((t, i) => {
                      const me = t.id === l.teamId;
                      return (
                        <li key={t.id} className={me ? "rounded-lg bg-emerald-100 ring-2 ring-emerald-500 dark:bg-emerald-500/20" : ""}>
                          <details name={`standing-${l.id}-${l.teamId}`} className="group/team">
                            <summary
                              className={`grid cursor-pointer list-none grid-cols-[1.5rem_1fr_2rem_2rem_2.75rem] items-center px-2 py-1.5 [&::-webkit-details-marker]:hidden ${me ? "font-semibold" : ""}`}
                            >
                              <span className="text-xs text-zinc-500">{i + 1}</span>
                              <span className="min-w-0 truncate">
                                <span aria-hidden className="mr-1 inline-block text-xs text-zinc-400 transition group-open/team:rotate-90">
                                  ›
                                </span>
                                {t.name} <span className="font-normal text-zinc-500">({t.tag})</span>
                              </span>
                              <span className="text-center font-semibold text-emerald-700 dark:text-emerald-300">{t.w}</span>
                              <span className="text-center font-semibold text-red-700 dark:text-red-300">{t.l}</span>
                              <span className="text-center text-zinc-600 dark:text-zinc-300">{t.pi}</span>
                            </summary>
                            <Scores id={t.id} days={sched[l.id]?.days ?? null} />
                          </details>
                        </li>
                      );
                    })}
                  </ol>
                </div>
                <p className="mt-2 text-xs text-zinc-500">By Power Index. Tap a team for its scores. Every grade and the whole schedule: 🏆 League standings &amp; schedule, above.</p>
              </>
            )}
          </div>
          </CollapseCard>
        );
      })}
    </>
  );
}
