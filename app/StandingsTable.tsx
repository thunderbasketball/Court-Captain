"use client";

// A grade's standings table (Earl, Dec 20), shared by the public page's 🏆 Live standings (app/login/[org]/LeagueSpotlight.tsx)
// and a team's page in the new site (the same board, opened on its division): # with medals, Team, W, L, Win%, PI and opponents' PI (a PC
// also Pts and Allowed a game); tap a column to sort, tap a team for its results. Drawn for a dark board.
import { type ReactNode, useState } from "react";
import type { PublicGroup } from "@/lib/public-league";
import type { TeamResult, TeamTotals } from "@/lib/league-standouts";

const MEDAL = ["🥇", "🥈", "🥉"];

// One grade's table across the whole width: medals for the top three, W–L, PI and opponents' PI, their teams glowing.
// Wide (a PC): also points scored and allowed a game. A phone: the name on its own line, Opp PI under it.
export type SortKey =
  "place" | "name" | "w" | "l" | "pct" | "pts" | "allowed" | "pi" | "opp";
export type Sort = { by: SortKey; up: boolean };
export const ASC_FIRST = new Set<SortKey>(["place", "name", "l", "allowed"]); // the first tap sorts these lowest first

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

export default function StandingsTable({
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
                {/* A phone: the name has its own line (the whole row's width), its numbers under it. */}
                <span
                  className={`min-w-0 truncate ${wide ? "" : "col-span-5"} ${me ? "font-bold text-amber-200" : top ? "font-semibold" : ""}`}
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
                {!wide && (
                  <>
                    <span />
                    <span className="truncate text-[11px] text-white/45">
                      Opp PI {oppCell}
                    </span>
                  </>
                )}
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

