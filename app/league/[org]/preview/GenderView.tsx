"use client";

// Preview D's Boys and Girls views (Earl, Dec 7: "make the Schedule, Results & Standings view better").
// - GenderFilter: grade chips (All, 3rd, 4th…) and COMP / REC (only when the gender has both), one for the view, frozen
//   on top while scrolling.
// - GenderSchedule: each Game Day to come as a card (a calendar date block, Next or Today), its games by gym (Directions),
//   each game's time big, both teams with their records (tap a name: its team page), the grade and level.
// - GenderResults: the latest Game Day's finals by grade, the winner bold; earlier Game Days inside.
// - GenderStandings: COMP then REC, a card per grade showing its top 3; open for the whole table (a grade picked: open).
// The visitor's teams are lit (⭐) and their days and grades open.
import { useState, useSyncExternalStore } from "react";
import type { PublicDay, PublicGroup } from "@/lib/public-league";
import { LevelTag } from "../../../ui";
import OpenOnce from "./OpenFirst";
import ResultsBoard from "./ResultsBoard";
import GamePeek from "./GamePeek";
import GymNote from "./GymNote";
import TeamLink from "./TeamLink";
import { MineStar } from "./mine";
import {
  Standings,
  clock,
  dayLabel,
  ranked,
  score,
  tint,
  type TeamPoints,
} from "./parts";

export type Gender = "Boys" | "Girls";
const ofGender = (label: string, gender: Gender) =>
  label.includes(gender) || label.includes("Coed");
// Coed grades (1st Coed) first in Boys and Girls, then the rest in order.
const coedFirst = <T,>(list: T[], label: (x: T) => string) => [
  ...list.filter((x) => label(x).includes("Coed")),
  ...list.filter((x) => !label(x).includes("Coed")),
];

// The filter, one per gender, shared by its sections: "grade|level" ("" for all).
const filters = new Map<Gender, string>();
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
function useFilter(gender: Gender) {
  const raw = useSyncExternalStore(
    subscribe,
    () => filters.get(gender) ?? "|",
    () => "|",
  );
  const [grade, level] = raw.split("|");
  const set = (g: string, l: string) => {
    filters.set(gender, `${g}|${l}`);
    subs.forEach((f) => f());
  };
  return { grade, level, set };
}
const fits = (g: PublicGroup | undefined, grade: string, level: string) =>
  !!g && (!grade || g.grade === grade) && (!level || g.level === level);

export function GenderFilter({
  gender,
  groups,
}: {
  gender: Gender;
  groups: PublicGroup[];
}) {
  const { grade, level, set } = useFilter(gender);
  const mine = coedFirst(
    groups.filter((g) => ofGender(g.label, gender)),
    (g) => g.label,
  );
  const grades = [...new Set(mine.map((g) => g.grade))];
  const coed = new Set(
    mine.filter((g) => g.label.includes("Coed")).map((g) => g.grade),
  );
  const levels = ["COMP", "REC"].filter((l) => mine.some((g) => g.level === l));
  const chip = (on: boolean) =>
    `shrink-0 rounded-full px-3 py-1.5 text-sm font-bold whitespace-nowrap transition ${on ? "bg-amber-400 text-black" : "bg-white/10 text-white/80 hover:bg-white/20"}`;
  // Stays on top while its section scrolls, just under the phone's bar (its height in --arena-bar) or the PC's top.
  return (
    <div className="sticky top-[calc(var(--arena-bar,0px)+var(--asbar,0px)+0.5rem)] z-20 rounded-2xl bg-gradient-to-r from-zinc-900 to-black p-2.5 text-white shadow-lg ring-1 ring-white/10 lg:top-[calc(var(--asbar,0px)+0.5rem)]">
      <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
        <span className="hidden shrink-0 px-1 font-black tracking-tight uppercase italic sm:inline">
          {gender}
        </span>
        <button
          type="button"
          onClick={() => set("", level)}
          className={chip(!grade)}
        >
          All grades
        </button>
        {levels.length > 1 && (
          <>
            <span
              className="mx-0.5 h-6 w-px shrink-0 bg-white/20"
              aria-hidden
            />
            <button
              type="button"
              onClick={() => set(grade, "")}
              className={chip(!level)}
            >
              {levels.join(" + ")}
            </button>
            {levels.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => set(grade, level === l ? "" : l)}
                className={chip(level === l)}
              >
                {l}
              </button>
            ))}
          </>
        )}
      </div>
      <div className="mt-2 flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {grades.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => set(grade === g ? "" : g, level)}
            className={chip(grade === g)}
          >
            {short(g)}
            {coed.has(g) && " Coed"}
          </button>
        ))}
      </div>
    </div>
  );
}

const useGroups = (groups: PublicGroup[]) => {
  const byLabel = new Map(groups.map((g) => [g.label, g]));
  const rec = new Map(
    groups.flatMap((g) => g.teams.map((t) => [t.id, `${t.w}–${t.l}`] as const)),
  );
  return { byLabel, rec };
};
// "5th Grade" → "5th", to save room.
const short = (grade: string) => grade.replace(/ Grade$/, "");
const showing = (grade: string, level: string) =>
  [short(grade), level].filter(Boolean).join(" ") || "all grades";

export function DateBlock({ date }: { date: string }) {
  const d = new Date(`${date}T12:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString("en-US", { timeZone: "UTC", ...o });
  return (
    <span className="grid w-14 shrink-0 overflow-hidden rounded-xl text-center shadow-sm ring-1 ring-zinc-950/10 dark:ring-white/10">
      <span className="bg-red-600 text-[10px] font-bold tracking-widest text-white uppercase">
        {f({ month: "short" })}
      </span>
      <span className="bg-white text-2xl leading-8 font-black text-zinc-900">
        {d.getUTCDate()}
      </span>
      <span className="bg-white pb-0.5 text-[10px] font-semibold text-zinc-500 uppercase">
        {f({ weekday: "short" })}
      </span>
    </span>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-zinc-500 ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
      {text}
    </p>
  );
}

// A game's two teams, each tappable with its record and ⭐ when it's the visitor's.
export function Side({
  id,
  name,
  rec,
  won,
  lost,
}: {
  id: string | null;
  name: string;
  rec?: string;
  won?: boolean;
  lost?: boolean;
}) {
  return (
    <span
      className={`flex min-w-0 items-baseline gap-1.5 ${won ? "font-bold" : lost ? "text-zinc-500" : "font-semibold"}`}
    >
      {won && <span className="text-emerald-600">✓</span>}
      <TeamLink id={id} name={name} className="min-w-0 truncate" />
      <MineStar id={id} />
      {rec && (
        <span className="shrink-0 text-[11px] font-normal text-zinc-500 tabular-nums">
          ({rec})
        </span>
      )}
    </span>
  );
}

// The Game Day's week (Monday first), to keep a week's days together.
const weekOf = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

// The schedule: only the coming week's Game Days (the first opened); Past weeks and Future weeks fold open below it.
// gender "All": the whole League's schedule (the Season view; Earl, Dec 8: the same view as Boys and Girls), no grade filter.
export function GenderSchedule({
  gender,
  days,
  groups,
  today,
}: {
  gender: Gender | "All";
  days: PublicDay[];
  groups: PublicGroup[];
  today: string;
}) {
  const { grade, level } = useFilter(gender === "All" ? "Boys" : gender);
  const sex = gender === "All" ? undefined : gender;
  const { byLabel, rec } = useGroups(groups);
  const list = days
    .map((d) => ({
      date: d.date,
      games: d.games.filter(
        (g) =>
          !sex ||
          (ofGender(g.group, sex) && fits(byLabel.get(g.group), grade, level)),
      ),
    }))
    .filter((d) => d.games.length);
  const first = list.find((d) => d.date >= today);
  const wk = first ? weekOf(first.date) : null;
  const now = wk ? list.filter((d) => weekOf(d.date) === wk) : [];
  const future = wk ? list.filter((d) => weekOf(d.date) > wk) : [];
  const past = list.filter((d) => !wk || weekOf(d.date) < wk); // oldest first, so they read up to this week
  const [showPast, setShowPast] = useState(false);
  const k = `${grade}${level}`;
  // Every Game Day starts collapsed (Earl, Dec 8: Boys and Girls alike); the first is marked Next or Today.
  const day = (d: (typeof list)[number], lead: boolean, gone = false) => {
    const gyms = [...new Set(d.games.map((g) => g.gym ?? "Gym TBD"))];
    const finals = d.games.filter((g) => g.final).length;
    return (
      <details
        key={`${d.date}${k}`}
        className={`group overflow-hidden rounded-2xl shadow-sm ring-1 ring-zinc-950/5 dark:ring-white/10 ${gone ? "bg-zinc-100 dark:bg-white/[0.03]" : "bg-white dark:bg-zinc-950"}`}
      >
        <summary
          className={`flex cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden ${gone ? "opacity-55 grayscale group-open:opacity-100 group-open:grayscale-0" : ""}`}
        >
          <DateBlock date={d.date} />
          <span className="min-w-0 flex-1">
            {lead && (
              <span className="mb-0.5 inline-block rounded-full bg-red-600 px-2 text-[10px] font-bold tracking-widest text-white uppercase">
                {d.date === today ? "Today" : "Next"}
              </span>
            )}
            <span className="block font-bold">{dayLabel(d.date, true)}</span>
            <span className="block text-xs text-zinc-500">
              {d.games.length} games · {gyms.length}{" "}
              {gyms.length === 1 ? "gym" : "gyms"}
              {finals > 0 &&
                ` · ${finals === d.games.length ? "all" : finals} final`}
            </span>
          </span>
          <span className="text-xl text-zinc-400 transition group-open:rotate-90">
            ›
          </span>
        </summary>

        <div className="space-y-3 border-t border-zinc-100 p-3 dark:border-white/5">
          {gyms.map((gym) => {
            const games = d.games.filter((g) => (g.gym ?? "Gym TBD") === gym);
            const map = games.find((g) => g.map)?.map;
            return (
              <div key={gym}>
                <div className="mb-1 flex items-center justify-between gap-2 px-1">
                  <span className="truncate text-sm font-extrabold">
                    📍 {gym}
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
                </div>
                {d.date >= today && (
                  <GymNote
                    note={games.find((g) => g.note?.length)?.note}
                    className="mx-1 mb-1.5"
                  />
                )}
                <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl ring-1 ring-zinc-950/5 dark:divide-white/5 dark:ring-white/10">
                  {games.map((g, j) => {
                    const s = score(g);
                    return (
                      <GamePeek
                        key={j}
                        g={g}
                        className="flex items-center gap-3 px-3 py-2"
                      >
                        <span
                          className={`w-1 self-stretch rounded-full ${tint(g.group).bar}`}
                          aria-hidden
                        />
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
                        <span className="min-w-0 flex-1 text-sm">
                          <Side
                            id={g.homeId}
                            name={g.home}
                            rec={g.homeId ? rec.get(g.homeId) : undefined}
                          />
                          <span className="flex items-baseline gap-1 text-zinc-600 dark:text-zinc-300">
                            <span className="text-[11px] text-zinc-400">
                              vs
                            </span>
                            <Side
                              id={g.awayId}
                              name={g.away}
                              rec={g.awayId ? rec.get(g.awayId) : undefined}
                            />
                          </span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          {g.final && (
                            <span className="rounded-md bg-zinc-900 px-1.5 py-0.5 text-xs font-black text-white tabular-nums dark:bg-white dark:text-zinc-900">
                              {s?.text ?? "FINAL"}
                            </span>
                          )}
                          <GradeTag group={g.group} gender={sex} />
                        </span>
                      </GamePeek>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </details>
    );
  };
  const fold = (label: string, list: typeof past) =>
    list.length > 0 && (
      <details key={`${label}${k}`} className="group/w">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-2xl bg-zinc-100 px-4 py-3 text-sm font-bold text-zinc-700 [&::-webkit-details-marker]:hidden dark:bg-white/5 dark:text-zinc-200">
          <span>
            {label}{" "}
            <span className="font-medium text-zinc-500">
              · {list.length} Game {list.length === 1 ? "Day" : "Days"}
            </span>
          </span>
          <span className="text-xl text-zinc-400 transition group-open/w:rotate-90">
            ›
          </span>
        </summary>
        <div className="mt-2 space-y-3">{list.map((d) => day(d, false))}</div>
      </details>
    );
  const bar = (label: string, n: number) => (
    <button
      type="button"
      aria-expanded={showPast}
      onClick={() => {
        setShowPast(!showPast);
      }}
      className="flex w-full items-center justify-between gap-2 rounded-2xl bg-zinc-100 px-4 py-3 text-left text-sm font-bold text-zinc-700 dark:bg-white/5 dark:text-zinc-200"
    >
      <span>
        {label}{" "}
        <span className="font-medium text-zinc-500">
          · {n} Game {n === 1 ? "Day" : "Days"}
        </span>
      </span>
      <span
        className={`text-xl text-zinc-400 transition ${showPast ? "rotate-90" : ""}`}
      >
        ›
      </span>
    </button>
  );
  return (
    <section>
      <Title
        emoji="📅"
        title={sex ? `${sex} Schedule` : "League Schedule"}
        note={sex ? showing(grade, level) : "All grades"}
      />
      <div className="space-y-3">
        {/* Past weeks: a bar above this week; opened, the past Game Days show under it, grayed (each one still opens). */}
        {past.length > 0 &&
          bar(showPast ? "⏪ Hide past weeks" : "⏪ Past weeks", past.length)}
        {showPast && past.map((d) => day(d, false, true))}
        {now.length ? (
          now.map((d, i) => day(d, i === 0))
        ) : (
          <Empty text="No games to come yet: the next schedule is coming soon." />
        )}
        {fold("⏩ Future weeks", future)}
      </div>
    </section>
  );
}

export function GenderResults({
  gender,
  days,
  groups,
  today,
}: {
  gender: Gender;
  days: PublicDay[];
  groups: PublicGroup[];
  today: string;
}) {
  const { grade, level } = useFilter(gender);
  const { byLabel } = useGroups(groups);
  return (
    <ResultsBoard
      key={`${grade}|${level}`}
      days={days}
      groups={groups}
      today={today}
      coedFirst
      title={`Results · ${showing(grade, level)}`}
      only={(g) =>
        ofGender(g.group, gender) && fits(byLabel.get(g.group), grade, level)
      }
    />
  );
}

export function GenderStandings({
  gender,
  groups,
  org,
  points,
}: {
  gender: Gender;
  groups: PublicGroup[];
  org: string;
  points: TeamPoints;
}) {
  const { grade, level } = useFilter(gender);
  const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const mine = coedFirst(
    groups.filter((g) => ofGender(g.label, gender) && fits(g, grade, level)),
    (g) => g.label,
  );
  const levels = ["COMP", "REC"].filter((l) => mine.some((g) => g.level === l));
  return (
    <section>
      <Title
        emoji="📊"
        title={`${gender} Standings`}
        note={showing(grade, level)}
      />
      {!levels.length && <Empty text="No grades match." />}
      <div className="space-y-4">
        {levels.map((l) => (
          // COMP and REC: a card each that opens to its grades (open when it holds the visitor's team, a grade is picked
          // or it's the only one).
          <details key={`${l}${grade}${level}`} className="group/l">
            <summary
              className={`flex cursor-pointer list-none items-center justify-between rounded-xl px-3 py-3 text-white shadow-sm [&::-webkit-details-marker]:hidden ${l === "COMP" ? "bg-gradient-to-r from-amber-500 to-orange-600" : "bg-gradient-to-r from-teal-600 to-cyan-700"}`}
            >
              <span className="font-black tracking-tight uppercase italic">
                {l === "COMP" ? "🏆 Competitive" : "🏀 Recreational"}
              </span>
              <span className="flex items-center gap-2 text-xs font-semibold opacity-90">
                {mine.filter((g) => g.level === l).length} grades
                <span className="text-lg leading-none transition group-open/l:rotate-90">
                  ›
                </span>
              </span>
            </summary>
            {grade && <OpenOnce />}
            <div className="mt-2 space-y-2">
              {mine
                .filter((g) => g.level === l)
                .map((g) => {
                  const top = ranked(g.teams).slice(0, 3);
                  return (
                    <details
                      key={`${g.label}${grade}`}
                      id={`grade-${slug(g.label)}`}
                      className="group scroll-mt-28 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 lg:scroll-mt-4 dark:bg-zinc-950 dark:ring-white/10"
                    >
                      <summary
                        className={`block cursor-pointer list-none px-3 py-2.5 [&::-webkit-details-marker]:hidden ${tint(g.label).soft}`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-extrabold">
                            {short(g.grade)}
                            {g.label.includes("Coed") && " Coed"}
                          </span>
                          <span className="text-xs text-zinc-500">
                            {g.teams.length} teams{" "}
                            <span className="inline-block transition group-open:rotate-90">
                              ›
                            </span>
                          </span>
                        </span>
                        <span className="mt-1.5 block space-y-0.5 text-sm group-open:hidden">
                          {top.map((t, i) => (
                            <span
                              key={t.id}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span className="w-4 shrink-0 text-xs text-zinc-500">
                                  {["🥇", "🥈", "🥉"][i]}
                                </span>
                                <TeamLink
                                  id={t.id}
                                  name={t.name}
                                  className={`truncate ${i === 0 ? "font-bold" : ""}`}
                                />
                                <MineStar id={t.id} />
                              </span>
                              <span className="shrink-0 font-semibold tabular-nums">
                                {t.w}–{t.l}
                              </span>
                            </span>
                          ))}
                        </span>
                      </summary>
                      {grade && <OpenOnce />}
                      <div className="px-3 pb-3">
                        <Standings group={g} follow={org} points={points} />
                      </div>
                    </details>
                  );
                })}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

function Title({
  emoji,
  title,
  note,
}: {
  emoji: string;
  title: string;
  note: string;
}) {
  return (
    <h3 className="mb-3 flex items-baseline gap-2 px-1">
      <span aria-hidden>{emoji}</span>
      <span className="text-xl font-black tracking-tight">{title}</span>
      <span className="text-sm text-zinc-500 capitalize">{note}</span>
    </h3>
  );
}

// "5th" and its level, tinted.
export function GradeTag({
  group,
  gender,
}: {
  group: string;
  gender?: Gender;
}) {
  const lv = / (REC|COMP)$/.exec(group)?.[1];
  return (
    <span className="flex shrink-0 items-center gap-1">
      <span
        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${tint(group).chip}`}
      >
        {group
          .replace(/ (REC|COMP)$/, "")
          .replace(gender ? ` ${gender}` : /$^/, "")}
      </span>
      {lv && <LevelTag level={lv} />}
    </span>
  );
}
