"use client";

// At a Glance for a Coach or a Parent (D, logged in; Earl, Dec 8): a card per team of theirs (as See it as picked):
// one team open, more than one each closed (name, record and the next game in a line) until tapped; opened: record, its next game (day, time, gym and its note, Directions) and its last result. Tapping the name opens the team.
import { useEffect, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import type { StripTeam } from "./MyTeamsStrip";
import TeamPage from "./TeamPage";
import { useMine } from "./mine";
import { byGrade, clock, dayLabel, tint } from "./parts";

export default function TeamGlance({
  org,
  programId,
  teams,
  today,
  role,
  next10 = {},
  all = [],
}: {
  org: string;
  programId: string;
  teams: StripTeam[];
  today: string;
  role: "coach" | "parent" | "follower";
  next10?: Record<string, ReactNode>;
  all?: string[]; // all their teams (coached and their children's): the others show too, closed (Earl, Dec 8)
}) {
  const { own } = useMine();
  // This role's teams and their other teams (e.g. a child's team in Coach, closed), all by grade.
  const mine = teams.filter((t) => own.has(t.id));
  const list = [
    ...mine,
    ...teams.filter((t) => !own.has(t.id) && all.includes(t.id)),
  ].sort(byGrade);
  // ?team= (View as from a team's Staff card): that team's card open, scrolled to.
  const want = useSearchParams().get("team");
  useEffect(() => {
    if (want)
      document
        .getElementById(`glance-${want}`)
        ?.scrollIntoView({ block: "start" });
  }, [want]);
  // A parent whose children's teams play in no League (Earl, Dec 21): their 👪 players above are their whole glance.
  if (!list.length && role === "parent") return null;
  return (
    <section>
      <h3 className="mb-3 px-1 text-xl font-black tracking-tight">
        👋 At a Glance{" "}
        <span className="text-sm font-medium text-zinc-500">
          · {role === "coach" ? "the teams you coach" : role === "follower" ? "the teams you follow" : "your children's teams"}
        </span>
      </h3>
      {!list.length ? (
        <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-zinc-500 ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
          No {role === "coach" ? "teams you coach" : "teams of your children"}{" "}
          in this League.
        </p>
      ) : (
        <div className="grid gap-3">
          {list.map((t) => {
            const tt = tint(t.group);
            const n = t.next;
            // One team: just its team view, nothing to open or close (Earl, Dec 8).
            if (list.length === 1)
              return (
                <div
                  key={t.id}
                  id={`glance-${t.id}`}
                  className="scroll-mt-28 lg:scroll-mt-4"
                >
                  <TeamPage
                    org={org}
                    programId={programId}
                    id={t.id}
                    today={today}
                    upcoming={next10[t.id]}
                  />
                </div>
              );
            return (
              // One team: open; more than one: each closed (its name and record) until tapped. An opened card shows
              // only its color bar above the team view (no repeats; a tap on the bar closes it).
              <details
                key={t.id}
                id={`glance-${t.id}`}
                open={
                  want
                    ? t.id === want
                    : mine.length === 1 && t.id === mine[0].id
                }
                name="glance-team" // one team card open at a time: opening one closes the other
                className="group scroll-mt-28 overflow-hidden rounded-2xl lg:scroll-mt-4 bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10"
              >
                <summary className="block cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <div className={`h-1.5 ${tt.bar}`} />
                  <div
                    className={`flex items-start justify-between gap-2 p-4 group-open:pb-0 group-open:hidden`}
                  >
                    <span className="min-w-0">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${tt.chip}`}
                      >
                        {t.group}
                      </span>
                      <span className="mt-1.5 block truncate text-lg font-black">
                        {t.name}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-xl bg-amber-400 px-2.5 py-1 text-center text-black">
                      <span className="block text-lg leading-none font-black tabular-nums">
                        {t.w}–{t.l}
                      </span>
                      <span className="text-[9px] font-bold tracking-wider uppercase">
                        Record
                      </span>
                    </span>
                  </div>
                  {/* Closed: the next game in a line. */}
                  {n && (
                    <p className="-mt-2 px-4 pb-3 text-xs text-zinc-500 group-open:hidden">
                      Next: {n.day === today ? "Today" : dayLabel(n.day)} ·{" "}
                      {clock(n.starts)} {n.home ? "vs" : "at"} {n.opponent}{" "}
                      <span className="text-zinc-400">›</span>
                    </p>
                  )}
                </summary>
                {/* A Coach's or a Parent's (Earl, Dec 8): the team's full view (record, place, PI, streak, results, staff,
                    roster, standings); a Coach's with its Next 10 days in place of Next game. */}
                <div className="p-4">
                  <TeamPage
                    org={org}
                    programId={programId}
                    id={t.id}
                    today={today}
                    upcoming={next10[t.id]}
                    onHero={() => {
                      // A tap on the open card's header closes it (Earl, Dec 8).
                      const d = document.getElementById(`glance-${t.id}`);
                      if (d instanceof HTMLDetailsElement) d.open = false;
                    }}
                  />
                </div>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
}
