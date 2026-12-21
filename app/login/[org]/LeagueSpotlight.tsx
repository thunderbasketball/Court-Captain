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
  Fragment,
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
  GameFact,
  Standout,
  TeamResult,
  TeamTotals,
} from "@/lib/league-standouts";
import { loadSpotlight } from "../../league/actions";
import StandingsTable, { ASC_FIRST, type Sort } from "../../StandingsTable";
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
  team,
}: {
  org: string;
  leagues: { id: string; org: string; name: string }[];
  mine?: string[];
  everyOrg?: boolean;
  wide?: boolean; // the PC view (shown only on a wide screen); else the phone's (only on a narrow one)
  // A team's page (Earl, Dec 21): every grade's standings, opened on this team's division and grade (not the device's
  // followed teams), and it stays there (no turning by itself).
  team?: string;
}) {
  const here = useFollowed(org);
  const all = useAllFollowed(everyOrg);
  const followed = useMemo(
    () => (team ? [team] : [...new Set([...mine, ...here, ...all])]),
    [team, mine, here, all],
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
  const [touched, setTouched] = useState(!!team);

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
  // ⭐ The leaders and stats of the division the shown grade is in (Earl, Dec 20), following the board as it turns.
  const shown = slides[at];
  const division = shown
    ? (data
        .find((l) => l.name === shown.league)
        ?.standouts.find(
          (d) => d.key === `${shown.group.division}|${shown.group.level}`,
        ) ?? null)
    : null;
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
      {division && shown && (
        <Leaders
          d={division}
          league={many ? shown.league : null}
          mine={mineSet}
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
          <StandingsTable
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

// ---------------------------------------------------------------------------------------------------------------------
// ⭐ League leaders: big-number tiles.

type Row = { main: string; sub: string };

// A leader card's top 5 (Leaders), across its row.
function Top({ what, list }: { what: string; list: Row[] }) {
  return (
    <div className="col-span-full animate-[spotlight-in_0.25s_ease-out] bg-zinc-50 px-4 py-3 dark:bg-zinc-800/60">
      <p className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
        Top {list.length} · {what}
      </p>
      <ol className="mt-1.5 space-y-1">
        {list.map((r, i) => (
          <li key={i} className="flex items-baseline gap-2 text-sm">
            <span className="w-5 shrink-0 text-right text-xs font-bold text-zinc-400 tabular-nums">
              {i + 1}
            </span>
            {/* A phone: the detail goes under the name, so names aren't cut off. */}
            <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-2">
              <span
                className={`min-w-0 sm:flex-1 sm:truncate ${i === 0 ? "font-bold" : "font-medium"} ${r.main.startsWith("★") ? "text-amber-600 dark:text-amber-300" : "text-zinc-800 dark:text-zinc-100"}`}
              >
                {r.main}
              </span>
              <span className="text-xs text-zinc-500 tabular-nums sm:shrink-0">
                {r.sub}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Leaders({
  d,
  league,
  mine,
  wide,
}: {
  d: DivisionStandouts;
  league: string | null; // named when the page has more than one League
  mine: Set<string>;
  wide: boolean;
}) {
  // A card tapped open (Earl, Dec 21): its measure's top 5 opens under its row; again (or another card) closes it.
  const [open, setOpen] = useState<string | null>(null);
  const f = d.facts;
  const t = d.top;
  const day = (x: string) =>
    new Date(`${x}T12:00:00`).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  const star = (name: string, id?: string) =>
    id && mine.has(id) ? `★ ${name}` : name;
  const game = (g: GameFact) =>
    `${g.winner} ${g.won}–${g.lost} over ${g.loser}`;
  type Fact = {
    key: string;
    icon: string;
    what: string;
    main: string;
    sub: string;
    list: Row[];
  };
  const games = (list: GameFact[], sub: (g: GameFact) => string): Row[] =>
    list.map((g) => ({ main: game(g), sub: sub(g) }));
  const facts = [
    f.streak && {
      key: "streak",
      icon: "📈",
      what: "Hot streak",
      main: star(f.streak.name, f.streak.id),
      sub: `${f.streak.n} straight wins`,
      list: t.streak.map((x) => ({
        main: star(x.name, x.id),
        sub: `${x.n} straight ${x.n === 1 ? "win" : "wins"}`,
      })),
    },
    f.unbeaten.length > 0 && {
      key: "unbeaten",
      icon: "🏅",
      what:
        f.unbeaten.length === 1
          ? "Unbeaten"
          : `Unbeaten · ${f.unbeaten.length}`,
      main: f.unbeaten.map((x) => star(x.name, x.id)).join(", "),
      sub: f.unbeaten.length === 1 ? `${f.unbeaten[0].w}–0` : "no losses yet",
      list: [],
    },
    f.bigWin && {
      key: "bigWin",
      icon: "💥",
      what: "Biggest win",
      main: game(f.bigWin),
      sub: `by ${f.bigWin.won - f.bigWin.lost} · ${day(f.bigWin.date)}`,
      list: games(t.bigWin, (g) => `by ${g.won - g.lost} · ${day(g.date)}`),
    },
    f.closest && {
      key: "closest",
      icon: "🎯",
      what: "Closest game",
      main: game(f.closest),
      sub: `by ${f.closest.won - f.closest.lost} · ${day(f.closest.date)}`,
      list: games(t.closest, (g) => `by ${g.won - g.lost} · ${day(g.date)}`),
    },
    f.highScore && {
      key: "highScore",
      icon: "🏀",
      what: "Highest scoring",
      main: game(f.highScore),
      sub: `${f.highScore.won + f.highScore.lost} points · ${day(f.highScore.date)}`,
      list: games(
        t.highScore,
        (g) => `${g.won + g.lost} points · ${day(g.date)}`,
      ),
    },
    f.tough && {
      key: "tough",
      icon: "💪",
      what: "Toughest schedule",
      main: star(f.tough.name, f.tough.id),
      sub: `opponents' PI ${f.tough.opp}`,
      list: t.tough.map((x) => ({
        main: star(x.name, x.id),
        sub: `opponents' PI ${x.opp}`,
      })),
    },
  ].filter((x): x is Fact => !!x);
  const toggle = (k: string) => setOpen((x) => (x === k ? null : k));
  const pts = (list: Standout[], words: string): Row[] =>
    list.map((x) => ({
      main: star(x.name, x.id),
      sub: `${x.avg} pts ${words} a game · ${x.games} games`,
    }));
  // Where the open card's list goes: after the last card of its row (2 a row on a phone, 3 on a PC).
  const per = wide ? 3 : 2;
  const openAt = facts.findIndex((x) => x.key === open);
  const rowEnd =
    openAt >= 0
      ? Math.min(facts.length - 1, Math.floor(openAt / per) * per + per - 1)
      : -1;
  const shownFact = openAt >= 0 ? facts[openAt] : null;
  return (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
          ⭐ Division leaders
        </h2>
        <p className="mt-0.5 text-xs text-zinc-500">
          The division of the grade above: best offense and defense (points a
          game, 2+ scored games; forfeits left out), and more. Tap one for its
          top 5.
        </p>
      </div>
      <article className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-white/10">
        <div
          className={`flex items-center justify-between gap-2 bg-gradient-to-r px-4 py-2 text-white ${stripe(genderOf(d.division))}`}
        >
          <p className="flex min-w-0 items-center gap-1.5 truncate text-sm font-bold">
            {d.division}{" "}
            <LevelTag level={d.level} className="!bg-white !text-zinc-900" />
          </p>
          {d.teamIds.some((id) => mine.has(id)) && (
            <span className="shrink-0 rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-zinc-900">
              ★ Yours
            </span>
          )}
        </div>
        {league && (
          <p className="px-4 pt-1 text-[11px] text-zinc-500">{league}</p>
        )}
        <div className="grid grid-cols-2 divide-x divide-zinc-100 dark:divide-white/10">
          {(
            [
              [
                "offense",
                "🔥",
                "Offense",
                d.offense,
                "scored",
                "text-orange-600 dark:text-orange-400",
                t.offense,
              ],
              [
                "defense",
                "🛡️",
                "Defense",
                d.defense,
                "allowed",
                "text-sky-600 dark:text-sky-400",
                t.defense,
              ],
            ] as const
          ).map(([key, icon, what, s, words, tone]) => (
            <button
              key={key}
              type="button"
              disabled={!s}
              aria-expanded={open === key}
              onClick={() => toggle(key)}
              className={`text-left transition enabled:hover:bg-zinc-50 dark:enabled:hover:bg-white/5 ${open === key ? "bg-zinc-50 dark:bg-white/5" : ""}`}
            >
              <Stat
                icon={icon}
                what={what}
                s={s}
                words={words}
                mine={mine}
                tone={tone}
              />
            </button>
          ))}
          {(open === "offense" || open === "defense") && (
            <Top
              what={open === "offense" ? "Offense" : "Defense"}
              list={pts(
                open === "offense" ? t.offense : t.defense,
                open === "offense" ? "scored" : "allowed",
              )}
            />
          )}
        </div>
        {facts.length > 0 && (
          <div
            className={`grid gap-px border-t border-zinc-100 bg-zinc-100 dark:border-white/10 dark:bg-white/10 ${wide ? "grid-cols-3" : "grid-cols-2"}`}
          >
            {facts.map((x, i) => (
              <Fragment key={x.key}>
                <button
                  type="button"
                  disabled={!x.list.length}
                  aria-expanded={open === x.key}
                  onClick={() => toggle(x.key)}
                  className={`px-4 py-3 text-left transition enabled:hover:bg-zinc-50 dark:enabled:hover:bg-white/5 ${open === x.key ? "bg-zinc-50 dark:bg-zinc-800/60" : "bg-white dark:bg-zinc-900"}`}
                >
                  <p className="flex items-center justify-between gap-1 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                    <span>
                      {x.icon} {x.what}
                    </span>
                    {x.list.length > 1 && (
                      <span
                        aria-hidden
                        className={`transition ${open === x.key ? "rotate-90" : ""}`}
                      >
                        ›
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                    {x.main}
                  </p>
                  <p className="text-[11px] text-zinc-500">{x.sub}</p>
                </button>
                {i === rowEnd && shownFact && (
                  <Top what={shownFact.what} list={shownFact.list} />
                )}
              </Fragment>
            ))}
          </div>
        )}
      </article>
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
