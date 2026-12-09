"use client";

// Preview D's Live view (Earl, Dec 7: "make the live view look better"), the default on a Game Day.
// - LiveNow (while games are on): a scoreboard (LIVE, games final of all with a bar, playing now, gyms), then each gym as
//   a card: every court's game on now (minutes in, both teams with records) and what's next on it.
// - DaySchedule: the whole Game Day by gym, each game's time, teams and grade, and FINAL with the score, LIVE, or still to
//   come. Both have the same chips on top (All, Boys, Girls, ⭐ Mine), shared, staying on top while scrolling.
import { useSyncExternalStore } from "react";
import type { PublicDay, PublicGame, PublicGroup } from "@/lib/public-league";
import AutoRefresh from "./AutoRefresh";
import ResultsBoard from "./ResultsBoard";
import { DateBlock, GradeTag, Side } from "./GenderView";
import { GAME_MINUTES, liveGyms } from "./live";
import GamePeek from "./GamePeek";
import GymNote from "./GymNote";
import { MineDetails, MineMark, useMine } from "./mine";
import { clock, dayLabel, score } from "./parts";

type Pick = "all" | "Boys" | "Girls" | "mine";
let pick: Pick = "all";
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
function usePick() {
  const p = useSyncExternalStore(
    subscribe,
    () => pick,
    () => "all" as Pick,
  );
  const set = (x: Pick) => {
    pick = x;
    subs.forEach((f) => f());
  };
  return [p, set] as const;
}
function useShows() {
  const [p] = usePick();
  const { lit: ids } = useMine(); // the visitor's teams and the page's organization's
  return (g: PublicGame) =>
    p === "all" ||
    (p === "mine"
      ? [g.homeId, g.awayId].some((x) => !!x && ids.has(x))
      : g.group.includes(p) || g.group.includes("Coed"));
}
const minutes = (t: string) =>
  Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export function LiveChips() {
  const [p, set] = usePick();
  const { lit: ids } = useMine(); // the visitor's teams and the page's organization's
  const list: [Pick, string][] = [
    ["all", "All games"],
    ["Boys", "Boys"],
    ["Girls", "Girls"],
    ...(ids.size ? ([["mine", "⭐ Mine"]] as [Pick, string][]) : []),
  ];
  return (
    <div className="sticky top-[calc(var(--arena-bar,0px)+var(--asbar,0px)+0.5rem)] z-20 flex gap-1.5 overflow-x-auto rounded-2xl bg-gradient-to-r from-zinc-900 to-black p-2 shadow-lg ring-1 ring-white/10 [scrollbar-width:none] lg:top-[calc(var(--asbar,0px)+0.5rem)]">
      {list.map(([k, label]) => (
        <button
          key={k}
          type="button"
          onClick={() => set(k)}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-bold whitespace-nowrap transition ${p === k ? "bg-red-600 text-white" : "bg-white/10 text-white/80 hover:bg-white/20"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const recordsOf = (groups: PublicGroup[]) =>
  new Map(
    groups.flatMap((g) => g.teams.map((t) => [t.id, `${t.w}–${t.l}`] as const)),
  );

function Teams({ g, rec }: { g: PublicGame; rec: Map<string, string> }) {
  const s = score(g);
  return (
    <span className="min-w-0 flex-1 text-sm">
      <Side
        id={g.homeId}
        name={g.home}
        rec={g.homeId ? rec.get(g.homeId) : undefined}
        won={s?.homeWon}
        lost={s?.awayWon}
      />
      <span className="flex items-baseline gap-1">
        <span className="text-[11px] text-zinc-400">vs</span>
        <Side
          id={g.awayId}
          name={g.away}
          rec={g.awayId ? rec.get(g.awayId) : undefined}
          won={s?.awayWon}
          lost={s?.homeWon}
        />
      </span>
    </span>
  );
}

export function LiveNow({
  day,
  groups,
  nowMin,
}: {
  day: PublicDay;
  groups: PublicGroup[];
  nowMin: number;
}) {
  const shows = useShows();
  const rec = recordsOf(groups);
  const finals = day.games.filter((g) => g.final).length;
  const gyms = liveGyms(day, nowMin);
  const playing = gyms.reduce((n, x) => n + x.now.length, 0);
  const shown = gyms
    .map((x) => ({
      ...x,
      now: x.now.filter(shows),
      next: x.next.filter(shows),
    }))
    .filter((x) => x.now.length || x.next.length);
  return (
    <section>
      <AutoRefresh />
      {/* Scoreboard. */}
      <div className="relative mb-3 overflow-hidden rounded-2xl bg-gradient-to-br from-red-600 to-rose-900 p-4 text-white shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-2xl font-black tracking-tight italic">
            <span className="relative flex size-3">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75" />
              <span className="relative inline-flex size-3 rounded-full bg-white" />
            </span>
            LIVE
          </span>
          <span className="text-xs font-semibold text-white/80">
            {dayLabel(day.date, true)}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          {[
            [playing, "Playing now"],
            [`${finals}/${day.games.length}`, "Final"],
            [gyms.length, "Gyms"],
          ].map(([n, l]) => (
            <span key={String(l)} className="rounded-xl bg-black/20 py-2">
              <span className="block text-2xl leading-none font-black tabular-nums">
                {n}
              </span>
              <span className="mt-1 block text-[10px] font-bold tracking-wider text-white/70 uppercase">
                {l}
              </span>
            </span>
          ))}
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-black/25">
          <div
            className="h-full rounded-full bg-white"
            style={{
              width: `${Math.round((finals / Math.max(1, day.games.length)) * 100)}%`,
            }}
          />
        </div>
      </div>
      {!shown.length ? (
        <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-zinc-500 ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
          Nothing playing for this pick right now.
        </p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {shown.map((x) => (
            <div
              key={x.gym}
              className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10"
            >
              <div className="flex items-center justify-between gap-2 bg-zinc-900 px-3 py-2.5 text-white">
                <span className="min-w-0">
                  <span className="block truncate font-extrabold">
                    📍 {x.gym}
                  </span>
                  <span className="text-[11px] text-white/60">
                    {x.finals} of {x.total} final
                  </span>
                </span>
                {x.map && (
                  <a
                    href={x.map}
                    target="_blank"
                    rel="noopener"
                    className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-bold text-zinc-900"
                  >
                    Directions
                  </a>
                )}
              </div>
              <ul className="divide-y divide-zinc-100 dark:divide-white/5">
                {x.now.map((g, i) => {
                  const inFor = Math.max(0, nowMin - minutes(g.starts!));
                  return (
                    <MineMark
                      key={`n${i}`}
                      ids={[g.homeId, g.awayId]}
                      className="flex items-center gap-3 px-3 py-2.5"
                    >
                      <span className="w-16 shrink-0">
                        <span className="flex items-center gap-1 text-[11px] font-black text-red-600">
                          <span className="size-2 animate-pulse rounded-full bg-red-600" />{" "}
                          NOW
                        </span>
                        <span className="block text-[10px] text-zinc-500">
                          {g.court && g.court !== "Main" ? `${g.court} · ` : ""}
                          {Math.min(inFor, GAME_MINUTES)}′
                        </span>
                      </span>
                      <Teams g={g} rec={rec} />
                      <GradeTag group={g.group} />
                    </MineMark>
                  );
                })}
                {x.next.map((g, i) => (
                  <MineMark
                    key={`x${i}`}
                    ids={[g.homeId, g.awayId]}
                    className="flex items-center gap-3 bg-zinc-50/60 px-3 py-2 dark:bg-white/[0.02]"
                  >
                    <span className="w-16 shrink-0">
                      <span className="block text-[10px] font-bold text-zinc-500 uppercase">
                        Next
                      </span>
                      <span className="block text-sm font-black text-scenic-navy tabular-nums dark:text-sky-300">
                        {clock(g.starts)}
                      </span>
                    </span>
                    <Teams g={g} rec={rec} />
                    <GradeTag group={g.group} />
                  </MineMark>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function DaySchedule({
  day,
  groups,
  nowMin,
  today,
}: {
  day: PublicDay;
  groups: PublicGroup[];
  nowMin: number | null;
  today: string;
}) {
  const shows = useShows();
  const rec = recordsOf(groups);
  const games = day.games.filter(shows);
  const gyms = [...new Set(games.map((g) => g.gym ?? "Gym TBD"))];
  const onNow =
    day.date === today && nowMin !== null
      ? new Set(liveGyms(day, nowMin).flatMap((x) => x.now))
      : new Set<PublicGame>();
  return (
    <section>
      <div className="mb-3 flex items-center gap-3 px-1">
        <DateBlock date={day.date} />
        <span>
          <span className="block text-xl font-black tracking-tight">
            {day.date === today ? "Today's games" : "Game Day"}
          </span>
          <span className="text-xs text-zinc-500">
            {dayLabel(day.date, true)} · {day.games.length} games ·{" "}
            {new Set(day.games.map((g) => g.gym)).size} gyms
          </span>
        </span>
      </div>
      {!games.length && (
        <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-zinc-500 ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
          No games for this pick.
        </p>
      )}
      <div className="space-y-2">
        {gyms.map((gym, i) => {
          const list = games.filter((g) => (g.gym ?? "Gym TBD") === gym);
          const map = list.find((g) => g.map)?.map;
          const times = list
            .map((g) => g.starts)
            .filter((t): t is string => !!t)
            .sort();
          const done = list.filter((g) => g.final).length;
          return (
            <MineDetails
              key={gym}
              ids={list.flatMap((g) => [g.homeId, g.awayId])}
              className="group overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10"
            >
              <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-3 [&::-webkit-details-marker]:hidden">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-scenic-navy text-lg text-white">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-extrabold">{gym}</span>
                  <span className="text-xs text-zinc-500">
                    {list.length} games
                    {times.length > 0 &&
                      ` · ${clock(times[0])}–${clock(times[times.length - 1])}`}
                    {done > 0 && ` · ${done} final`}
                  </span>
                </span>
                {map && (
                  <a
                    href={map}
                    target="_blank"
                    rel="noopener"
                    className="shrink-0 rounded-full bg-scenic-navy px-3 py-1 text-xs font-semibold text-white"
                  >
                    Directions
                  </a>
                )}
                <span className="text-xl text-zinc-400 transition group-open:rotate-90">
                  ›
                </span>
              </summary>
              <GymNote
                note={list.find((g) => g.note?.length)?.note}
                className="mx-3 mb-3"
              />
              <ul className="divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-white/5 dark:border-white/5">
                {list.map((g, j) => {
                  const s = score(g);
                  const isNow = onNow.has(g);
                  return (
                    <GamePeek
                      key={j}
                      g={g}
                      className={`flex items-center gap-3 px-3 py-2 ${isNow ? "bg-red-50 dark:bg-red-500/10" : ""}`}
                    >
                      <span className="w-16 shrink-0">
                        <span
                          className={`block text-sm font-black tabular-nums ${g.final ? "text-zinc-400" : "text-scenic-navy dark:text-sky-300"}`}
                        >
                          {clock(g.starts)}
                        </span>
                        {g.court && g.court !== "Main" && (
                          <span className="block text-[10px] text-zinc-500">
                            {g.court}
                          </span>
                        )}
                      </span>
                      <Teams g={g} rec={rec} />
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        {g.final ? (
                          <span className="rounded-md bg-zinc-900 px-1.5 py-0.5 text-xs font-black text-white tabular-nums dark:bg-white dark:text-zinc-900">
                            {s?.text ?? "FINAL"}
                          </span>
                        ) : isNow ? (
                          <span className="flex items-center gap-1 rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-black text-white">
                            <span className="size-1.5 animate-pulse rounded-full bg-white" />{" "}
                            LIVE
                          </span>
                        ) : null}
                        <GradeTag group={g.group} />
                      </span>
                    </GamePeek>
                  );
                })}
              </ul>
            </MineDetails>
          );
        })}
      </div>
    </section>
  );
}

// The Game Day's (or the latest) finals, for the chips' pick.
export function LiveResults({
  days,
  groups,
  today,
  title,
}: {
  days: PublicDay[];
  groups: PublicGroup[];
  today: string;
  title: string;
}) {
  const shows = useShows();
  const [p] = usePick();
  return (
    <ResultsBoard
      key={p}
      days={days}
      groups={groups}
      today={today}
      only={shows}
      title={title}
    />
  );
}
