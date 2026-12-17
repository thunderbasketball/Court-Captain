"use client";

import { PI_DEFAULTS, fairness, winOdds } from "@/lib/power-index";
import type { AskedOff } from "@/lib/schedule-requests";
import { askedLabel } from "./asked-label";
import { CoachBadge, LevelTag, TeamName, type CoachTag } from "../../../ui";
import { Fragment, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, useConfirm } from "../../../client-ui";
import { addGame, clearMatchups, createMatchups, fillTbd, saveMatchups, swapOpponentAction, swapOptionsAction, switchHome } from "../actions";
import type { SwapOption } from "@/lib/matchup-swap";
import { timeLabel } from "@/lib/time";
import { announce, announceCounts, onShowGame, showTeam } from "./board-events";
import { useTouchDrag } from "../../../touch-drag";
import RequestPanel from "./RequestPanel";

// group: "4th REC"; level: REC or COMP; coach: set when its coach has another team playing that day.
export type BoardTeam = { id: string; name: string; group: string; level: string; coach?: CoachTag; need: number; division?: string; grade?: number; gender?: string; pi?: number; off?: AskedOff[] }; // off: its schedule request that day
// A game: two sides; one empty side is TBD (no opponent yet). home: the home side as saved (unknown once changed).
// fill: the team in it filling in for a TBD (an extra game for it). id, placed: as saved.
type Game = { key: string; a: string | null; b: string | null; home: Side | null; fill: string | null; id?: string; placed?: boolean; tbd?: boolean; wrong?: string | null };
export type BoardGame = { id: string; a: string | null; b: string | null; home: Side | null; fill: string | null; placed: boolean; tbd: boolean; wrong: string | null };
type Side = "a" | "b";
// A picked team: which one, and where from ("sandbox", or a game's side "<game key>:a").
type Picked = { team: string; from: string };

const VIEW_ONLY = "View only: only Schedulers change the schedule.";
const TBD = "TBD"; // the TBD chip
const pairKey = (a: string, b: string) => (BigInt(a) < BigInt(b) ? `${a}-${b}` : `${b}-${a}`);
const shortDay = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const gameKey = (g: { a: string | null; b: string | null }) => (g.a && g.b ? pairKey(g.a, g.b) : `${g.a ?? g.b}-TBD`);
const sign = (games: Game[]) =>
  games
    .filter((g) => g.a || g.b)
    .map(gameKey)
    .sort()
    .join(",");

// One division's matchups on a Game Day, arranged by hand: drag a team (or, on a phone, tap it, then tap where it
// goes) between games and the Sandbox. Dropping on a team swaps them. Save sends the games to the server, which
// checks them all again. Create matchups (again) lets the app pair them.
// The odds of winning (Earl, Dec 12): each side's chance from its Power Index (lib/power-index winOdds), the left
// team's first, tinted by how fair the game looks: green even (favorite up to 65%), amber lopsided (up to 80%), red a
// mismatch. Nothing until both teams have a Power Index.
// The left team's chance of winning (null: a team without a Power Index yet).
// "3rd", "K" for 0 (a grade group's heading on Matchups).
const gradeName = (g: number) => (g <= 0 ? "K" : `${g}${["th", "st", "nd", "rd"][g % 10 > 3 || [11, 12, 13].includes(g % 100) ? 0 : g % 10]}`);

function oddsOf(a?: BoardTeam, b?: BoardTeam, edge?: { gradePoints: number; levelPoints: number }): number | null {
  if (!a || !b || a.pi === undefined || b.pi === undefined || a.grade === undefined || b.grade === undefined) return null;
  return winOdds({ id: a.id, grade: a.grade, level: a.level, pi: a.pi }, { id: b.id, grade: b.grade, level: b.level, pi: b.pi }, edge ?? PI_DEFAULTS);
}
// The whole game's box tinted by how fair it looks (Earl, Dec 13: the box, not just around the numbers).
const FAIR_BOX = {
  even: "bg-emerald-100 dark:bg-emerald-500/15",
  lopsided: "bg-amber-100 dark:bg-amber-500/15",
  mismatch: "bg-red-100 dark:bg-red-500/15",
} as const;

// ⇄ Swap mode: each team box tinted by how good a swap with it is (Earl, Dec 13): bold green the best, bold red one that
// shouldn't happen.
const SWAP_TINT = {
  best: "bg-emerald-300 ring-2 ring-emerald-700 dark:bg-emerald-500/40",
  good: "bg-emerald-100 ring-1 ring-emerald-400 dark:bg-emerald-500/15",
  ok: "bg-amber-100 ring-1 ring-amber-400 dark:bg-amber-500/15",
  poor: "bg-red-100 ring-1 ring-red-400 dark:bg-red-500/15",
  bad: "bg-red-300 ring-2 ring-red-700 dark:bg-red-500/40",
} as const;

function Odds({ a, b, edge }: { a?: BoardTeam; b?: BoardTeam; edge?: { gradePoints: number; levelPoints: number } }) {
  const pa = oddsOf(a, b, edge);
  if (pa === null || !a || !b) return null;
  const left = Math.round(pa * 100);
  const tone = { even: "text-emerald-800 dark:text-emerald-300", lopsided: "text-amber-800 dark:text-amber-300", mismatch: "text-red-800 dark:text-red-300" }[fairness(pa)];
  return (
    <span
      title={`Odds of winning from Power Index: ${a.name} ${left}%, ${b.name} ${100 - left}% (${fairness(pa)})`}
      className={`mt-0.5 whitespace-nowrap text-[11px] font-bold tabular-nums ${tone}`}
    >
      {left}–{100 - left}
    </span>
  );
}

// How fair a level's games look (Earl, Dec 12: keep matchups better): how many are even, lopsided and mismatches.
function FairCount({ games, team, edge }: { games: { a: string | null; b: string | null }[]; team: Map<string, BoardTeam>; edge?: { gradePoints: number; levelPoints: number } }) {
  const n = { even: 0, lopsided: 0, mismatch: 0 };
  for (const g of games) {
    const a = g.a ? team.get(g.a) : undefined;
    const b = g.b ? team.get(g.b) : undefined;
    if (!a || !b || a.pi === undefined || b.pi === undefined || a.grade === undefined || b.grade === undefined) continue;
    n[fairness(winOdds({ id: a.id, grade: a.grade, level: a.level, pi: a.pi }, { id: b.id, grade: b.grade, level: b.level, pi: b.pi }, edge ?? PI_DEFAULTS))]++;
  }
  if (!n.even && !n.lopsided && !n.mismatch) return null;
  return (
    <span className="text-[11px] font-normal" title="Odds of winning from Power Index: even up to 65% for the favorite, lopsided up to 80%, a mismatch above">
      {n.even > 0 && <span className="text-emerald-700 dark:text-emerald-400">{n.even} even</span>}
      {n.lopsided > 0 && <span className="text-amber-700 dark:text-amber-300">{n.even ? " · " : ""}{n.lopsided} lopsided</span>}
      {n.mismatch > 0 && <span className="text-red-700 dark:text-red-300">{n.even || n.lopsided ? " · " : ""}{n.mismatch} mismatch{n.mismatch === 1 ? "" : "es"}</span>}
    </span>
  );
}

export function MatchupBoard({
  programId,
  day,
  divisionId,
  division,
  teams,
  everyone,
  initial,
  otherDays,
  fills,
  published,
  readOnly = false,
  homeRate = {},
  piEdge,
}: {
  piEdge?: { gradePoints: number; levelPoints: number }; // the League's PI edges, for the odds of winning
  readOnly?: boolean; // Admins and Owners: they see it; only Schedulers change it
  homeRate?: Record<string, { pct: number | null; canHost: boolean }>; // each team's share of home games this season, and whether it can host
  programId: string;
  day: string;
  divisionId: string;
  division: string;
  teams: BoardTeam[];
  everyone: BoardTeam[]; // every team playing that day, any division (a TBD can be any of them)
  initial: BoardGame[]; // a TBD game (or one whose team was taken out) has one side empty
  otherDays: Record<string, string[]>;
  fills: Record<string, string[]>; // team → the Game Days it has filled in for a TBD
  published: string[]; // levels published that day: their games stay as they are
}) {
  const router = useRouter();
  const start0 = initial.map((g, i) => ({ key: `g${i}`, ...g }));
  const [games, setGames] = useState<Game[]>(start0);
  const [next, setNext] = useState(initial.length);
  const [picked, setPicked] = useState<Picked | null>(null);
  // After a save elsewhere (home and away switched, a game placed) the page refreshes with the server's games: take them in,
  // unless there are changes here not saved yet.
  const sig0 = JSON.stringify(initial);
  const [seen, setSeen] = useState({ sig: sig0, start: start0 });
  if (seen.sig !== sig0) {
    // Nothing unsaved here, or what's here is what was just saved (take the server's home sides too).
    const clean = sign(games) === sign(seen.start) || sign(games) === sign(start0);
    setSeen({ sig: sig0, start: start0 });
    if (clean) {
      setGames(start0);
      setNext(initial.length);
      setPicked(null);
    }
  }
  // The game clicked on the Grid: its matchup lights up (yellow, orange ring), its division opens and, in Scheduler View's
  // Matchups pane, it scrolls into view (Earl, Dec 6).
  const [lit, setLit] = useState<string | null>(null);
  useEffect(() => onShowGame((s) => s.day === day && setLit(s.game)), [day]);
  useEffect(() => {
    if (!lit || !games.some((g) => g.id === lit)) return;
    const el = document.querySelector<HTMLElement>(`[data-matchup="${CSS.escape(lit)}"]`);
    if (!el) return;
    const card = el.closest("details");
    if (card && !card.open) card.open = true;
    if (el.closest("[data-matchups-pane]")) setTimeout(() => el.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60);
  }, [lit, games]);
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null); // the team being dragged
  // The team being dragged or tapped: every team it already plays lights up (other Game Days amber, today red).
  const active = dragging ?? (picked && picked.team !== TBD ? picked.team : null);
  const playsToday = (x: string, y: string) => games.some((g) => (g.a === x && g.b === y) || (g.a === y && g.b === x));
  const [note, setNote] = useState<{ tone: "green" | "red"; lines: string[] } | null>(null);
  const [busy, start] = useTransition();
  const [working, setWorking] = useState<string | null>(null); // the button pressed ("create REC", "clear COMP"): only it says Working…
  const [confirm, dialog] = useConfirm();
  // Times off changed in 🕒 Requests, shown at once (until the page's refresh brings the same).
  const [offFix, setOffFix] = useState<Map<string, AskedOff[]>>(new Map());
  const team = new Map([...everyone, ...teams].map((t) => [t.id, offFix.has(t.id) ? { ...t, off: offFix.get(t.id) } : t]));
  // ⇄ Swap tapped on a published game's team (Earl, Dec 13: no list; the board's team boxes turn green to red, tap one to
  // swap): the team, and each candidate's tint and why, by team.
  const [swapFor, setSwapFor] = useState<{ game: string; team: string } | null>(null);
  const [swapWith, setSwapWith] = useState<Map<string, SwapOption> | null>(null);
  const [reqFor, setReqFor] = useState<{ game: string; team: string } | null>(null); // 🕒 Requests open under a game (by its key)
  const [manual, setManual] = useState<string | null>(null); // a TBD in a level's New game box: picking both teams
  const locked = (id: string | null | undefined) => !!id && published.includes(team.get(id)?.level ?? "");
  // A game's level is its teams' (a fill-in's game: the team it fills in for).
  const gameLocked = (g: Game | undefined) => !!g && (g.fill ? locked(g.a === g.fill ? g.b : g.a) : locked(g.a) || locked(g.b));
  const placed = (id: string) => games.reduce((n, g) => n + (g.fill === id ? 0 : (g.a === id ? 1 : 0) + (g.b === id ? 1 : 0)), 0);
  const sandbox = teams.filter((t) => placed(t.id) < t.need);
  // A game's level: its teams' (a fill-in's game: the team it fills in for). Games are grouped by it.
  const levelOf = (g: Pick<Game, "a" | "b" | "fill">) => team.get((g.fill ? (g.a === g.fill ? g.b : g.a) : (g.a ?? g.b)) ?? "")?.level ?? "REC";
  // Its card's header counts, right after each change (the page's reload confirms them).
  const counts = JSON.stringify(
    (["REC", "COMP"] as const).map((l) => [
      l,
      games.length ? sandbox.filter((t) => t.level === l).length : 0,
      games.filter((g) => !(g.a && g.b) && team.get(g.a ?? g.b ?? "")?.level === l).length,
      games.filter((g) => g.a && g.b && levelOf(g) === l && otherDays[pairKey(g.a, g.b)]).length,
    ]),
  );
  useEffect(() => {
    const list = JSON.parse(counts) as [string, number, number, number][];
    announceCounts({
      day,
      division: divisionId,
      matchups: games.length,
      short: Object.fromEntries(list.map(([l, n]) => [l, n])),
      tbd: Object.fromEntries(list.map(([l, , n]) => [l, n])),
      again: Object.fromEntries(list.map(([l, , , n]) => [l, n])),
    });
  }, [counts, day, divisionId, games.length]);
  const dirty = sign(games) !== sign(start0);
  const dupes = new Set(
    games
      .filter((g) => g.a || g.b)
      .map(gameKey)
      .filter((k, i, all) => all.indexOf(k) !== i),
  );

  // Move the picked team to a game's side, the Sandbox, or a new game. A team already there swaps into its place.
  function move(p: Picked, dropped: string) {
    // Each level has its own New game box ("new-REC", "new-COMP"); either starts a new game.
    const newLevel = dropped.startsWith("new-") ? dropped.slice(4) : null;
    const to = newLevel ? "new" : dropped;
    setPicked(null);
    setNote(null);
    if (p.from === to) return;
    if (p.team === TBD) {
      // TBD: into the New game box it makes a game by hand; onto a team it takes its place.
      if (to === "new") {
        if (dirty) return setNote({ tone: "red", lines: ["Save or undo your changes first."] });
        return setManual(newLevel);
      }
      const [k, side] = to.split(":") as [string, Side];
      const g = games.find((x) => x.key === k);
      if (!g || !g[side]) return;
      if (gameLocked(g)) return setNote({ tone: "red", lines: ["Those games are published, so they can't be changed. Unpublish that level for the day first."] });
      if (!g[side === "a" ? "b" : "a"]) return;
      return setGames(games.map((x) => (x.key === k ? { ...x, [side]: null, home: null, fill: null } : x)));
    }
    if (to !== "sandbox" && !teams.some((t) => t.id === p.team)) return setNote({ tone: "red", lines: [`${team.get(p.team)?.name} is from another division: take it out with Back to TBD, or pick it in a TBD.`] });
    const into0 = to.includes(":") ? games.find((g) => g.key === to.split(":")[0]) : undefined;
    const from0 = p.from.includes(":") ? games.find((g) => g.key === p.from.split(":")[0]) : undefined;
    if ((from0 ? gameLocked(from0) : locked(p.team)) || gameLocked(into0))
      return setNote({ tone: "red", lines: ["Those games are published, so they can't be changed. Unpublish that level for the day first."] });
    const fromSlot = p.from === "sandbox" ? null : (p.from.split(":") as [string, Side]);
    let list = games.map((g) => ({ ...g }));
    const slot = (k: string) => list.find((g) => g.key === k)!;
    if (to === "sandbox") {
      if (fromSlot) {
        slot(fromSlot[0])[fromSlot[1]] = null;
        slot(fromSlot[0]).home = null;
        slot(fromSlot[0]).fill = null;
      }
    } else {
      let target: [string, Side];
      if (to === "new") {
        const k = `g${next}`;
        setNext(next + 1);
        list.push({ key: k, a: null, b: null, home: null, fill: null });
        target = [k, "a"];
      } else target = to.split(":") as [string, Side];
      const into = slot(target[0]);
      const was = into[target[1]];
      const other = into[target[1] === "a" ? "b" : "a"];
      // A team dropped on the other side of its own game (its opponent, or TBD): switch home and away (saved at once).
      if (fromSlot && fromSlot[0] === target[0] && other === p.team) return flipHome(into);
      if (other === p.team) return setNote({ tone: "red", lines: [`${team.get(p.team)?.name} can't play itself.`] });
      // Onto a saved game's TBD, a team that already has its games fills in: an extra game (saved at once, shown as Extra game);
      // it keeps its own game too.
      if (to !== "new" && !was && other && into.id && placed(p.team) >= (team.get(p.team)?.need ?? 0)) {
        fill(games.find((g) => g.key === target[0])!, p.team);
        return;
      }
      if (!fromSlot && was !== p.team && placed(p.team) >= (team.get(p.team)?.need ?? 0))
        return setNote({ tone: "red", lines: [`${team.get(p.team)?.name} already has all its games.`] });
      into[target[1]] = p.team;
      into.fill = null;
      into.home = null; // home and away are set again when saved
      if (fromSlot) {
        const back = slot(fromSlot[0]);
        back.home = null;
        back.fill = null;
        // A swap: the team that was here goes where the picked one came from (unless it would play itself).
        back[fromSlot[1]] = was && back[fromSlot[1] === "a" ? "b" : "a"] !== was ? was : null;
      }
    }
    // REC vs COMP by hand is allowed (Earl, Dec 13): no warning; the game itself says so (under its odds).
    // A fill-in left alone had only the extra game: it goes too.
    list = list.filter((g) => g.a || g.b);
    setGames(list);
    return list;
  }

  // Every change here is saved at once (with the others not saved yet), so the Grid always shows the matchups.
  const act = (p: Picked, to: string) => {
    if (readOnly) return setNote({ tone: "red", lines: [VIEW_ONLY] });
    const list = move(p, to);
    if (!list) return;
    // Saved games whose teams changed: the Grid shows them at once (the left team home until the save says otherwise).
    announce(
      list.flatMap((g) => {
        const was = games.find((x) => x.key === g.key);
        return g.id && was && (was.a !== g.a || was.b !== g.b) ? [{ id: g.id, home: g.a, away: g.b }] : [];
      }),
    );
    save(list);
  };

  // Phones: press and hold a team (or TBD), slide it to where it goes and lift (app/touch-drag). Moving or swapping is only by
  // dragging; a tap just picks a team to show who it already plays.
  const touch = useTouchDrag({
    onStart: (data) => {
      setPicked(null);
      setDragging((JSON.parse(data) as Picked).team);
    },
    onOver: (key) => setOver(key),
    onDrop: (data, key) => {
      setDragging(null);
      setOver(null);
      if (key) act(JSON.parse(data) as Picked, key);
    },
    onCancel: () => setDragging(null),
  });

  const dropProps = (id: string) => ({
    "data-drop": id,
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(id);
    },
    onDragLeave: () => setOver((o) => (o === id ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(null);
      setDragging(null);
      try {
        const p = JSON.parse(e.dataTransfer.getData("text/plain")) as Picked;
        if (typeof p?.team === "string" && typeof p.from === "string") act(p, id);
      } catch {
        // Not one of our teams.
      }
    },
  });
  const ring = (id: string) =>
    over === id
      ? "bg-sky-50 ring-2 ring-scenic-navy dark:bg-sky-500/10 dark:ring-white"
      : dragging
        ? "ring-1 ring-scenic-navy/40 dark:ring-white/40"
        : "ring-1 ring-zinc-950/10 dark:ring-white/15";

  function chip(id: string, from: string) {
    const t = team.get(id);
    const on = picked?.team === id && picked.from === from;
    // Swap mode: this team's tint as the new opponent, and the one swapping highlighted.
    const sw = swapFor && swapWith ? swapWith.get(id) : undefined;
    const swapping = swapFor?.team === id && from.startsWith(`${games.find((x) => x.id === swapFor.game)?.key}:`);
    const other = active && active !== id;
    const before = other ? otherDays[pairKey(active, id)] : undefined;
    const today = other ? playsToday(active, id) : false;
    return (
      <button
        type="button"
        draggable={!locked(id) && !readOnly}
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", JSON.stringify({ team: id, from }));
          setDragging(id);
        }}
        onDragEnd={() => setDragging(null)}
        {...(locked(id) || readOnly ? {} : touch.source(JSON.stringify({ team: id, from }), t?.name ?? "Team"))}
        onClick={(e) => {
          e.stopPropagation();
          if (touch.justDropped()) return;
          if (locked(id)) return showTeam({ day, team: id }); // published: can't move, but the Grid still shows its games
          setPicked(on ? null : { team: id, from });
          showTeam({ day, team: on || id === TBD ? null : id }); // the Grid shows its games
        }}
        title={sw ? [...sw.warnings, ...sw.notes].join(" · ") || "A good swap" : undefined}
        className={`${from === "sandbox" ? "max-w-full" : "block w-full flex-1"} cursor-grab rounded-md px-2 py-1 text-left text-sm shadow-sm active:cursor-grabbing ${
          swapping
            ? "bg-sky-100 ring-4 ring-scenic-navy dark:bg-sky-500/20"
            : sw
              ? SWAP_TINT[sw.tier]
              : on || dragging === id
            ? "bg-scenic-navy text-white ring-1 ring-scenic-navy"
            : today
              ? "bg-red-50 ring-2 ring-red-500 dark:bg-red-500/15"
              : before
                ? "bg-amber-50 ring-2 ring-amber-500 dark:bg-amber-500/15"
                : "bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/15"
        }`}
      >
        <span className="flex items-center gap-1 font-medium">
          {locked(id) && <span aria-label="Published">🔒</span>}
          <span className="min-w-0 break-words">{t ? <TeamName name={t.name} /> : "A removed team"}</span>
          <CoachBadge tag={t?.coach} />
        </span>
        {/* Its schedule request, back-to-back times joined (Earl, Dec 7). */}
        {t?.off?.length ? (
          <span className={`block text-[11px] font-semibold ${on || dragging === id ? "text-white" : "text-violet-700 dark:text-violet-300"}`}>(not {askedLabel(t.off)})</span>
        ) : null}
        <span className={`block text-[11px] ${on || dragging === id ? "text-white/80" : "text-zinc-500"}`}>
          {t && <LevelTag level={t.level} className="mr-1" />}
          {t?.group.replace(/ (REC|COMP)$/, "")}
          {/* Its Power Index (Earl, Dec 6): 500 to start, from this season's scores. */}
          {t?.pi !== undefined && (
            <span title="Power Index (0–1000), from this season's scores" className={`ml-1 font-semibold ${on || dragging === id ? "text-white" : "text-zinc-700 dark:text-zinc-200"}`}>
              · PI {t.pi}
            </span>
          )}
          {today && <span className="ml-1 font-semibold text-red-700 dark:text-red-300">· Plays today</span>}
          {before && (
            <span className="ml-1 font-semibold text-amber-800 dark:text-amber-300">
              · Played {before.map(shortDay).join(", ")}
            </span>
          )}
        </span>
        {/* Game Days it already played an extra game (filled in for a TBD). */}
        {id && fills[id]?.length > 0 && (
          <span className={`block text-[11px] font-semibold ${on || dragging === id ? "text-violet-200" : "text-violet-700 dark:text-violet-300"}`}>
            Extra game: {fills[id].map(shortDay).join(", ")}
          </span>
        )}
        {/* Swap mode: the new game's odds and the first reason it isn't perfect. */}
        {sw && (
          <span className="block text-[11px] font-semibold">
            ⇄ {sw.odds ? `${sw.odds.left}–${100 - sw.odds.left}` : "no PI"}
            {sw.best && " ★ Best"}
            {(sw.warnings[0] ?? sw.notes[0]) && <span className="block font-normal">{sw.warnings[0] ? `⚠ ${sw.warnings[0]}` : sw.notes[0]}</span>}
          </span>
        )}
      </button>
    );
  }

  // ⇄ Swap: the board's team boxes turn green to red as new opponents; tap one to swap (Earl, Dec 13).
  const endSwap = () => {
    setSwapFor(null);
    setSwapWith(null);
  };
  const startSwap = (gameId: string, teamId: string) => {
    setSwapFor({ game: gameId, team: teamId });
    setSwapWith(null);
    setNote({ tone: "green", lines: [`Finding the best opponents for ${team.get(teamId)?.name ?? "the team"}…`] });
    start(async () => {
      const r = await swapOptionsAction(gameId, teamId);
      if (!r.ok) {
        setSwapFor(null);
        return setNote({ tone: "red", lines: [r.message] });
      }
      setSwapWith(new Map(r.view.options.map((o) => [o.teamId, o])));
      const best = r.view.options.filter((o) => o.best).map((o) => o.team);
      setNote({
        tone: "green",
        lines: [
          `Tap ⇄ Swap on the team for ${r.view.team} to trade places with: green best, red shouldn't happen. ${r.view.team} moves into that team's game, and that team plays ${r.view.opponent}. Tap ${r.view.team}'s ⇄ Swap again to stop.`,
          best.length ? `★ Best: ${best.join(", ")}` : "No swap here passes every check.",
        ],
      });
    });
  };
  // The other team's ⇄ Swap tapped in swap mode: confirm, then swap (Earl, Dec 13: a tap of the other team's Swap, with a confirmation).
  const doSwap = async (o: SwapOption) => {
    if (!swapFor) return;
    const was = swapFor;
    const name = (id: string | null | undefined) => (id ? (team.get(id)?.name ?? "a team") : "TBD");
    const from = games.find((x) => x.id === was.game);
    const into = games.find((x) => x.id === o.matchupId);
    const keeper = from && (from.a === was.team ? from.b : from.a);
    const newOpp = into && (into.a === o.teamId ? into.b : into.a);
    const time = (t: string | null) => (t ? ` at ${timeLabel(t)}` : "");
    const ok = await confirm({
      title: `Swap ${name(was.team)} and ${o.team}?`,
      message: (
        <>
          <span className="block">
            {name(was.team)} moves to {o.team}&apos;s game{time(o.starts)} and plays {name(newOpp)}
            {o.odds && ` (${o.odds.left}–${100 - o.odds.left})`}.
          </span>
          <span className="block">
            {o.team} comes to play {name(keeper)}
            {o.otherOdds && ` (${o.otherOdds.left}–${100 - o.otherOdds.left})`}.
          </span>
          {o.warnings.map((w) => (
            <span key={w} className="block font-semibold text-red-700 dark:text-red-300">
              ⚠ {w}
            </span>
          ))}
          {o.notes.map((n) => (
            <span key={n} className="block text-amber-800 dark:text-amber-300">
              {n}
            </span>
          ))}
          {from && gameLocked(from) && <span className="mt-1 block text-zinc-500">All four teams&apos; coaches are asked to confirm again.</span>}
        </>
      ),
      confirmLabel: "Swap",
    });
    if (!ok) return;
    start(async () => {
      const r = await swapOpponentAction(was.game, was.team, o.matchupId, o.teamId);
      endSwap();
      if (!r.ok) return setNote({ tone: "red", lines: [r.message] });
      setNote({
        tone: r.warnings.length ? "red" : "green",
        lines: [`${r.team} moved into ${r.into}'s game and now plays ${r.opponent}; ${r.into} plays ${r.keeper} in its place.${from && gameLocked(from) ? " Their coaches confirm again." : ""}`, ...r.warnings.map((w) => `⚠ ${w}`)],
      });
      router.refresh();
    });
  };

  const flipHome = (g: Game) => {
    if (readOnly) return setNote({ tone: "red", lines: [VIEW_ONLY] });
    if (dirty || !g.id) return setNote({ tone: "red", lines: ["Save or undo your changes first, then switch home and away."] });
    // Shown at once (the home team on the left), saved behind it; put back if the save is refused.
    const before = games;
    setGames(games.map((x) => (x.key === g.key ? { ...x, a: x.b, b: x.a, home: "a" } : x)));
    announce([{ id: g.id, home: g.b, away: g.a }]); // the board shows the home team on the left
    start(async () => {
      const r = await switchHome(g.id!);
      if (!r.ok) {
        setGames(before);
        return setNote({ tone: "red", lines: [r.message] });
      }
      const home = g.home === "b" ? g.a : g.b;
      const away = g.home === "b" ? g.b : g.a;
      setNote({
        tone: "green",
        lines: [`${home ? `${team.get(home)?.name ?? "That team"} is home now` : `TBD is home now: ${team.get(away!)?.name ?? "the team"} visits`}.${r.placed ? " The game stays where it is on the Grid: move it to their gym if needed." : ""}`],
      });
      router.refresh();
    });
  };

  const save = (now: Game[] = games) =>
    start(async () => {
      // A game with one team plays TBD.
      const list = now.filter((g) => g.a || g.b).map((g) => [g.a ?? g.b!, g.a && g.b ? g.b : null] as [string, string | null]);
      const r = await saveMatchups(programId, day, divisionId, list);
      setNote(
        r.ok
          ? { tone: "green", lines: [`Saved ${r.saved} matchup${r.saved === 1 ? "" : "s"}.`] }
          : { tone: "red", lines: [r.message] },
      );
      if (r.ok) router.refresh();
    });

  // A division's REC and COMP matchups are created (and cleared) separately.
  const made = (l: string) => initial.some((g) => [g.a, g.b].some((id) => id && team.get(id)?.level === l));
  const create = async (level: string) => {
    if (
      made(level) &&
      !(await confirm({
        title: `Create ${division}'s ${level} matchups again?`,
        message: `The app pairs the ${level} teams again, replacing these ${level} matchups for this day.`,
        confirmLabel: "Create again",
      }))
    )
      return;
    setWorking(`create ${level}`);
    start(async () => {
      const r = await createMatchups(programId, day, divisionId, level);
      if (!r.ok) return setNote({ tone: "red", lines: [r.message] });
      setNote({
        tone: "green",
        lines: [
          `${r.created} ${level} matchup${r.created === 1 ? "" : "s"} created.`,
          ...r.tbd,
          ...r.short,
          ...r.repeats.map((x) => `Played before: ${x}`),
        ],
      });
      router.refresh();
    });
  };

  const fill = (g: Game, id: string | null) =>
    start(async () => {
      setNote(null);
      const r = await fillTbd(g.id!, id);
      if (!r.ok) return setNote({ tone: "red", lines: [r.message] });
      router.refresh();
    });
  const has = (["REC", "COMP"] as const).filter((l) => teams.some((t) => t.level === l) || games.some((g) => levelOf(g) === l));
  // Clear: every matchup of that level here that isn't on the grid (or published).
  const clearable = (l: string) => (published.includes(l) ? 0 : initial.filter((g) => !g.placed && levelOf(g) === l).length);
  const clear = async (level: string) => {
    const n = clearable(level);
    const onGrid = initial.filter((g) => g.placed && levelOf(g) === level).length;
    if (
      !(await confirm({
        title: `Clear ${division}'s ${level} matchups for this day?`,
        message: `${n} ${level} matchup${n === 1 ? "" : "s"} not on the schedule grid ${n === 1 ? "is" : "are"} cleared; the teams go back to the Sandbox.${onGrid ? ` ${onGrid} already on the grid stay${onGrid === 1 ? "s" : ""}.` : ""}`,
        confirmLabel: `Clear ${level} matchups`,
      }))
    )
      return;
    setWorking(`clear ${level}`);
    start(async () => {
      setNote(null);
      const r = await clearMatchups(programId, day, divisionId, level);
      if (!r.ok) return setNote({ tone: "red", lines: [r.message] });
      setNote({ tone: "green", lines: [`${r.cleared} ${level} matchup${r.cleared === 1 ? "" : "s"} cleared${r.kept ? `; ${r.kept} stayed (on the grid or published)` : ""}.`] });
      router.refresh();
    });
  };

  return (
    // data-live-busy: a team picked, a change not saved or one saving: the page's live refresh waits (app/LiveRefresh.tsx).
    <div className="space-y-3" data-live-busy={picked || dirty || busy || dragging ? "" : undefined}>
      {touch.ghost}
      {published.length > 0 && teams.some((t) => locked(t.id)) && (
        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">🔒 {published.join(" and ")} published: those games stay as they are until you unpublish them.</p>
      )}
      <p className="text-xs text-zinc-500">
        Tap a team to see who it already plays; drag it to change a matchup (on a phone, press and hold, then slide). Each change is saved at once and shows on the Grid. Drop on a team to swap them; on the other side of its own game (its opponent or TBD) to switch home and away. While you drag, teams it
        already plays light up: <span className="font-semibold text-amber-700 dark:text-amber-300">amber</span> on another Game
        Day, <span className="font-semibold text-red-600 dark:text-red-400">red</span> today.
      </p>
      {has.map((level) => {
        // Grouped by grade (Earl, Dec 13: make it clear who they should be playing): each grade's own games, then
        // games between grades (e.g. "2nd vs 3rd"). Dragging still works across grades. Within a grade, a game
        // still playing TBD (one side empty) goes to the bottom (Earl, Dec 6); the rest keep their order.
        const gradesOf = (g: Game) => [...new Set([g.a, g.b].map((id) => (id ? team.get(id)?.grade : undefined)).filter((x): x is number => x !== undefined))].sort((x, y) => x - y);
        const rank = (g: Game) => { const gs = gradesOf(g); return gs.length ? gs[0] * 100 + (gs.length > 1 ? 50 + gs[gs.length - 1] : 0) : 9999; };
        const list = games
          .filter((g) => levelOf(g) === level)
          .sort((x, y) => rank(x) - rank(y) || Number(!x.a !== !x.b) - Number(!y.a !== !y.b));
        const groupOf = (g: Game) => { const gs = gradesOf(g); return gs.length ? gs.map(gradeName).join(" vs ") : "No grade"; };
        const grouped = new Set(list.map(groupOf)).size > 1;
        return (
      <section key={level} className="space-y-2">
      <h4 className="flex items-center gap-2 text-sm font-semibold">
        <LevelTag level={level} />
        <span className="font-normal text-zinc-500">
          {list.length} matchup{list.length === 1 ? "" : "s"}
        </span>
        <FairCount games={list} team={team} edge={piEdge} />
      </h4>
      <ul className="space-y-1">
        {list.map((g, i) => {
          const head = grouped && (i === 0 || groupOf(list[i - 1]) !== groupOf(g)) ? groupOf(g) : null;
          const met = g.a && g.b ? otherDays[pairKey(g.a, g.b)] : undefined;
          const twice = (g.a || g.b) && dupes.has(gameKey(g));
          const one = !g.a !== !g.b; // one team: plays TBD
          const wrong = g.wrong;
          const odds = oddsOf(g.a ? team.get(g.a) : undefined, g.b ? team.get(g.b) : undefined, piEdge);
          return (
            <Fragment key={g.key}>
            {head && (
              <li className={`flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-wide text-scenic-navy dark:text-sky-300 ${i ? "pt-3" : ""}`}>
                <span>{head.includes(" vs ") ? `${head} (between grades)` : head === "K" ? "Kindergarten" : `${head} grade`}</span>
                <span className="font-normal normal-case text-zinc-500">
                  {list.filter((x) => groupOf(x) === head).length} game{list.filter((x) => groupOf(x) === head).length === 1 ? "" : "s"}
                </span>
                <span className="h-px flex-1 bg-zinc-200 dark:bg-white/10" />
              </li>
            )}
            <li
              data-matchup={g.id}
              className={`rounded-lg p-1 ${
                g.id && g.id === lit
                  ? "animate-pulse bg-yellow-200 ring-4 ring-orange-500 dark:bg-yellow-400/30"
                  : wrong
                    ? "bg-red-50 ring-1 ring-red-300 dark:bg-red-500/10"
                    : twice
                      ? "bg-red-100 ring-2 ring-red-500 dark:bg-red-500/20"
                      : met
                        ? "bg-orange-100 ring-2 ring-orange-500 dark:bg-orange-500/20"
                        : odds !== null
                          ? FAIR_BOX[fairness(odds)]
                          : "bg-zinc-50 dark:bg-white/5"
              }`}
            >
              {/* A tag only when something needs attention: REC against COMP (an old game: no longer allowed), the pair meets on another Game Day, or twice today. */}
              {wrong && <p className="mb-1 px-1 text-[11px] font-semibold text-red-700 dark:text-red-300">⚠ To correct: {wrong}</p>}
              {/* The pair plays again: a solid bar across the whole game (Earl, Dec 10: the small tag was missed). */}
              {(twice || met) && (
                <p className={`mb-2 rounded-md px-2 py-1 text-center text-sm font-bold text-white ${twice ? "bg-red-600" : "bg-orange-600"}`}>
                  {twice ? (one ? "⚠ TBD TWICE TODAY" : "⚠ SAME GAME TWICE TODAY") : "🔁 REPEAT GAME"}
                  {met && ` · also play ${met.map(shortDay).join(", ")}`}
                </p>
              )}
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-1.5">
                {(["a", "b"] as const).map((side, j) => {
                  const id = `${g.key}:${side}`;
                  const who = g[side];
                  return (
                    <div key={side} className="contents">
                      {j === 1 && (
                        <span className="flex flex-col items-center self-center">
                          <span className="text-xs font-semibold text-zinc-400">vs</span>
                          <Odds a={g.a ? team.get(g.a) : undefined} b={g.b ? team.get(g.b) : undefined} edge={piEdge} />
                          {g.a && g.b && !g.fill && team.get(g.a)?.level !== team.get(g.b)?.level && (
                            <span className="mt-0.5 whitespace-nowrap rounded bg-zinc-100 px-1 text-[10px] font-semibold text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
                              REC vs COMP
                            </span>
                          )}
                        </span>
                      )}
                      <div {...dropProps(id)} className={`relative flex min-h-10 min-w-0 flex-col rounded-md p-0.5 ${ring(id)}`}>
                        {who ? (
                          <>
                            {chip(who, id)}
                            <span className="mt-0.5 flex items-center justify-between gap-1">
                            {/* ⇄ Swap moves this team into another game, nothing else about the games changing (Dec 13); published or not, once saved. */}
                            {g.id && g.a && g.b && !g.fill && !dirty && !readOnly && (!swapFor || swapWith?.has(who) || (swapFor.game === g.id && swapFor.team === who)) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const on = swapFor?.game === g.id && swapFor?.team === who;
                                  if (on) return endSwap();
                                  // In swap mode, another team's ⇄ Swap trades places with it (after a confirmation).
                                  const cand = swapFor ? swapWith?.get(who) : undefined;
                                  if (cand) return void doSwap(cand);
                                  if (swapFor) return setNote({ tone: "red", lines: ["That team can't trade places here. Tap the first team's ⇄ Swap again to stop."] });
                                  startSwap(g.id!, who);
                                }}
                                className={`rounded-full px-2 text-[11px] font-semibold ring-1 ${
                                  swapFor?.game === g.id && swapFor?.team === who
                                    ? "bg-scenic-navy text-white ring-scenic-navy"
                                    : swapFor && swapWith?.has(who)
                                      ? "bg-scenic-navy/90 text-white ring-scenic-navy"
                                      : "bg-white text-scenic-navy ring-scenic-navy/40 dark:bg-zinc-900 dark:text-sky-300"
                                }`}
                              >
                                {swapFor?.game === g.id && swapFor?.team === who ? "⇄ Stop" : swapFor && swapWith?.has(who) ? "⇄ Swap here" : "⇄ Swap"}
                              </button>
                            )}
                            {/* 🕒 Requests: the team's schedule requests and the League's blocks that day, changed in place (Dec 13). */}
                            {who !== TBD && team.has(who) && !readOnly && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const on = reqFor?.game === g.key && reqFor?.team === who;
                                  setReqFor(on ? null : { game: g.key, team: who });
                                }}
                                className={`ml-auto rounded-full px-2 text-[11px] font-semibold ring-1 ${
                                  reqFor?.game === g.key && reqFor?.team === who
                                    ? "bg-violet-700 text-white ring-violet-700"
                                    : "bg-white text-violet-700 ring-violet-400/60 dark:bg-zinc-900 dark:text-violet-300"
                                }`}
                                aria-label={`Schedule requests: ${team.get(who)?.name ?? "team"}`}
                                title="Schedule requests and League blocks"
                              >
                                🕒
                              </button>
                            )}
                            </span>
                          </>
                        ) : one && g.id && g.tbd && !dirty && !gameLocked(g) && !busy ? (
                          <FillPicker team={(g.a ?? g.b)!} teams={everyone} division={division} games={games} fills={fills} otherDays={otherDays} onPick={(id) => fill(g, id)} />
                        ) : one && !gameLocked(g) && !busy ? (
                          // Not saved yet: pick one of this division's teams to play here (moved in, as if dropped; then Save).
                          <span className="block px-1 py-1 text-center text-xs">
                            <span className="font-semibold text-zinc-600 dark:text-zinc-300">TBD</span>
                            <select
                              aria-label="A team to play here"
                              onClick={(e) => e.stopPropagation()}
                              value=""
                              onChange={(e) => {
                                const pickTeam = e.target.value;
                                if (!pickTeam) return;
                                const inGame = games.find((x) => x.a === pickTeam || x.b === pickTeam);
                                act({ team: pickTeam, from: inGame ? `${inGame.key}:${inGame.a === pickTeam ? "a" : "b"}` : "sandbox" }, id);
                              }}
                              className={pickCls}
                            >
                              <option value="">Pick a team…</option>
                              {/* Its own level first, then the other level (REC vs COMP by hand, Earl Dec 13). */}
                              {[true, false].map((own) =>
                                teams
                                  .filter((x) => x.id !== (g.a ?? g.b) && (x.level === team.get((g.a ?? g.b)!)?.level) === own)
                                  .map((x) => (
                                    <option key={x.id} value={x.id}>
                                      {x.name}
                                      {own ? "" : ` · ${x.level}`}
                                      {placed(x.id) < x.need ? " · in the Sandbox" : ""}
                                    </option>
                                  )),
                              )}
                            </select>
                          </span>
                        ) : one ? (
                          <span className="block px-1 py-1 text-center text-xs">
                            <span className="font-semibold text-zinc-600 dark:text-zinc-300">TBD</span>
                            <span className="block text-[11px] text-zinc-400">Drop an opponent</span>
                          </span>
                        ) : (
                          <span className="block px-1 py-2 text-center text-xs text-zinc-400">Drop an opponent</span>
                        )}
                        {who && g.fill === who && (
                          <span className="mt-0.5 flex items-center justify-between gap-1 px-1 text-[11px] text-violet-700 dark:text-violet-300">
                            {/* Its level: the team it was made for (the other side). */}
                            <span>
                              Extra game{" "}
                              {(() => {
                                const level = team.get(g.fill === g.a ? (g.b ?? "") : (g.a ?? ""))?.level;
                                return level ? <LevelTag level={level} className="align-[1px]" /> : null;
                              })()}
                            </span>
                            {g.id && !dirty && !gameLocked(g) && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  fill(g, null);
                                }}
                                className="font-semibold text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
                              >
                                Back to TBD
                              </button>
                            )}
                          </span>
                        )}
                        {/* Home: its share of home games this season ("66% H"). Away and home in under 25% of its games though it
                            can host: the same, in red. */}
                        {(() => {
                          const r = who ? homeRate[who] : undefined;
                          const pct = r?.canHost ? (r.pct ?? null) : null; // no home gym for it: no share to show
                          if (g.home === side)
                            return (
                              <span
                                title={pct === null ? "Home team" : `Home team: home in ${pct}% of its games this season`}
                                className="pointer-events-none absolute -top-1.5 -right-1 rounded-full bg-emerald-600 px-1.5 text-[10px] leading-4 font-bold text-white"
                              >
                                {pct === null ? "H" : `${pct}% H`}
                              </span>
                            );
                          if (g.home && who && r?.canHost && pct !== null && pct < 25)
                            return (
                              <span
                                title={`Away, and home in only ${pct}% of its games this season`}
                                className="pointer-events-none absolute -top-1.5 -right-1 rounded-full bg-red-600 px-1.5 text-[10px] leading-4 font-bold text-white"
                              >
                                {pct}% H
                              </span>
                            );
                          return null;
                        })()}
                      </div>
                    </div>
                  );
                })}
              </div>
              {reqFor && reqFor.game === g.key && (
                <RequestPanel
                  key={reqFor.team}
                  teamId={reqFor.team}
                  name={team.get(reqFor.team)?.name ?? "Team"}
                  day={day}
                  onClose={() => setReqFor(null)}
                  onOff={(id, off) => setOffFix((m) => new Map(m).set(id, off))}
                />
              )}
            </li>
            </Fragment>
          );
        })}
      </ul>
      {!dirty && !readOnly && !published.includes(level) && (
        <div className="flex flex-col gap-2">
          {teams.some((x) => x.level === level) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => create(level)}
              className="flex-1 rounded-lg bg-scenic-navy px-3 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
            >
              {busy && working === `create ${level}` ? "Working…" : `Create ${level} matchups${made(level) ? " again" : ""}`}
            </button>
          )}
          {clearable(level) > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => clear(level)}
              className="flex-1 rounded-lg px-3 py-2 text-sm font-semibold text-red-600 ring-1 ring-red-600/30 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-500/10"
            >
              {busy && working === `clear ${level}` ? "Working…" : `Clear ${level} matchups (${clearable(level)})`}
            </button>
          )}
        </div>
      )}
      {/* This level's Sandbox: its teams not in a matchup (REC and COMP are scheduled apart; nothing stops mixing them). */}
      <section {...dropProps("sandbox")} className={`rounded-xl p-2 ${ring("sandbox")} bg-amber-50/50 dark:bg-amber-500/5`}>
        <h4 className="mb-1.5 flex items-baseline justify-between gap-2 text-sm font-semibold">
          <span className="flex items-center gap-1.5">
            <LevelTag level={level} /> Sandbox
          </span>
          <span className="text-xs font-normal text-zinc-500">{level} teams not in a matchup</span>
        </h4>
        {/* TBD: drag it into the New game box for a game across levels, grades or divisions. */}
        <button
          type="button"
          draggable={!readOnly}
          onDragStart={(e) => e.dataTransfer.setData("text/plain", JSON.stringify({ team: TBD, from: "sandbox" }))}
          {...(readOnly ? {} : touch.source(JSON.stringify({ team: TBD, from: "sandbox" }), "TBD"))}
          onClick={(e) => e.stopPropagation()}
          className={`mb-1.5 cursor-grab rounded-md border border-dashed px-3 py-1 text-sm font-semibold active:cursor-grabbing ${picked?.team === TBD ? "border-scenic-navy bg-scenic-navy text-white" : "border-zinc-400 bg-white text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300"}`}
        >
          TBD
        </button>
        {sandbox.some((x) => x.level === level) ? (
          <div className="flex flex-wrap gap-1.5">
            {sandbox
              .filter((x) => x.level === level)
              .map((t) => (
                <div key={t.id} className="flex max-w-full min-w-0 items-center gap-1">
                  {chip(t.id, "sandbox")}
                  {t.need - placed(t.id) > 1 && <span className="text-[11px] text-zinc-500">×{t.need - placed(t.id)}</span>}
                </div>
              ))}
          </div>
        ) : (
          <p className="text-xs text-zinc-400">Every {level} team has its games. Drop a team here to take it out of a game.</p>
        )}
      </section>
      {/* This level's New game box, under its Sandbox. */}
      <div
        {...dropProps(`new-${level}`)}
        className={`rounded-xl border border-dashed border-zinc-300 p-2 text-center text-xs text-zinc-500 dark:border-white/20 ${ring(`new-${level}`)}`}
      >
        {manual === level ? (
          <NewGame
            teams={teams}
            everyone={everyone}
            division={division}
            published={published}
            fills={fills}
            games={games}
            otherDays={otherDays}
            busy={busy}
            onCancel={() => setManual(null)}
            onAdd={(a, b) =>
              start(async () => {
                setNote(null);
                const r = await addGame(programId, day, divisionId, a, b);
                if (!r.ok) return setNote({ tone: "red", lines: [r.message] });
                setManual(null);
                router.refresh();
              })
            }
          />
        ) : (
          `+ Drop a ${level} team, or TBD, here to start a new game`
        )}
      </div>
      </section>
        );
      })}
      {note && (
        <Alert tone={note.tone}>
          {note.lines.map((l) => (
            <span key={l} className="block">
              {l}
            </span>
          ))}
        </Alert>
      )}
      <div className="flex gap-2">
        {dirty && (
          <>
            <button
              type="button"
              disabled={busy || dupes.size > 0}
              onClick={() => save()}
              className="flex-1 rounded-lg bg-scenic-navy px-3 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setGames(start0);
                setPicked(null);
                setNote(null);
              }}
              className="rounded-lg px-3 py-2 text-sm font-semibold text-zinc-600 ring-1 ring-zinc-950/10 dark:text-zinc-300 dark:ring-white/15"
            >
              Undo
            </button>
          </>
        )}
      </div>
      {dirty && games.some((g) => !g.a || !g.b) && (
        <p className="text-xs text-zinc-500">A game with one team is saved against TBD.</p>
      )}
      {dialog}
    </div>
  );
}

// The teams a game against `team` can be filled in with: any level, grade or division. Its own division first (its level, then the
// other), then the rest by division; teams that already filled in for a TBD last, saying when. Not teams it already plays that day.
function TeamOptions({
  team,
  teams,
  division,
  games,
  fills,
  otherDays,
}: {
  team: string | null;
  teams: BoardTeam[];
  division: string;
  games: Game[];
  fills: Record<string, string[]>;
  otherDays: Record<string, string[]>;
}) {
  const me = teams.find((t) => t.id === team);
  const plays = (id: string) => games.some((g) => (g.a === team && g.b === id) || (g.a === id && g.b === team));
  // Who can fill in: any team of its own division (Earl, Dec 7), else the same gender (a Coed division plays either) a grade
  // above or below at most; REC or COMP; never a team it already plays (today or another Game Day). The server checks it again.
  const fits = (t: BoardTeam) =>
    !me ||
    ((t.division === me.division ||
      ((t.gender === me.gender || t.gender === "Coed" || me.gender === "Coed") && Math.abs((t.grade ?? 0) - (me.grade ?? 0)) <= 1)) &&
      !otherDays[pairKey(me.id, t.id)]);
  const list = teams.filter((t) => t.id !== team && !plays(t.id) && fits(t)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const met = alreadyPlays(team, teams, games, otherDays);
  const used = list.filter((t) => fills[t.id]?.length);
  const fresh = list.filter((t) => !fills[t.id]?.length);
  const own = me?.level ?? "REC";
  const groups = new Map<string, BoardTeam[]>();
  for (const t of fresh) groups.set(`${t.division} ${t.level}`, [...(groups.get(`${t.division} ${t.level}`) ?? []), t]);
  const rank = (k: string) => (k === `${division} ${own}` ? 0 : k.startsWith(`${division} `) ? 1 : 2);
  const order = [...groups.keys()].map((k) => ({ k, i: teams.findIndex((t) => `${t.division} ${t.level}` === k) })).sort((x, y) => rank(x.k) - rank(y.k) || x.i - y.i || 0);
  const option = (t: BoardTeam, note = "") => {
    const met = team ? otherDays[pairKey(team, t.id)] : undefined;
    return (
      <option key={t.id} value={t.id}>
        {t.name} ({t.level}){met ? ` · plays them ${met.map(shortDay).join(", ")}` : ""}
        {note}
      </option>
    );
  };
  return (
    <>
      {order.map(({ k }) => (
        <optgroup key={k} label={k}>
          {groups.get(k)!.map((t) => option(t))}
        </optgroup>
      ))}
      {used.length > 0 && (
        <optgroup label="Already filled in for a TBD">{used.map((t) => option(t, ` · ${t.division} · filled in ${fills[t.id].map(shortDay).join(", ")}`))}</optgroup>
      )}
      {/* Who it already plays (Earl, Dec 17: Pickett's list didn't say): shown, greyed, with the day. Not pickable. */}
      {met.length > 0 && (
        <optgroup label="Already plays (not allowed)">
          {met.map((m) => (
            <option key={m.t.id} value="" disabled>
              {m.t.name} · {m.days}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

// The teams `team` already plays: other Game Days (with the dates) and this one, by name.
function alreadyPlays(team: string | null, teams: BoardTeam[], games: Game[], otherDays: Record<string, string[]>) {
  if (!team) return [];
  return teams
    .filter((t) => t.id !== team)
    .map((t) => {
      const days = [...(otherDays[pairKey(team, t.id)] ?? []).map(shortDay)];
      if (games.some((g) => (g.a === team && g.b === t.id) || (g.a === t.id && g.b === team))) days.push("this day");
      return { t, days: days.join(", ") };
    })
    .filter((m) => m.days)
    .sort((a, b) => a.t.name.localeCompare(b.t.name, undefined, { numeric: true }));
}

const pickCls = "mt-0.5 block w-full min-w-0 rounded-md bg-white px-1 py-1 text-xs ring-1 ring-zinc-950/15 dark:bg-zinc-900 dark:ring-white/15";

// A TBD's slot: pick a team to play an extra game.
function FillPicker({ onPick, ...p }: Omit<Parameters<typeof TeamOptions>[0], "team"> & { team: string; onPick: (id: string) => void }) {
  return (
    // Only the list catches a tap: the rest of the box still takes a team (its own team: home and away switch).
    <span className="block px-1 py-1 text-center text-xs">
      <span className="font-semibold text-zinc-600 dark:text-zinc-300">TBD</span>
      <select onClick={(e) => e.stopPropagation()} aria-label={`A team to play ${p.teams.find((t) => t.id === p.team)?.name ?? "this team"}`} value="" onChange={(e) => e.target.value && onPick(e.target.value)} className={pickCls}>
        <option value="">Pick a team…</option>
        <TeamOptions {...p} />
      </select>
      {(() => {
        const met = alreadyPlays(p.team, p.teams, p.games, p.otherDays);
        return met.length > 0 ? (
          <span className="mt-0.5 block text-left text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
            Already plays: {met.map((m) => `${m.t.name} (${m.days})`).join("; ")}
          </span>
        ) : null;
      })()}
    </span>
  );
}

// A game made by hand (TBD in the New game box): a team of this division, against any team playing that day (or TBD for now).
function NewGame({
  teams,
  everyone,
  published,
  busy,
  onAdd,
  onCancel,
  ...rest
}: Omit<Parameters<typeof TeamOptions>[0], "team" | "teams"> & {
  teams: BoardTeam[];
  everyone: BoardTeam[];
  published: string[];
  busy: boolean;
  onAdd: (a: string, b: string | null) => void;
  onCancel: () => void;
}) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const mine = teams.filter((t) => !published.includes(t.level));
  return (
    <div className="space-y-2 text-left" onClick={(e) => e.stopPropagation()}>
      <p className="font-semibold text-zinc-700 dark:text-zinc-200">New game, any level, grade or division</p>
      <label className="block">
        {rest.division} team
        <select value={a} onChange={(e) => (setA(e.target.value), setB(""))} className={pickCls}>
          <option value="">Pick a team…</option>
          {(["REC", "COMP"] as const).map((l) => {
            const of = mine.filter((t) => t.level === l);
            return (
              of.length > 0 && (
                <optgroup key={l} label={l}>
                  {of.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              )
            );
          })}
        </select>
      </label>
      <label className="block">
        Against
        <select value={b} disabled={!a} onChange={(e) => setB(e.target.value)} className={`${pickCls} disabled:opacity-50`}>
          <option value="">TBD for now</option>
          {a && <TeamOptions {...rest} team={a} teams={everyone} />}
        </select>
      </label>
      <div className="flex items-center gap-3">
        <button type="button" disabled={busy || !a} onClick={() => onAdd(a, b || null)} className="rounded-lg bg-scenic-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
          {busy ? "Adding…" : "Add the game"}
        </button>
        <button type="button" onClick={onCancel} className="text-xs font-medium text-zinc-500">
          Cancel
        </button>
      </div>
    </div>
  );
}
