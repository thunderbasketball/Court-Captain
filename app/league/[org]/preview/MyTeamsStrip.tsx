"use client";

// ⭐ My teams (preview A): the visitor's own teams (logged in) and those this phone follows (the public pages' ☆), at the top as
// bright cards: record, then on Game Day whether it's playing now, else its next game (when, where, Directions) and its
// last result. None followed: a line saying how.
import { useMine } from "./mine";
import TeamLink from "./TeamLink";
import { clock, dayLabel, tint } from "./parts";

export type StripTeam = {
  id: string;
  name: string;
  group: string;
  w: number;
  l: number;
  next: {
    day: string;
    starts: string | null;
    gym: string | null;
    map: string | null;
    note?: string[] | null;
    opponent: string;
    home: boolean;
  } | null;
  last: { day: string; opponent: string; home: boolean; result: string } | null;
};

const minutes = (t: string) =>
  Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export default function MyTeamsStrip({
  teams,
  today,
  nowMin,
}: {
  teams: StripTeam[];
  today: string;
  nowMin: number | null;
}) {
  const { ids, own } = useMine();
  const mine = [
    ...teams.filter((t) => own.has(t.id)),
    ...teams.filter((t) => ids.has(t.id) && !own.has(t.id)),
  ];
  if (!mine.length)
    return (
      <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-400/30">
        ⭐ Tap the star on any team (search, or Standings) to keep its games
        right here on this phone.
      </p>
    );
  return (
    <section id="my-teams" className="scroll-mt-16">
      <h3 className="mb-2 flex items-baseline gap-2 px-1">
        <span aria-hidden>⭐</span>
        <span className="text-lg font-extrabold tracking-tight">My teams</span>
      </h3>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2">
        {mine.map((t) => {
          const n = t.next;
          const playing =
            n &&
            nowMin !== null &&
            n.day === today &&
            n.starts &&
            minutes(n.starts) <= nowMin;
          const tt = tint(t.group);
          return (
            <div
              key={t.id}
              className="w-72 shrink-0 snap-start overflow-hidden rounded-2xl bg-white shadow-md ring-1 ring-zinc-950/5 dark:bg-zinc-900 dark:ring-white/10"
            >
              <div
                className={`flex items-center justify-between gap-2 px-4 py-2.5 ${tt.soft}`}
              >
                <span className="min-w-0">
                  {own.has(t.id) && (
                    <span className="text-[10px] font-bold tracking-widest text-amber-700 uppercase dark:text-amber-300">
                      Your team
                    </span>
                  )}
                  <TeamLink
                    id={t.id}
                    name={t.name}
                    className="block max-w-full truncate font-bold"
                  />
                  <span className="text-xs text-zinc-500">{t.group}</span>
                </span>
                <span className="shrink-0 text-xl font-black tabular-nums">
                  {t.w}–{t.l}
                </span>
              </div>
              <div className="space-y-2 px-4 py-3 text-sm">
                {n ? (
                  <div>
                    {playing ? (
                      <span className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">
                        <span className="size-1.5 animate-pulse rounded-full bg-white" />{" "}
                        PLAYING NOW
                      </span>
                    ) : (
                      <span className="block text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                        Next game
                      </span>
                    )}
                    <span className="block font-semibold">
                      {n.day === today ? "Today" : dayLabel(n.day)} ·{" "}
                      {clock(n.starts)}
                    </span>
                    <span className="block truncate">
                      {n.home ? "vs" : "at"} {n.opponent}
                    </span>
                    <span className="mt-1 flex items-center justify-between gap-2 text-xs text-zinc-500">
                      <span className="truncate">{n.gym}</span>
                      {n.map && (
                        <a
                          href={n.map}
                          target="_blank"
                          rel="noopener"
                          className="shrink-0 rounded-full bg-scenic-navy px-3 py-1 font-semibold text-white"
                        >
                          Directions
                        </a>
                      )}
                    </span>
                  </div>
                ) : (
                  <p className="text-zinc-500">
                    Next game: schedule coming soon.
                  </p>
                )}
                {t.last && (
                  <p className="border-t border-zinc-100 pt-2 text-xs dark:border-white/5">
                    <span className="text-zinc-500">
                      Last: {dayLabel(t.last.day)}
                    </span>{" "}
                    {t.last.home ? "vs" : "at"} {t.last.opponent} ·{" "}
                    <span
                      className={`font-bold ${t.last.result.startsWith("W") ? "text-emerald-600" : t.last.result.startsWith("L") ? "text-red-600" : ""}`}
                    >
                      {t.last.result}
                    </span>
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
