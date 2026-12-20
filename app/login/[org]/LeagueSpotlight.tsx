"use client";

// The public page's spotlight (Earl, Dec 20; lib/league-standouts.ts): what the device follows decides what shows first.
// 🏆 Live standings: one full-width board; header tabs pick COMP or REC, a tab per grade under them (the grades of the teams
// on My teams first, ★: the person's own when logged in and every team starred ☆ on this device; their team glows), then
// the grade's table. It moves through the grades every few seconds (a bar fills under the grade's tab), pauses when
// someone taps, swipes or points at it, and never moves for anyone who asks for less motion.
// ⭐ League leaders: each division's best offense and best defense as tiles with big numbers, the followed teams'
// divisions first; the rest one tap away. A device following nothing starts with the League's first grade.
// Two views: a phone's (one grade at a time, under My teams) and a PC's (1024px and wider: two or three grades side by
// side across the wide right side, leaders in columns). The page places both; only the one for the screen shows and loads.
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import type { PublicGroup } from "@/lib/public-league";
import type {
  DivisionStandouts,
  Standout,
  TeamResult,
  TeamTotals,
} from "@/lib/league-standouts";
import { loadSpotlight } from "../../league/actions";
import { useAllFollowed, useFollowed } from "../../FollowTeams";
import { LevelTag, genderOf } from "../../ui";

const WIDE = "(min-width: 1024px)"; // Tailwind's lg, where the page goes two columns
const TURN_MS = 6000; // how long a grade shows before the next

function useMedia(q: string): boolean | null {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(q);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(q).matches,
    () => null,
  );
}

type League = {
  id: string;
  name: string;
  groups: PublicGroup[];
  mine: string[];
  standouts: DivisionStandouts[];
  totals: Record<string, TeamTotals>;
  results: Record<string, TeamResult[]>;
};
type Slide = {
  key: string;
  league: string;
  group: PublicGroup;
  yours: boolean;
};

const stripe = (g: string | null) =>
  g === "Boys"
    ? "from-blue-500 to-sky-400"
    : g === "Girls"
      ? "from-pink-500 to-rose-400"
      : g === "Coed"
        ? "from-emerald-500 to-teal-400"
        : "from-zinc-500 to-zinc-400";
const MEDAL = ["🥇", "🥈", "🥉"];
const LEVELS = ["COMP", "REC"];
const GENDERS = ["Boys", "Girls", "Coed"];
// A My teams card asks the board to open a team's grade (its 🏆): the event's detail is the team's id.
export const SHOW_STANDINGS = "show-standings";

export default function LeagueSpotlight({
  org,
  leagues,
  mine = [],
  everyOrg = false,
  wide = false,
}: {
  org: string;
  leagues: { id: string; org: string; name: string }[];
  mine?: string[];
  everyOrg?: boolean;
  wide?: boolean; // the PC view (shown only on a wide screen); else the phone's (only on a narrow one)
}) {
  const here = useFollowed(org);
  const all = useAllFollowed(everyOrg);
  const followed = useMemo(
    () => [...new Set([...mine, ...here, ...all])],
    [mine, here, all],
  );
  const [data, setData] = useState<League[] | null>(null);
  const [, start] = useTransition();
  const key = followed.join(",");
  const which = JSON.stringify(leagues.map((l) => ({ id: l.id, org: l.org })));
  const isWide = useMedia(WIDE);
  const show = isWide !== null && isWide === wide;
  // What's picked (Earl, Dec 20): COMP or REC, Boys or Girls (or Coed), and the grade. Null: their first team's, else the
  // first. Tapping anything stops the board turning by itself.
  const [picked, setPicked] = useState<{
    level: string | null;
    gender: string | null;
    slide: string | null;
  }>({ level: null, gender: null, slide: null });
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!show) return;
    start(async () => {
      const r = await loadSpotlight(
        JSON.parse(which),
        key ? key.split(",") : [],
      ).catch(() => null);
      if (r?.ok) setData(r.leagues);
    });
  }, [which, key, show]);

  // 🏆 on a My teams card (app/FollowTeams.tsx): open that team's grade here and scroll to the board.
  useEffect(() => {
    if (!show || !data) return;
    const open = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      for (const l of data)
        for (const g of l.groups)
          if (g.teams.some((t) => t.id === id)) {
            setTouched(true);
            setPicked({
              level: g.level,
              gender: genderOf(g.label) ?? "Coed",
              slide: `${l.id}|${g.label}`,
            });
            requestAnimationFrame(() =>
              document
                .getElementById("live-standings")
                ?.scrollIntoView({ behavior: "smooth", block: "start" }),
            );
            return;
          }
    };
    window.addEventListener(SHOW_STANDINGS, open);
    return () => window.removeEventListener(SHOW_STANDINGS, open);
  }, [show, data]);

  if (!show || !data?.length) return null;
  const many = data.length > 1;
  const mineSet = new Set(followed);
  // Every grade in the League's order (youngest first; Earl, Dec 20), the device's teams' grades marked.
  const every: Slide[] = data
    .flatMap((l) =>
      l.groups.map((g) => ({
        key: `${l.id}|${g.label}`,
        league: l.name,
        group: g,
        yours: l.mine.includes(g.label),
      })),
    )
    .filter((s) => s.group.teams.length > 0);
  const totals = Object.assign({}, ...data.map((l) => l.totals)) as Record<
    string,
    TeamTotals
  >;
  const results = Object.assign({}, ...data.map((l) => l.results)) as Record<
    string,
    TeamResult[]
  >;
  const genderOfSlide = (x: Slide) => genderOf(x.group.label) ?? "Coed";
  // Level, then Boys / Girls / Coed, then the grade: each picked, else their first team's, else the first there is.
  const levels = LEVELS.filter((lv) => every.some((x) => x.group.level === lv));
  const firstYours = every.find((x) => x.yours);
  const level =
    picked.level && levels.includes(picked.level)
      ? picked.level
      : (firstYours?.group.level ?? levels[0]);
  const atLevel = every.filter((x) => x.group.level === level);
  const genders = GENDERS.filter((gx) =>
    atLevel.some((x) => genderOfSlide(x) === gx),
  );
  const yoursHere = atLevel.find((x) => x.yours);
  const gender =
    picked.gender && genders.includes(picked.gender)
      ? picked.gender
      : yoursHere
        ? genderOfSlide(yoursHere)
        : genders[0];
  const slides = atLevel.filter((x) => genderOfSlide(x) === gender);
  // The grade picked, else their team's grade here, else the first.
  const pickedAt = slides.findIndex((x) => x.key === picked.slide);
  const at =
    pickedAt >= 0
      ? pickedAt
      : Math.max(
          0,
          slides.findIndex((x) => x.yours),
        );
  const leaders = data.map((l) => ({
    ...l,
    standouts: l.standouts.filter(
      (d) => d.level === level && (genderOf(d.division) ?? "Coed") === gender,
    ),
  }));
  const has = (lv: string, gx?: string) =>
    every.some(
      (x) =>
        x.yours && x.group.level === lv && (!gx || genderOfSlide(x) === gx),
    );
  // ★ Your teams: each followed team, a tap away from its grade.
  const yourTeams = every
    .filter((x) => x.yours)
    .flatMap((x) =>
      x.group.teams
        .filter((t) => mineSet.has(t.id))
        .map((t) => ({ id: t.id, name: t.name, slide: x })),
    );
  const go = (x: Slide) => {
    setTouched(true);
    setPicked({ level: x.group.level, gender: genderOfSlide(x), slide: x.key });
  };
  return (
    <div className={wide ? "space-y-6" : "mt-4 space-y-6"}>
      {slides.length > 0 && (
        <Board
          slides={slides}
          at={at}
          onAt={(i, byHand) => {
            if (byHand) setTouched(true);
            setPicked({ level, gender, slide: slides[i]?.key ?? null });
          }}
          turning={!touched}
          onStop={() => setTouched(true)}
          head={
            <>
              {yourTeams.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto px-4 pt-3 [scrollbar-width:none] sm:px-5 [&::-webkit-scrollbar]:hidden">
                  <span className="shrink-0 text-[11px] font-bold tracking-wide text-amber-300 uppercase">
                    ★ Your teams
                  </span>
                  {yourTeams.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => go(t.slide)}
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition ${
                        slides[at]?.key === t.slide.key
                          ? "bg-amber-400 text-zinc-900"
                          : "bg-amber-400/15 text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-400/25"
                      }`}
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
              )}
              {/* COMP or REC, then Boys or Girls: two switches side by side (stacked on a narrow phone). */}
              <div className="grid gap-2 px-4 pt-3 sm:grid-cols-2 sm:px-5">
                <Switch
                  label="Level"
                  options={levels.map((lv) => ({
                    key: lv,
                    text: lv,
                    star: has(lv),
                  }))}
                  value={level}
                  onPick={(lv) => (
                    setTouched(true),
                    setPicked({ level: lv, gender: null, slide: null })
                  )}
                />
                <Switch
                  label="Boys or Girls"
                  options={genders.map((gx) => ({
                    key: gx,
                    text: gx,
                    star: has(level, gx),
                    tint: gx,
                  }))}
                  value={gender}
                  onPick={(gx) => (
                    setTouched(true),
                    setPicked({ level, gender: gx, slide: null })
                  )}
                />
              </div>
            </>
          }
          mine={mineSet}
          totals={totals}
          results={results}
          many={many}
          wide={wide}
        />
      )}
      {leaders.some((l) => l.standouts.length) && (
        <Leaders
          key={`leaders-${level}-${gender}`}
          data={leaders}
          mine={mineSet}
          many={many}
          wide={wide}
        />
      )}
    </div>
  );
}

// A two- or three-way switch (COMP | REC, Boys | Girls): the picked one filled (Boys blue, Girls pink), ★ where their
// teams are.
function Switch({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: { key: string; text: string; star: boolean; tint?: string }[];
  value: string;
  onPick: (k: string) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex gap-1 rounded-2xl bg-white/[0.07] p-1"
    >
      {options.map((o) => {
        const on = o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onPick(o.key)}
            className={`flex-1 rounded-xl px-3 py-2 text-sm font-black tracking-wide transition ${
              on
                ? o.tint
                  ? `bg-gradient-to-r text-white shadow ${stripe(o.tint)}`
                  : "bg-white text-zinc-900 shadow"
                : "text-white/55 hover:bg-white/10 hover:text-white"
            }`}
          >
            {o.text}
            {o.star && (
              <span
                className={
                  on && !o.tint ? "ml-1 text-amber-500" : "ml-1 text-amber-300"
                }
              >
                ★
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// 🏆 Live standings (Earl, Dec 20): one full-width board. At its top their teams (a tap opens each one's grade), the level
// and Boys / Girls switches, then a tab for each grade and the grade's table across the whole width. Until someone taps
// anything it turns through the grades by itself (a bar fills under the grade's tab); after that it stays where they put
// it. ‹ › at the bottom (and a swipe across the table) step through the grades.

function Board({
  slides,
  at,
  onAt,
  turning,
  onStop,
  head,
  mine,
  totals,
  results,
  many,
  wide,
}: {
  slides: Slide[];
  at: number;
  onAt: (i: number, byHand: boolean) => void;
  turning: boolean;
  onStop: () => void;
  head: ReactNode;
  mine: Set<string>;
  totals: Record<string, TeamTotals>;
  results: Record<string, TeamResult[]>;
  many: boolean;
  wide: boolean;
}) {
  const tabs = useRef<HTMLDivElement>(null);
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const moving = turning && still === false && slides.length > 1;

  // Turn to the next grade every few seconds (only until someone taps), back to the first after the last.
  useEffect(() => {
    if (!moving) return;
    const t = setTimeout(() => onAt((at + 1) % slides.length, false), TURN_MS);
    return () => clearTimeout(t);
  }, [moving, at, slides.length, onAt]);
  // Keep the grade's tab in view (scrolling only the tab row, never the page).
  useEffect(() => {
    const row = tabs.current;
    const tab = row?.children[at] as HTMLElement | undefined;
    if (!row || !tab) return;
    const left = tab.offsetLeft - row.offsetLeft;
    if (
      left < row.scrollLeft ||
      left + tab.offsetWidth > row.scrollLeft + row.clientWidth
    )
      row.scrollTo({ left: Math.max(0, left - 16), behavior: "smooth" });
  }, [at]);

  const touch = useRef<number | null>(null);
  // How the table is sorted (kept from grade to grade): a column and which way. Standings order to start.
  const [sort, setSort] = useState<Sort>({ by: "place", up: true });
  const s = slides[Math.min(at, slides.length - 1)];
  const g = s.group;
  const gender = genderOf(g.label);
  const prev = slides[(at - 1 + slides.length) % slides.length];
  const next = slides[(at + 1) % slides.length];
  const step = (i: number) => onAt((i + slides.length) % slides.length, true);
  const short = (x: Slide) => x.group.grade.replace(" Grade", "");
  return (
    <section
      id="live-standings"
      className="scroll-mt-4 space-y-2"
      onMouseEnter={onStop}
    >
      <h2 className="flex items-center gap-2 px-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
        <span className="relative flex size-2">
          <span
            className={`absolute inline-flex size-full rounded-full bg-emerald-400 opacity-75 ${moving ? "animate-ping" : ""}`}
          />
          <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
        </span>
        Live standings
      </h2>
      <div className="overflow-hidden rounded-3xl bg-gradient-to-br from-zinc-900 via-zinc-900 to-zinc-800 text-white shadow-lg ring-1 ring-white/10">
        {head}
        {/* A tab for each grade: theirs first (★). */}
        <div
          ref={tabs}
          role="tablist"
          aria-label="Grade"
          className="flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none] sm:px-5 [&::-webkit-scrollbar]:hidden"
        >
          {slides.map((x, i) => {
            const on = i === at;
            return (
              <button
                key={x.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => step(i)}
                className={`relative shrink-0 overflow-hidden rounded-full px-4 py-1.5 text-sm font-bold whitespace-nowrap transition ${
                  on
                    ? "bg-white text-zinc-900 shadow"
                    : x.yours
                      ? "bg-amber-400/15 text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-400/25"
                      : "bg-white/[0.07] text-white/70 hover:bg-white/15"
                }`}
              >
                {x.yours && "★ "}
                {short(x)}
                {many ? ` · ${x.league}` : ""}
                {on && moving && (
                  <span
                    className="absolute bottom-0 left-0 h-0.5 bg-zinc-900/60 spotlight-fill"
                    style={{ ["--spotlight-ms" as string]: `${TURN_MS}ms` }}
                  />
                )}
              </button>
            );
          })}
        </div>
        <div className={`h-1 bg-gradient-to-r ${stripe(gender)}`} />
        <div
          key={s.key}
          className="animate-[spotlight-in_0.35s_ease-out]"
          onTouchStart={(e) => {
            onStop();
            touch.current = e.touches[0].clientX;
          }}
          onTouchEnd={(e) => {
            const from = touch.current;
            touch.current = null;
            if (from === null) return;
            const dx = e.changedTouches[0].clientX - from;
            if (Math.abs(dx) > 50) step(dx < 0 ? at + 1 : at - 1);
          }}
        >
          <div className="flex items-end justify-between gap-2 px-4 pt-4 sm:px-5">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-xl font-black leading-tight sm:text-2xl">
                {g.grade} {gender}{" "}
                <LevelTag
                  level={g.level}
                  className="!bg-white !text-zinc-900"
                />
              </p>
              <p className="truncate text-xs text-white/55">
                {g.division}
                {many ? ` · ${s.league}` : ""} · {g.teams.length} teams
              </p>
            </div>
            {s.yours && (
              <span className="shrink-0 rounded-full bg-amber-400 px-2.5 py-1 text-xs font-bold text-zinc-900">
                ★ Your team
              </span>
            )}
          </div>
          <Table
            group={g}
            mine={mine}
            totals={totals}
            results={results}
            wide={wide}
            sort={sort}
            onSort={(by) => (
              onStop(),
              setSort((x) =>
                x.by === by ? { by, up: !x.up } : { by, up: ASC_FIRST.has(by) },
              )
            )}
          />
        </div>
        {/* Step through the grades. */}
        {slides.length > 1 && (
          <div className="flex items-center justify-between gap-2 border-t border-white/10 px-2 py-1.5">
            <button
              type="button"
              onClick={() => step(at - 1)}
              className="rounded-full px-3 py-1.5 text-sm font-semibold text-white/70 hover:bg-white/10 hover:text-white"
            >
              ‹ {short(prev)}
            </button>
            <span className="text-[11px] text-white/40">
              {at + 1} of {slides.length}
              {moving ? " · turning" : ""}
            </span>
            <button
              type="button"
              onClick={() => step(at + 1)}
              className="rounded-full px-3 py-1.5 text-sm font-semibold text-white/70 hover:bg-white/10 hover:text-white"
            >
              {short(next)} ›
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

// One grade's table across the whole width: medals for the top three, W–L, PI and opponents' PI, their teams glowing.
// Wide (a PC): also points scored and allowed a game.
type SortKey =
  "place" | "name" | "w" | "l" | "pct" | "pts" | "allowed" | "pi" | "opp";
type Sort = { by: SortKey; up: boolean };
const ASC_FIRST = new Set<SortKey>(["place", "name", "l", "allowed"]); // the first tap sorts these lowest first

// A team's results, opened under its row: each game's date, W or L, the score and the opponent.
function Results({ list }: { list: TeamResult[] }) {
  if (!list.length)
    return <p className="mt-2 ml-8 text-xs text-white/50">No results yet.</p>;
  const day = (d: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  return (
    <ul className="mt-2 mb-1 ml-6 space-y-1 border-l-2 border-white/10 pl-3 animate-[spotlight-in_0.25s_ease-out]">
      {list.map((r, i) => (
        <li key={i} className="flex items-baseline gap-2 text-xs">
          <span className="w-[5.5rem] shrink-0 text-white/45">
            {day(r.date)}
          </span>
          <span
            className={`w-4 shrink-0 font-black ${r.won ? "text-emerald-300" : "text-rose-300"}`}
          >
            {r.won ? "W" : "L"}
          </span>
          <span className="w-12 shrink-0 font-semibold tabular-nums text-white/90">
            {r.forfeit ? "Forfeit" : `${r.us}–${r.them}`}
          </span>
          <span className="min-w-0 truncate text-white/70">
            vs {r.opponent}
          </span>
        </li>
      ))}
    </ul>
  );
}

// A column title that sorts the table by it (▲ / ▼ on the one in use).
function Head({
  by,
  sort,
  onSort,
  children,
  align = "text-right",
  title,
}: {
  by: SortKey;
  sort: Sort;
  onSort: (by: SortKey) => void;
  children: ReactNode;
  align?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onSort(by)}
      title={title ? `${title} · tap to sort` : "Tap to sort"}
      className={`${align} font-semibold tracking-wide uppercase transition hover:text-white ${sort.by === by ? "text-amber-300" : ""}`}
    >
      {children}
      {sort.by === by && <span aria-hidden>{sort.up ? " ▲" : " ▼"}</span>}
    </button>
  );
}

function Table({
  group,
  mine,
  totals,
  results,
  wide,
  sort,
  onSort,
}: {
  group: PublicGroup;
  mine: Set<string>;
  totals: Record<string, TeamTotals>;
  results: Record<string, TeamResult[]>;
  wide: boolean;
  sort: Sort;
  onSort: (by: SortKey) => void;
}) {
  // Earl, Dec 20: Win % and each team's opponents' PI (how strong a schedule it has had); tap any column to sort by it;
  // tap a team for its results.
  const [open, setOpen] = useState<string | null>(null);
  const cols = wide
    ? "grid-cols-[2rem_minmax(0,1fr)_2.25rem_2.25rem_3.5rem_3.5rem_3.75rem_3.25rem_3.75rem]"
    : "grid-cols-[1.5rem_minmax(0,1fr)_2.5rem_2.5rem_2.25rem_2.75rem]";
  const rows = group.teams.map((t, i) => {
    const tt = totals[t.id];
    const games = t.w + t.l;
    const per = (n: number | undefined) =>
      tt?.games ? Math.round(((n ?? 0) / tt.games) * 10) / 10 : null;
    return {
      t,
      place: i + 1,
      games,
      pct: games ? Math.round((t.w / games) * 100) : null,
      pts: per(tt?.scored),
      allowed: per(tt?.allowed),
      opp: tt?.oppPi ?? null,
    };
  });
  type Row = (typeof rows)[number];
  const value = (r: Row): number | string | null =>
    sort.by === "place"
      ? r.place
      : sort.by === "name"
        ? r.t.name.toLowerCase()
        : sort.by === "w"
          ? r.t.w
          : sort.by === "l"
            ? r.t.l
            : sort.by === "pi"
              ? r.t.pi
              : r[sort.by];
  const sorted = [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === null || y === null)
      return x === y ? a.place - b.place : x === null ? 1 : -1; // no games yet: last
    const c =
      typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
    return (sort.up ? c : -c) || a.place - b.place;
  });
  return (
    <div className="px-2 pt-2 pb-3 sm:px-3">
      <div
        className={`grid ${cols} items-center gap-x-2 px-2 pb-1 text-[11px] text-white/45`}
      >
        <Head
          sort={sort}
          onSort={onSort}
          by="place"
          align="text-center"
          title="Place in the standings"
        >
          #
        </Head>
        <Head sort={sort} onSort={onSort} by="name" align="text-left">
          Team
        </Head>
        <Head
          sort={sort}
          onSort={onSort}
          by="w"
          align="text-center"
          title="Wins"
        >
          W
        </Head>
        <Head
          sort={sort}
          onSort={onSort}
          by="l"
          align="text-center"
          title="Losses"
        >
          L
        </Head>
        <Head sort={sort} onSort={onSort} by="pct" title="Winning percentage">
          Win%
        </Head>
        {wide && (
          <>
            <Head
              sort={sort}
              onSort={onSort}
              by="pts"
              title="Points scored a game"
            >
              Pts
            </Head>
            <Head
              sort={sort}
              onSort={onSort}
              by="allowed"
              title="Points allowed a game"
            >
              Allowed
            </Head>
          </>
        )}
        <Head sort={sort} onSort={onSort} by="pi" title="Power Index (0–1000)">
          PI
        </Head>
        {wide && (
          <Head
            sort={sort}
            onSort={onSort}
            by="opp"
            title="The average Power Index of the teams it has played"
          >
            Opp PI
          </Head>
        )}
      </div>
      <ol className="space-y-1">
        {sorted.map(({ t, place, games, pct, pts, allowed, opp }) => {
          const me = mine.has(t.id);
          const top = place <= 3 && games > 0;
          // Opponents' PI: tougher (higher) in orange, easier in sky.
          const oppTone =
            opp === null
              ? "text-white/40"
              : opp >= 525
                ? "text-orange-300"
                : opp <= 475
                  ? "text-sky-300"
                  : "text-white/75";
          const oppCell = (
            <span className={`text-right tabular-nums ${oppTone}`}>
              {opp ?? "–"}
            </span>
          );
          return (
            <li
              key={t.id}
              className={`rounded-xl px-2 py-2 ${me ? "spotlight-glow bg-amber-400/15" : top ? "bg-white/[0.06]" : ""}`}
            >
              <button
                type="button"
                aria-expanded={open === t.id}
                onClick={() => setOpen((x) => (x === t.id ? null : t.id))}
                className={`grid w-full ${cols} items-center gap-x-2 text-left text-sm`}
              >
                <span className="text-center">
                  {top ? (
                    MEDAL[place - 1]
                  ) : (
                    <span className="text-xs text-white/50">{place}</span>
                  )}
                </span>
                <span
                  className={`min-w-0 truncate ${me ? "font-bold text-amber-200" : top ? "font-semibold" : ""}`}
                >
                  <span
                    aria-hidden
                    className={`mr-1 inline-block text-xs text-white/40 transition ${open === t.id ? "rotate-90" : ""}`}
                  >
                    ›
                  </span>
                  {me && "★ "}
                  {t.name}{" "}
                  <span className="font-normal text-white/45">{t.tag}</span>
                </span>
                <span className="text-center font-bold text-emerald-300 tabular-nums">
                  {t.w}
                </span>
                <span className="text-center font-bold text-rose-300 tabular-nums">
                  {t.l}
                </span>
                <span className="text-right text-white/80 tabular-nums">
                  {pct === null ? "–" : `${pct}%`}
                </span>
                {wide && (
                  <>
                    <span className="text-right text-white/80 tabular-nums">
                      {pts ?? "–"}
                    </span>
                    <span className="text-right text-white/80 tabular-nums">
                      {allowed ?? "–"}
                    </span>
                  </>
                )}
                <span className="text-right font-semibold tabular-nums">
                  {t.pi}
                </span>
                {wide && oppCell}
              </button>
              {/* A phone: Opp PI under the numbers, to keep the row readable. */}
              {!wide && (
                <p className="mt-0.5 pl-[2rem] text-[11px] text-white/45">
                  Opp PI {oppCell}
                  {pts !== null && (
                    <>
                      {" "}
                      · {pts} pts, {allowed} allowed a game
                    </>
                  )}
                </p>
              )}
              {open === t.id && <Results list={results[t.id] ?? []} />}
            </li>
          );
        })}
      </ol>
      <p className="px-2 pt-2 text-[11px] text-white/40">
        Tap a column to sort. PI: Power Index (0–1000). Opp PI: the average PI
        of the teams it has played;{" "}
        <span className="text-orange-300">orange</span> a tough schedule,{" "}
        <span className="text-sky-300">blue</span> an easier one.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// ⭐ League leaders: big-number tiles.

function Leaders({
  data,
  mine,
  many,
  wide,
}: {
  data: League[];
  mine: Set<string>;
  many: boolean;
  wide: boolean;
}) {
  const [more, setMore] = useState(false);
  const tiles = data.flatMap((l) =>
    l.standouts.map((d) => ({
      league: l.name,
      d,
      yours: d.teamIds.some((id) => mine.has(id)),
    })),
  );
  const yours = tiles.filter((t) => t.yours);
  const rest = tiles.filter((t) => !t.yours);
  // Following nothing: the first few divisions show, the rest one tap away. Following: theirs, then the rest on a tap.
  const first = yours.length ? yours : rest.slice(0, wide ? 6 : 3);
  const hidden = yours.length ? rest : rest.slice(wide ? 6 : 3);
  const shown = more ? [...first, ...hidden] : first;
  return (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
          ⭐ League leaders
        </h2>
        <p className="mt-0.5 text-xs text-zinc-500">
          Each division&apos;s best offense and defense, points a game (2+
          scored games; forfeits left out).
        </p>
      </div>
      <div
        className={`grid gap-3 ${wide ? "md:grid-cols-2 2xl:grid-cols-3" : ""}`}
      >
        {shown.map(({ league, d, yours: y }) => (
          <article
            key={`${league}|${d.key}`}
            className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-white/10"
          >
            <div
              className={`flex items-center justify-between gap-2 bg-gradient-to-r px-4 py-2 text-white ${stripe(genderOf(d.division))}`}
            >
              <p className="flex min-w-0 items-center gap-1.5 truncate text-sm font-bold">
                {d.division}{" "}
                <LevelTag
                  level={d.level}
                  className="!bg-white !text-zinc-900"
                />
              </p>
              {y && (
                <span className="shrink-0 rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-zinc-900">
                  ★ Yours
                </span>
              )}
            </div>
            {many && (
              <p className="px-4 pt-1 text-[11px] text-zinc-500">{league}</p>
            )}
            <div className="grid grid-cols-2 divide-x divide-zinc-100 dark:divide-white/10">
              <Stat
                icon="🔥"
                what="Offense"
                s={d.offense}
                words="scored"
                mine={mine}
                tone="text-orange-600 dark:text-orange-400"
              />
              <Stat
                icon="🛡️"
                what="Defense"
                s={d.defense}
                words="allowed"
                mine={mine}
                tone="text-sky-600 dark:text-sky-400"
              />
            </div>
          </article>
        ))}
      </div>
      {hidden.length > 0 && (
        <button
          type="button"
          onClick={() => setMore((m) => !m)}
          className="w-full rounded-full bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200"
        >
          {more
            ? "Show fewer"
            : `See every division's leaders (${hidden.length} more)`}
        </button>
      )}
    </section>
  );
}

function Stat({
  icon,
  what,
  s,
  words,
  mine,
  tone,
}: {
  icon: string;
  what: string;
  s: Standout | null;
  words: string;
  mine: Set<string>;
  tone: string;
}) {
  if (!s)
    return (
      <div className="px-4 py-3 text-xs text-zinc-400">
        {what}: not enough games yet
      </div>
    );
  const me = mine.has(s.id);
  return (
    <div className="px-4 py-3">
      <p className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
        {icon} {what}
      </p>
      <p className={`mt-0.5 text-3xl font-black tabular-nums ${tone}`}>
        {s.avg}
        <span className="ml-1 text-xs font-semibold text-zinc-500">pts</span>
      </p>
      <p
        className={`mt-0.5 line-clamp-2 text-sm ${me ? "font-bold text-amber-600 dark:text-amber-300" : "font-medium text-zinc-800 dark:text-zinc-100"}`}
      >
        {me && "★ "}
        {s.name}
      </p>
      <p className="text-[11px] text-zinc-500">
        {words} a game · {s.games} games
      </p>
    </div>
  );
}
