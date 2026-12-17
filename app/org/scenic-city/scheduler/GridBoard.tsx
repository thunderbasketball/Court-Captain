"use client";

import { CoachBadge, LevelTag, TeamName, type CoachTag } from "../../../ui";
import { UnusedCheckbox } from "./UnusedGyms";
import { ChatIcon, GymTextPanel } from "./GymText";
import { useEffect, useRef, useState, useTransition } from "react";
import { askedLabel } from "./asked-label";
import { joinDivisions } from "./division-label";
import { onGameChanges, onShowDivision, onShowTeam, openDivision, showGame } from "./board-events";
import { useRouter } from "next/navigation";
import { Alert, useConfirm } from "../../../client-ui";
import { placeGame, unscheduleGym } from "../actions";
import { useTouchDrag } from "../../../touch-drag";

export type GridTeam = {
  id: string;
  name: string;
  partnerId: string | null;
  group: string;
  division: string;
  from: string;
  grade: number; // its grade group's grade, for sorting youngest first
  level: string; // REC or COMP
  coach?: CoachTag; // its coach has another team playing that day
  people?: string[]; // its coaches (Head and Assistant): one person is never at two games at once
  off?: { label: string; start: number; end: number }[]; // schedule request: times it asked not to play (minutes)
};
export type GridGame = {
  id: string;
  divisionId: string;
  home: GridTeam | null; // the home team: the game belongs at its school's or organization's gym (null: TBD)
  away: GridTeam | null; // null: TBD (one of the two is always a team)
  league: string | null;
  court: string | null;
  starts: string | null;
  locked: boolean; // published: it can't be moved
  level: string; // the game's: REC are placed first
  wrong: string | null; // to correct: a team changed grade or level after it was made
};
export type GridGymView = {
  key: string;
  name: string;
  host: string;
  hostId: string;
  address: string | null;
  opens: string;
  closes: string;
  courts: { id: string; name: string; starts: string; ends: string; divisions: string[] | null }[]; // divisions: only these (null: any)
  blocks: [string, string][];
};

// A team's schedule request beside its name, in parentheses (askedLabel joins back-to-back times; Earl, Dec 7).
function AskedTag({ t, light = false }: { t: GridTeam; light?: boolean }) {
  if (!t.off?.length) return null;
  const times = askedLabel(t.off);
  return (
    <span title={`Schedule request: not ${times}`} className={`ml-0.5 font-semibold ${light ? "text-white" : "text-violet-700 dark:text-violet-300"}`}>
      (not {times})
    </span>
  );
}

// Boys' games blue, Girls' pink, Coed (Pre-K) lime (the division name starts with the gender).
const genderCls = (x: GridGame) => {
  const d = (x.home ?? x.away)!.division;
  return d.startsWith("Girls")
    ? "bg-pink-50 ring-pink-300 dark:bg-pink-500/15 dark:ring-pink-400/40"
    : d.startsWith("Coed")
      ? "bg-lime-50 ring-lime-400 dark:bg-lime-500/15 dark:ring-lime-400/40"
      : "bg-sky-50 ring-sky-300 dark:bg-sky-500/15 dark:ring-sky-400/40";
};
// The game's level: REC or COMP, or both (orange) when a REC team plays a COMP team.
function GameLevel({ x }: { x: GridGame }) {
  const levels = [...new Set([x.home, x.away].flatMap((t) => (t ? [t.level] : [])))];
  if (levels.length === 1) return <LevelTag level={levels[0]} />;
  return <span className="inline-block rounded bg-orange-500 px-1 text-[10px] leading-4 font-bold text-white">REC/COMP</span>;
}
// An empty slot's look: idle (nothing picked), or what it says about the picked game.
const SLOT = {
  idle: "border-zinc-300 dark:border-white/15",
  fits: "border-emerald-500 bg-emerald-100 dark:border-emerald-400 dark:bg-emerald-500/25",
  open: "border-zinc-400 bg-white dark:border-white/30 dark:bg-zinc-900",
  tight: "border-yellow-500 bg-yellow-100 dark:border-yellow-400 dark:bg-yellow-500/20",
  away: "border-amber-400 bg-amber-50 dark:border-amber-400/60 dark:bg-amber-500/10",
  clash: "border-red-400 bg-red-50 dark:bg-red-500/10",
  barred: "border-red-500 bg-red-200 dark:border-red-400 dark:bg-red-500/30",
} as const;
const WHY = {
  fits: "",
  open: "",
  tight: "text-yellow-900 dark:text-yellow-100",
  away: "text-amber-800 dark:text-amber-200",
  clash: "text-red-700 dark:text-red-300",
  barred: "text-red-900 dark:text-red-100",
} as const;
// TBD (no opponent yet) stands out wherever a game shows.
const TbdTag = () => (
  <span className="rounded bg-amber-400 px-1 text-[10px] leading-4 font-bold text-amber-950 ring-1 ring-amber-600/40">TBD</span>
);
const LOCKED = "That game is published, so it can't be moved. Unpublish its level for that day first.";
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
// The court is open for the whole block.
const isOpen = (c: { starts: string; ends: string }, [a, b]: [string, string]) =>
  toMin(c.starts) <= toMin(a) && toMin(b) <= toMin(c.ends);
const label = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

// The Grid's gyms, each collapsed (host, hours, courts, open slots). Expanded: a game slot per court and block. Drag a
// game (or tap it, then tap where it goes) from the gym's selection area (its home games not yet placed; when none,
// the games with no home gym) into an open slot, between slots, or back to a selection area to take it off the grid.
// Each move is saved at once, and checked on the server (open, free, neither team already playing then).
export function GridBoard({
  day,
  programId,
  gyms,
  games: initial,
  roster = [],
  minutes,
  divisions,
  wide = false,
  readOnly = false,
}: {
  readOnly?: boolean; // Admins and Owners: they see it (and can pick a game to see what fits); only Schedulers change it
  wide?: boolean; // Scheduler View: every gym open, side by side as the screen allows
  day: string; // YYYY-MM-DD: the Game Day (for its gyms' printable scoresheets)
  programId: string; // the program being scheduled (Unschedule all takes off only its games)
  gyms: GridGymView[];
  games: GridGame[];
  roster?: GridTeam[]; // every team playing that day, so a change in Matchups with a team not on the Grid yet shows at once
  minutes: number;
  divisions: Record<string, string>; // division id → "Boys 3rd–4th"
}) {
  const router = useRouter();
  const [games, setGames] = useState(initial);
  // After a save the page refreshes with the server's games: take them in without starting over, so open gyms stay
  // open.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setGames(initial);
  }
  // A change made in Matchups: redrawn here at once, with any team playing that day (Earl, Dec 7: before, a team with no game
  // on the Grid yet waited for the page's reload).
  useEffect(
    () =>
      onGameChanges((changes) =>
        setGames((list) => {
          const known = new Map([...roster, ...list.flatMap((x) => [x.home, x.away])].flatMap((t) => (t ? [[t.id, t] as const] : [])));
          const ok = (id: string | null) => id === null || known.has(id);
          return list.map((x) => {
            const c = changes.find((y) => y.id === x.id);
            if (!c || !ok(c.home) || !ok(c.away) || (!c.home && !c.away)) return x;
            return { ...x, home: c.home ? known.get(c.home)! : null, away: c.away ? known.get(c.away)! : null };
          });
        }),
      ),
    [roster],
  );
  const [opened, setOpened] = useState<Set<string>>(() => new Set(wide ? gyms.map((g) => g.key) : []));
  // A team tapped in Matchups: its games here light up (yellow), their gyms open, and the Scheduler View scrolls to the first.
  const [shown, setShown] = useState<{ team: string; at: number } | null>(null);
  useEffect(() => onShowTeam((s) => s.day === day && setShown(s.team ? { team: s.team, at: Date.now() } : null)), [day]);
  const [focus, setFocus] = useState<string | null>(() => openDivision(day)); // the division open in Matchups: the others' games greyed out
  useEffect(() => onShowDivision((d) => d.day === day && setFocus(d.division)), [day]);
  const [picked, setPicked] = useState<string | null>(null);
  // The game clicked (picked) lights up its matchup in Matchups; none picked, none lit.
  useEffect(() => showGame({ day, game: picked }), [day, picked]);
  // Shift-click (or Cmd/Ctrl-click) picks several games to move together.
  const [selected, setSelected] = useState<string[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState(false); // a slot was tapped with a game picked: say to drag instead
  const [busy2, start] = useTransition();
  // The gym whose Head Coaches list is open (💬 Text Head Coaches), or none.
  const [textGym, setTextGym] = useState<string | null>(null);
  const dayWords = `on ${new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}`;
  const [confirm, dialog] = useConfirm();
  const unschedule = async (g: GridGymView, n: number) => {
    if (
      !(await confirm({
        title: `Unschedule all games at ${g.name}?`,
        message: `${n} game${n === 1 ? "" : "s"} come${n === 1 ? "s" : ""} off this gym's courts for the day. The matchups stay, ready to place again. Published games stay where they are.`,
        confirmLabel: "Unschedule all",
      }))
    )
      return;
    setError(null);
    const off = games.filter((x) => onGrid(x) && !x.locked && courts.get(x.court!)?.gym.key === g.key).map((x) => ({ id: x.id, from: spotOf(x), to: null }));
    start(async () => {
      const r = await unscheduleGym(day, g.key, programId);
      if (!r.ok) return setError(r.message);
      if (off.length) remember({ label: `Unschedule all at ${g.name}`, moves: off });
      router.refresh();
    });
  };
  const active = dragging ?? picked ?? selected[0] ?? null;
  const hosts = new Set(gyms.map((g) => g.hostId));
  const courts = new Map(gyms.flatMap((g) => g.courts.map((c) => [c.id, { ...c, gym: g }] as const)));
  // On the grid: a court of an open gym at one of its block times (a game left off by a new game length isn't).
  const onGrid = (x: GridGame) => !!x.court && !!x.starts && !!courts.get(x.court)?.gym.blocks.some(([s]) => s === x.starts);
  const homeless = (x: GridGame) => !hosts.has(x.home?.partnerId ?? "");
  const isHome = (x: GridGame, hostId: string) => !!x.home && x.home.partnerId === hostId;
  // The court takes this game's division (Facilities → Courts; a court with none set takes any).
  const fits = (x: GridGame, court: string) => {
    const d = courts.get(court)?.divisions;
    return !d || d.includes(x.divisionId);
  };
  // Each game lasts its slot's length (Custom times can mix lengths); two games overlap when their times cross.
  const lengths = new Map(gyms.flatMap((g) => g.blocks.map(([b, e]) => [b, toMin(e) - toMin(b)] as const)));
  const lenOf = (s: string) => lengths.get(s) ?? minutes;
  const overlaps = (a: string, b: string) => toMin(a) < toMin(b) + lenOf(b) && toMin(b) < toMin(a) + lenOf(a);
  const at = (court: string, s: string) => games.find((x) => x.court === court && x.starts === s && onGrid(x));
  const ids = (x: GridGame) => [x.home, x.away].flatMap((t) => (t ? [t.id] : []));
  const people = (x: GridGame) => [x.home, x.away].flatMap((t) => t?.people ?? []);
  const sharesTeam = (x: GridGame, y: GridGame) => ids(x).some((n) => ids(y).includes(n));
  const sharesCoach = (x: GridGame, y: GridGame) => people(x).some((n) => people(y).includes(n));
  const shares = (x: GridGame, y: GridGame) => sharesTeam(x, y) || sharesCoach(x, y);
  // A placed game whose team or coach (Head or Assistant, or a bound team) has another game at the same time (as Matchups
  // warns): red on the Grid, with who's in both.
  const clashOf = (x: GridGame) => {
    if (!onGrid(x)) return null;
    const y = games.find((o) => o.id !== x.id && onGrid(o) && overlaps(o.starts!, x.starts!) && shares(x, o));
    // A placed game (published too) at a time one of its teams asked not to play, or the League blocked (Earl, Dec 6).
    if (!y) {
      const asked = askedOff(x, x.starts!);
      return asked ? `${asked} (schedule request)` : null;
    }
    const names = (g: GridGame) => [g.home, g.away].flatMap((t) => (t ? [t.name] : [])).join(" vs ");
    return `Same time as ${names(y)} (${courts.get(y.court!)?.gym.name ?? "another gym"}): ${sharesTeam(x, y) ? "a team" : "a coach"} plays in both`;
  };
  // Why the game being moved can't start then: one of its teams, or one of its coaches (Head or Assistant), already
  // has a game within a game length of this time.
  // Two games at different gyms: the time between them (the end of one to the start of the other), in games of length
  // `len`: under 1, back to back (red: not allowed); under 2, one game's break (yellow: allowed); else fine. Same gym: fine.
  type Place = { court: string; starts: string };
  const breakOf = (a: Place, b: Place, len: number) => {
    if (courts.get(a.court)?.gym.key === courts.get(b.court)?.gym.key) return Infinity;
    const gap = Math.max(toMin(b.starts) - (toMin(a.starts) + lenOf(a.starts)), toMin(a.starts) - (toMin(b.starts) + lenOf(b.starts)));
    return gap / len;
  };
  const tooClose = (a: Place, b: Place) => breakOf(a, b, lenOf(b.starts)) < 1;
  const busy = (s: string, court: string): "team" | "coach" | "team-far" | "coach-far" | null => {
    const g = active && games.find((x) => x.id === active);
    if (!g) return null;
    const near = games.filter((y) => y.id !== g.id && onGrid(y) && overlaps(y.starts!, s));
    if (near.some((y) => sharesTeam(g, y))) return "team";
    if (near.some((y) => sharesCoach(g, y))) return "coach";
    const far = games.filter((y) => y.id !== g.id && onGrid(y) && tooClose({ court: y.court!, starts: y.starts! }, { court, starts: s }));
    return far.some((y) => sharesTeam(g, y)) ? "team-far" : far.some((y) => sharesCoach(g, y)) ? "coach-far" : null;
  };
  // Only one game's break before or after a game of its team or coach at another gym (allowed, but tight).
  const tight = (s: string, court: string) => {
    const g = active && games.find((x) => x.id === active);
    return !!g && games.some((y) => y.id !== g.id && onGrid(y) && shares(g, y) && breakOf({ court: y.court!, starts: y.starts! }, { court, starts: s }, lenOf(s)) < 2);
  };
  // Schedule requests: a team in the game asked not to play then (the whole game must miss those blocks).
  const askedOff = (x: GridGame, s: string) => {
    for (const t of [x.home, x.away]) {
      const hit = (t?.off ?? []).filter((b) => toMin(s) < b.end && b.start < toMin(s) + lenOf(s));
      if (hit.length) return `${t!.name} asked not to play ${hit.map((b) => b.label).join(" or ")}`;
    }
    return null;
  };
  const moving = active ? games.find((x) => x.id === active) : undefined;
  // The gym's host the moving game belongs with: its home team's (null: no host open this day, so any gym is home).
  const homeHost = moving?.home && hosts.has(moving.home.partnerId ?? "") ? moving.home.partnerId : null;
  // No home gym for it: no host open, or none of its host's courts take its division. Then a slot it fits stays white.
  const noHomeGym = !!moving && (!homeHost || !gyms.some((g) => g.hostId === homeHost && g.courts.some((c) => fits(moving, c.id))));
  // What an empty, open slot says while a game is picked or dragged: it fits (green), it fits but isn't the home team's
  // gym (amber), or why it can't (red).
  type Slot = { tone: "fits" | "open" | "tight" | "away" | "clash" | "barred"; why?: string };
  const slotFor = (g: GridGymView, c: GridGymView["courts"][number], starts: string): Slot | null => {
    if (!moving || at(c.id, starts)) return null;
    if (!fits(moving, c.id)) return { tone: "barred", why: `${c.name} doesn't support ${divisions[moving.divisionId] ?? "this division"}` };
    const asked = askedOff(moving, starts);
    if (asked) return { tone: "clash", why: asked };
    const clash = busy(starts, c.id);
    if (clash === "team") return { tone: "clash", why: "A team in this game already plays then" };
    if (clash === "coach") return { tone: "clash", why: "A coach (or bound team) already has a game then" };
    if (clash === "team-far") return { tone: "clash", why: "Back to back: a team plays at another gym" };
    if (clash === "coach-far") return { tone: "clash", why: "Back to back: a coach (or bound team) is at another gym" };
    if (tight(starts, c.id)) return { tone: "tight", why: "One game's break: a team or coach is at another gym" };
    if (noHomeGym) return { tone: "open" };
    if (homeHost && g.hostId !== homeHost) return { tone: "away", why: "Fits, but not the home team's gym" };
    return { tone: "fits" };
  };
  // Every slot the moving game fits in, at its home team's gym.
  const fitCount = moving
    ? gyms.reduce(
        (n, g) =>
          n + g.blocks.reduce((m, b) => m + g.courts.filter((c) => isOpen(c, b) && ["fits", "open"].includes(slotFor(g, c, b[0])?.tone ?? "")).length, 0),
        0,
      )
    : 0;

  // Every possible conflict of the picked game (published or not; Admins too): what's wrong with where it is, and each
  // other game with one of its teams or coaches that day, how close (red: same time or back to back at another gym;
  // yellow: one game's break; gray: fine).
  type Conflict = { tone: "red" | "yellow" | "amber" | "gray"; text: string };
  const conflictsOf = (x: GridGame): Conflict[] => {
    const out: Conflict[] = [];
    const placed = onGrid(x);
    if (x.wrong) out.push({ tone: "red", text: `To correct: ${x.wrong}` });
    if (!x.home || !x.away) out.push({ tone: "amber", text: "No opponent yet (TBD)" });
    if (placed) {
      const c = courts.get(x.court!)!;
      if (!fits(x, c.id)) out.push({ tone: "red", text: `${c.gym.name} ${c.name} isn't approved for ${divisions[x.divisionId] ?? "this division"}` });
      const asked = askedOff(x, x.starts!);
      if (asked) out.push({ tone: "red", text: asked });
      const host = x.home && hosts.has(x.home.partnerId ?? "") ? x.home.partnerId : null;
      if (host && c.gym.hostId !== host) out.push({ tone: "amber", text: `Not at the home team's gym (${gyms.find((g) => g.hostId === host)?.host ?? "its host"})` });
    } else out.push({ tone: "gray", text: "Not on the grid yet" });
    const others = games
      .filter((y) => y.id !== x.id && onGrid(y) && shares(x, y))
      .sort((a, b) => toMin(a.starts!) - toMin(b.starts!));
    for (const y of others) {
      const who = sharesTeam(x, y) ? "Same team" : "Same coach";
      const where = `${label(y.starts!)}, ${gameLabel(y)} (${courts.get(y.court!)?.gym.name ?? "another gym"})`;
      if (!placed) {
        out.push({ tone: "gray", text: `${who}: ${where}` });
        continue;
      }
      const here = { court: x.court!, starts: x.starts! };
      const brk = breakOf({ court: y.court!, starts: y.starts! }, here, lenOf(x.starts!));
      if (overlaps(y.starts!, x.starts!)) out.push({ tone: "red", text: `${who} at the same time: ${where}` });
      else if (brk < 1) out.push({ tone: "red", text: `${who} back to back at another gym: ${where}` });
      else if (brk < 2) out.push({ tone: "yellow", text: `${who}, one game's break at another gym: ${where}` });
      else out.push({ tone: "gray", text: `${who}, no conflict: ${where}` });
    }
    return out;
  };

  // Undo: the last moves made here (newest last, up to 20), each with where its games were and went. Undo puts the newest
  // back, saved and checked on the server like any move; a game moved since (here or elsewhere) is left alone.
  type Spot = { court: string; starts: string } | null;
  type Step = { label: string; moves: { id: string; from: Spot; to: Spot }[] };
  const [undos, setUndos] = useState<Step[]>([]);
  const remember = (step: Step) => setUndos((u) => [...u.slice(-19), step]);
  const spotOf = (x: GridGame): Spot => (onGrid(x) ? { court: x.court!, starts: x.starts! } : null);
  const same = (a: Spot, b: Spot) => (a?.court ?? null) === (b?.court ?? null) && (a?.starts ?? null) === (b?.starts ?? null);
  const gameLabel = (x: GridGame) => `${x.home?.name ?? "TBD"} vs ${x.away?.name ?? "TBD"}`;
  function undoLast() {
    const step = undos.at(-1);
    if (!step || readOnly) return;
    setUndos((u) => u.slice(0, -1));
    setError(null);
    setPicked(null);
    setSelected([]);
    const now = step.moves.filter((m) => {
      const g = games.find((x) => x.id === m.id);
      return g && !g.locked && same(spotOf(g), m.to);
    });
    if (!now.length) return setError("Nothing to undo: those games were changed since.");
    const before = games;
    setGames(games.map((x) => {
      const m = now.find((y) => y.id === x.id);
      return m ? { ...x, court: m.from?.court ?? null, starts: m.from?.starts ?? null } : x;
    }));
    start(async () => {
      // Games leaving a slot first (back off the grid, or to their old slot after the others move away).
      const order = [...now].sort((a, b) => (a.from ? 1 : 0) - (b.from ? 1 : 0));
      for (const m of order) {
        const r = await placeGame(m.id, m.from);
        if (!r.ok) {
          setGames(before);
          setError(`Couldn't undo: ${r.message}`);
          break;
        }
      }
      router.refresh();
    });
  }
  useEffect(() => {
    // Ctrl+Z (Cmd+Z on a Mac) undoes too, unless typing in a box.
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) {
        if (!undos.length) return;
        e.preventDefault();
        undoLast();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function move(id: string, slot: { court: string; starts: string } | null) {
    setPicked(null);
    setDragging(null);
    setError(null);
    setHint(false);
    if (readOnly) return setError("View only: only Schedulers change the schedule.");
    const g = games.find((x) => x.id === id);
    if (!g) return;
    if (g.locked) return setError(LOCKED);
    if (slot && at(slot.court, slot.starts)) return setError("That slot already has a game. Move that game first.");
    if (slot && !fits(g, slot.court)) {
      const c = courts.get(slot.court)!;
      return setError(
        `${c.gym.name} ${c.name} isn't approved for ${divisions[g.divisionId] ?? "this division"} (Facilities → Courts).`,
      );
    }
    if (!slot && !onGrid(g)) return;
    const before = games;
    const step: Step = { label: gameLabel(g), moves: [{ id, from: spotOf(g), to: slot }] };
    setGames(games.map((x) => (x.id === id ? { ...x, court: slot?.court ?? null, starts: slot?.starts ?? null } : x)));
    start(async () => {
      const r = await placeGame(id, slot);
      if (!r.ok) {
        setGames(before);
        setError(r.message);
      } else {
        remember(step);
        router.refresh();
      }
    });
  }

  // Several games at once: dropped on a slot, they fill that court's open blocks from there on (skipping blocks that are
  // taken, closed, or when one of the game's teams already plays); dropped on a selection area, they all come off the
  // grid. Each is saved (and checked on the server) one after another.
  function moveMany(list: string[], slot: { court: string; starts: string } | null) {
    setPicked(null);
    setDragging(null);
    setSelected([]);
    setError(null);
    setHint(false);
    if (readOnly) return setError("View only: only Schedulers change the schedule.");
    const moving = games.filter((x) => list.includes(x.id) && !x.locked); // in the list's order: REC youngest first, then COMP
    if (!moving.length) return;
    const plan = new Map<string, { court: string; starts: string } | null>();
    if (!slot) for (const g of moving) if (onGrid(g)) plan.set(g.id, null);
    if (slot) {
      const c = courts.get(slot.court);
      if (!c) return;
      const times = c.gym.blocks
        .map(([b]) => b)
        .filter((b) => b >= slot.starts && toMin(b) >= toMin(c.starts) && toMin(b) + lenOf(b) <= toMin(c.ends));
      // Where every game is once the planned moves are made.
      const placedAt = (x: GridGame) =>
        plan.has(x.id) ? plan.get(x.id) : onGrid(x) ? { court: x.court!, starts: x.starts! } : null;
      for (const g of moving) {
        if (!fits(g, slot.court)) continue; // that court isn't approved for its division
        const free = times.find((t) => {
          if (askedOff(g, t)) return false;
          const holder = games.find((y) => y.id !== g.id && placedAt(y)?.court === slot.court && placedAt(y)?.starts === t);
          if (holder) return false;
          return !games.some((y) => {
            const p = y.id === g.id ? null : placedAt(y);
            return p && shares(g, y) && (overlaps(p.starts, t) || tooClose(p, { court: slot.court, starts: t }));
          });
        });
        if (!free) break;
        plan.set(g.id, { court: slot.court, starts: free });
      }
      if (plan.size < moving.length)
        setError(
          `${plan.size ? `Only ${plan.size} of the ${moving.length} games fit` : "None of those games fit"} on that court from there.`,
        );
    }
    if (!plan.size) return;
    const before = games;
    setGames(
      games.map((x) =>
        plan.has(x.id) ? { ...x, court: plan.get(x.id)?.court ?? null, starts: plan.get(x.id)?.starts ?? null } : x,
      ),
    );
    start(async () => {
      // Games coming off a slot first, so the others can take their places.
      const order = [...plan].sort(([, a], [, b]) => (a ? 1 : 0) - (b ? 1 : 0));
      const done: Step["moves"] = [];
      for (const [id, to] of order) {
        const r = await placeGame(id, to);
        if (!r.ok) {
          setGames(before);
          setError(r.message);
          break;
        }
        done.push({ id, from: spotOf(before.find((x) => x.id === id)!), to });
      }
      if (done.length) remember({ label: `${done.length} game${done.length === 1 ? "" : "s"} moved together`, moves: done });
      router.refresh();
    });
  }

  // Phones: press and hold a game, slide it to a slot (or a selection area) and lift (app/touch-drag).
  const slotOf = (key: string | null) => {
    if (!key) return undefined; // not on a drop area
    if (key.startsWith("pool:")) return null;
    const [court, starts] = key.split("@");
    return { court, starts };
  };
  const touch = useTouchDrag({
    onStart: (data) => {
      if (!data.includes(",")) setSelected([]);
      setPicked(null);
      setDragging(data.split(",")[0]);
    },
    onOver: (key) => setOver(key),
    onDrop: (data, key) => {
      setDragging(null);
      const slot = slotOf(key);
      if (slot === undefined) return;
      if (data.includes(",")) moveMany(data.split(","), slot);
      else move(data, slot);
    },
    onCancel: () => setDragging(null),
  });

  const target = (key: string, slot: { court: string; starts: string } | null) => ({
    "data-drop": key,
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(null);
      const data = e.dataTransfer.getData("text/plain");
      if (/^\d+$/.test(data)) move(data, slot);
      else if (/^\d+(,\d+)+$/.test(data)) moveMany(data.split(","), slot);
    },
    // A tap on a slot never places a game (too easy by mistake): a picked game only shows where it fits; drag it there.
    onClick: () => {
      if (touch.justDropped()) return;
      if (picked || selected.length) setHint(true);
    },
  });

  // The colors' key while a game is picked: shown with its Conflicts box, just above No home gym.
  function legend() {
    if (!active) return null;
    return (
        <p className="text-xs text-zinc-500">
          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
            {moving?.locked ? "Published: it can't be moved (unpublish its level to move it)." : `Fits in ${fitCount} slot${fitCount === 1 ? "" : "s"}`}
          </span>{" "}
          {!moving?.locked && "Drag it to a slot (a tap doesn't place it). "} <span className="font-semibold text-emerald-700 dark:text-emerald-300">Green</span>: it fits
          at the home team&apos;s gym (white: it has no home gym, so any gym is fine). <span className="font-semibold text-amber-700 dark:text-amber-300">Amber</span>: it fits,
          but at another host&apos;s gym. <span className="font-semibold text-red-600 dark:text-red-400">Red</span>: a team in
          this game or one of its coaches (Head or Assistant) already has a game then, or one at another gym right before or after.{" "}
          <span className="font-semibold text-yellow-700 dark:text-yellow-300">Yellow</span>: allowed, but only one game&apos;s
          break from a game of theirs at another gym.{" "}
          <span className="font-semibold text-fuchsia-700 dark:text-fuchsia-300">Pink outline</span>: a game with the same team or
          coach.{" "}
          <span className="font-semibold text-red-700 dark:text-red-300">Dark red</span>: that court isn&apos;t approved for this
          game&apos;s division. Drop on a selection area to take it off the grid.
        </p>
    );
  }

  function conflictsBox() {
    if (!moving || dragging) return null;
    const list = conflictsOf(moving);
    const bad = list.filter((c) => c.tone === "red").length;
    const tone = { red: "text-red-700 dark:text-red-300", yellow: "text-yellow-800 dark:text-yellow-200", amber: "text-amber-800 dark:text-amber-200", gray: "text-zinc-500" } as const;
    const dot = { red: "bg-red-600", yellow: "bg-yellow-500", amber: "bg-amber-500", gray: "bg-zinc-400" } as const;
    return (
      <div className="rounded-lg bg-white p-2 text-xs shadow-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <div className="flex items-start gap-2">
          <p className="font-semibold">
            Conflicts: {gameLabel(moving)}
            {onGrid(moving) && ` · ${label(moving.starts!)} at ${courts.get(moving.court!)?.gym.name ?? ""} ${courts.get(moving.court!)?.name ?? ""}`}
            {moving.locked && " · Published"}
          </p>
          <span className={`ml-auto shrink-0 font-semibold ${bad ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300"}`}>
            {bad ? `${bad} to fix` : "None to fix"}
          </span>
          <button type="button" onClick={() => setPicked(null)} aria-label="Close" className="shrink-0 font-semibold">
            ✕
          </button>
        </div>
        {list.length ? (
          <ul className="mt-1 space-y-0.5">
            {list.map((c, i) => (
              <li key={i} className={`flex items-start gap-1.5 ${tone[c.tone]}`}>
                <span className={`mt-1 size-2 shrink-0 rounded-full ${dot[c.tone]}`} />
                {c.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-zinc-500">No other games for its teams or coaches today, and nothing wrong with its slot.</p>
        )}
      </div>
    );
  }

  function card(x: GridGame, hostId?: string, full = false, small = false) {
    const on = active === x.id || selected.includes(x.id);
    const clash = clashOf(x);
    const lit = !on && !!shown && ids(x).includes(shown.team); // the team tapped in Matchups plays in it
    // A conflict or a game to correct: solid red, white text and a pulsing ⚠, so it can't be missed (Earl, Dec 6).
    const alarm = !on && !lit && !!(x.wrong || clash);
    const warn = (x.wrong || clash) && (
      <span aria-label={clash ?? "To correct"} className={`mr-1 inline-block rounded bg-white px-1 text-[10px] leading-4 font-black text-red-700 ${alarm ? "animate-pulse" : ""}`}>⚠ {!clash ? "FIX" : clash.includes("schedule request") ? "REQUEST" : "CONFLICT"}</span>
    );
    const tbd = { ...(x.home ?? x.away)!, name: "TBD" };
    const [h, v] = [x.home ?? tbd, x.away ?? tbd];
    // Linked to the picked game: one of its teams, or one of its coaches (or a bound team), plays in this one too.
    const link = moving && moving.id !== x.id ? (sharesTeam(moving, x) ? "Same team" : sharesCoach(moving, x) ? "Same coach" : null) : null;
    const linkTag = link && (
      <span className="mr-1 rounded bg-fuchsia-600 px-1 text-[10px] leading-4 font-bold text-white">{link}</span>
    );
    const name = (t: GridTeam | null, n: string) =>
      t ? (
        <>
          <TeamName name={n} className="font-semibold" />
          <AskedTag t={t} light={on || alarm} />
        </>
      ) : (
        <TbdTag />
      );
    const home = hostId && isHome(x, hostId) && (
      <span className={`font-semibold ${on || alarm ? "" : "text-emerald-700 dark:text-emerald-300"}`}> (H)</span>
    );
    const sub = (
      <span className={`text-[11px] ${on || alarm ? "text-white/80" : "text-zinc-500"}`}>
        {full ? " · " : ""}
        {h.group === v.group ? h.group : `${h.group}/${v.group}`}
        {x.league && ` · ${x.league}`}
      </span>
    );
    return (
      <button
        key={x.id}
        type="button"
        data-shown={lit || undefined}
        draggable={!x.locked && !readOnly}
        onDragStart={(e) => {
          // A picked game drags all the picked ones with it.
          const group = selected.includes(x.id) && selected.length > 1 ? selected : null;
          if (!group) setSelected([]);
          e.dataTransfer.setData("text/plain", group ? group.join(",") : x.id);
          setDragging(x.id);
        }}
        onDragEnd={() => setDragging(null)}
        {...(x.locked || readOnly ? {} : touch.source(selected.includes(x.id) && selected.length > 1 ? selected.join(",") : x.id, `${h.name} vs ${v.name}`))}
        title={`${clash ? `⚠ ${clash} · ` : ""}${x.wrong ? `To correct: ${x.wrong} · ` : ""}${x.locked ? "Published: can't be moved · " : ""}${h.name} vs ${v.name} · ${h.division} · ${h.group === v.group ? h.group : `${h.group}/${v.group}`}`}
        onClick={(e) => {
          e.stopPropagation();
          if (touch.justDropped()) return;
          if (e.shiftKey || e.metaKey || e.ctrlKey) {
            if (x.locked) return setError(LOCKED);
            setPicked(null);
            const base = selected.length ? selected : picked ? [picked] : [];
            setSelected(base.includes(x.id) ? base.filter((i) => i !== x.id) : [...base, x.id]);
            return;
          }
          setSelected([]);
          setShown(null);
          setPicked(on ? null : x.id);
        }}
        className={`${full ? "block h-full w-full leading-[1.2]" : "block w-full"} ${x.locked ? "cursor-default" : "cursor-grab active:cursor-grabbing"} touch-manipulation rounded-md ${full ? "px-1 py-0.5" : "px-2 py-1.5"} text-left ${small ? "text-[11px]" : "text-xs"} shadow-sm ring-1 select-none [-webkit-touch-callout:none] ${
          on
            ? "bg-scenic-navy text-white ring-scenic-navy"
            : lit
              ? "bg-yellow-300 text-zinc-950 ring-4 ring-orange-500 dark:bg-yellow-400"
              : alarm ? "bg-red-600 text-white ring-4 ring-red-300 dark:ring-red-400/60" : genderCls(x)
        } ${lit ? "animate-pulse" : link ? "outline-3 outline-offset-[-3px] outline-fuchsia-600" : !x.home || !x.away ? "outline-2 outline-offset-[-2px] outline-amber-500 outline-dashed" : ""} ${
          focus && x.divisionId !== focus && !on && !lit ? "opacity-30 grayscale" : ""
        }`}
      >
        {full ? (
          // On the grid: the level badge first, then the home team; "vs" the visitors on the line below.
          <>
            <span className="block truncate">
              <GameLevel x={x} /> {linkTag}
              {warn}
              {x.locked && <span aria-label="Published">🔒 </span>}
              {name(x.home, h.name)} <CoachBadge tag={x.home?.coach} />
              {home}
            </span>
            <span className="block truncate">
              <span className={on || alarm ? "text-white/80" : "text-zinc-500"}>vs </span>
              {name(x.away, v.name)} <CoachBadge tag={x.away?.coach} />
              {sub}
            </span>
          </>
        ) : (
          // Waiting to be placed: the teams stacked, each name readable.
          <>
            <span className="block">
              {linkTag}
              {warn}
              {x.locked && <span aria-label="Published">🔒 </span>}
              <GameLevel x={x} /> {name(x.home, h.name)} <CoachBadge tag={x.home?.coach} />
              {home}
            </span>
            <span className="block">
              <span className={on || alarm ? "text-white/80" : "text-zinc-500"}>vs </span>
              {name(x.away, v.name)} <CoachBadge tag={x.away?.coach} />
            </span>
            <span className="block">{sub}</span>
          </>
        )}
      </button>
    );
  }

  const ring = (key: string) =>
    over === key
      ? "bg-sky-50 ring-2 ring-scenic-navy dark:bg-sky-500/10 dark:ring-white"
      : active
        ? "ring-1 ring-scenic-navy/40 dark:ring-white/40"
        : "ring-1 ring-zinc-950/10 dark:ring-white/15";

  // Its home team's host has a gym open, but no court there takes the game's division (a gym only for K–1st).
  const noCourt = (x: GridGame) =>
    !homeless(x) && !gyms.some((g) => g.hostId === x.home!.partnerId && g.courts.some((c) => fits(x, c.id)));
  const noHome = games.filter((x) => homeless(x) || noCourt(x));

  // Which of its host's gyms each game still to place is listed under: one whose courts take its division, the one with
  // the most open slots left, so a host's games spread over its gyms. Games come sorted: REC youngest first, then COMP.
  const listedAt = new Map<string, string>(); // game id → gym key
  // A home game still to place shows under every gym of its host whose courts take its division (listedAt: the best one).
  const homeAt = new Map<string, Set<string>>(); // game id → gym keys
  const suggested = new Map<string, string>(); // a game with no home gym listed at a gym → why there
  {
    const room = new Map(
      gyms.map((g) => [
        g.key,
        g.blocks.reduce((n, b) => n + g.courts.filter((c) => isOpen(c, b)).length, 0) -
          games.filter((x) => onGrid(x) && courts.get(x.court!)?.gym.key === g.key).length,
      ]),
    );
    for (const x of games) {
      if (onGrid(x) || homeless(x) || noCourt(x)) continue;
      const takes = gyms.filter((g) => g.hostId === x.home!.partnerId && g.courts.some((c) => fits(x, c.id)));
      const best = takes.reduce((a, b) => (room.get(b.key)! > room.get(a.key)! ? b : a));
      listedAt.set(x.id, best.key);
      homeAt.set(x.id, new Set(takes.map((g) => g.key)));
      room.set(best.key, room.get(best.key)! - 1);
    }
    // A game with no home gym (or whose host's courts don't take its division): suggested at one gym whose courts do (none:
    // not suggested anywhere), first where one of its teams or coaches already plays that day (placed or listed there), then
    // the most open slots.
    const gymOf = (y: GridGame) => (onGrid(y) ? courts.get(y.court!)?.gym.key : listedAt.get(y.id));
    for (const x of games) {
      if (onGrid(x) || !(homeless(x) || noCourt(x))) continue;
      const takes = gyms.filter((g) => g.courts.some((c) => fits(x, c.id)));
      if (!takes.length) continue;
      const near = (g: GridGymView) => games.filter((y) => y.id !== x.id && gymOf(y) === g.key && shares(x, y)).length;
      const best = takes.reduce((a, b) => (near(b) > near(a) || (near(b) === near(a) && room.get(b.key)! > room.get(a.key)!) ? b : a));
      listedAt.set(x.id, best.key);
      const why = noCourt(x) ? `${gyms.find((g) => g.hostId === x.home!.partnerId)?.host ?? "Its host"}'s gym doesn't take this division` : null;
      const here = near(best) > 0 ? "a coach or team of this game plays here too" : "room here";
      suggested.set(x.id, why ? `${why}: ${here}` : here.charAt(0).toUpperCase() + here.slice(1));
      room.set(best.key, room.get(best.key)! - 1);
    }
  }

  // The team tapped in Matchups: open the gyms its games are at (or listed under), then, in the Scheduler View, bring the first
  // into view beside the lists (the Game Day card doesn't scroll, so the page doesn't jump away from Matchups on a phone).
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => {
      const lit = [...(root.current?.querySelectorAll<HTMLElement>("[data-shown]") ?? [])];
      for (const el of lit)
        for (let d = el.closest("details"); d && root.current?.contains(d); d = d.parentElement?.closest("details") ?? null) d.open = true; // onToggle keeps it open
      if (wide && lit[0]) setTimeout(() => lit[0].scrollIntoView({ behavior: "smooth", block: "center", inline: "center" }), 50);
    }, 0);
    return () => clearTimeout(t);
  }, [shown, wide]);

  return (
    <div ref={root} className="space-y-3" data-live-busy={picked || selected.length || dragging ? "" : undefined}>
      {touch.ghost}
      {dialog}
      {/* Games where a team or coach plays twice at once (as Matchups warns), so they can be found on the Grid. */}
      {(() => {
        const both = games.filter((x) => clashOf(x));
        if (!both.length) return null;
        const line = (x: GridGame) =>
          `${x.starts ? label(x.starts) : ""} ${courts.get(x.court!)?.gym.name ?? ""}: ${[x.home, x.away].flatMap((t) => (t ? [t.name] : [])).join(" vs ")}`;
        return (
          <Alert tone="red">
            <span className="block font-semibold">
              ⚠ {both.length} game{both.length === 1 ? "" : "s"} with a conflict: a team or coach playing twice at once, or a team&apos;s schedule request not met (red below)
            </span>
            {both.map((x) => (
              <span key={x.id} className="block text-xs">
                {line(x)} · {clashOf(x)}
              </span>
            ))}
          </Alert>
        );
      })()}
      {/* Shown where it's seen, wherever the game was dropped. */}
      {hint && !error && (
        <div role="status" className="fixed inset-x-3 bottom-4 z-50 mx-auto max-w-lg shadow-lg">
          <Alert tone="green">
            <span className="flex items-start justify-between gap-3">
              <span>Drag the game to the slot to place it. Tapping a slot doesn&apos;t move it.</span>
              <button type="button" onClick={() => setHint(false)} aria-label="Close" className="shrink-0 font-semibold">
                ✕
              </button>
            </span>
          </Alert>
        </div>
      )}
      {error && (
        <div role="alert" className="fixed inset-x-3 bottom-4 z-50 mx-auto max-w-lg shadow-lg">
          <Alert tone="red">
            <span className="flex items-start justify-between gap-3">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)} aria-label="Close" className="shrink-0 font-semibold">
                ✕
              </button>
            </span>
          </Alert>
        </div>
      )}
      {undos.length > 0 && !readOnly && (
        <div className="sticky top-0 left-0 z-20 flex w-fit max-w-full items-center gap-2 rounded-md bg-white/95 px-2 py-1 text-xs shadow-sm ring-1 ring-zinc-950/10 backdrop-blur dark:bg-zinc-900/95 dark:ring-white/10">
          {/* The button first, so it's on screen however wide the grid is. */}
          <button
            type="button"
            disabled={busy2}
            onClick={undoLast}
            title="Undo (Ctrl+Z or ⌘Z)"
            className="shrink-0 rounded-full bg-scenic-navy px-3 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-50 dark:bg-white dark:text-scenic-navy"
          >
            ↶ Undo
          </button>
          <span className="min-w-0 truncate text-zinc-600 dark:text-zinc-300">
            Last: <span className="font-medium">{undos.at(-1)!.label}</span>
            {undos.length > 1 && <span className="text-zinc-400"> · {undos.length} to undo</span>}
          </span>
        </div>
      )}
      {selected.length > 1 && (
        <p className="flex items-center justify-between gap-2 rounded-md bg-scenic-navy/10 px-2 py-1 text-xs font-semibold text-scenic-navy dark:bg-white/10 dark:text-white">
          {selected.length} games picked: drag one to a slot to place them in that court&apos;s next open blocks, REC
          youngest first, then COMP.
          <button type="button" onClick={() => setSelected([])} className="shrink-0 underline">
            Clear
          </button>
        </p>
      )}
      {/* Always here (the colors' key and Conflicts box show at the bottom, above No home gym), so the Grid doesn't shift when a game is tapped. */}
      <p className="text-xs text-zinc-500">
        Tap a game to see where it fits, then drag it there (on a phone, press and hold it, then slide). On a computer, hold Shift
        and click games to pick several and drag them together.
      </p>
            <div className={wide ? "grid grid-flow-row-dense items-start gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,30rem),1fr))]" : "space-y-3"}>
      {gyms.map((g) => {
        const open = isOpen;
        const slots = g.blocks.reduce((n, b) => n + g.courts.filter((c) => open(c, b)).length, 0);
        const placed = games.filter((x) => onGrid(x) && courts.get(x.court!)?.gym.key === g.key).length;
        const free = games.filter((x) => onGrid(x) && !x.locked && courts.get(x.court!)?.gym.key === g.key).length;
        const home = games.filter((x) => homeAt.get(x.id)?.has(g.key));
        const extra = games.filter((x) => listedAt.get(x.id) === g.key && suggested.has(x.id)); // no home gym: suggested here
        // Every other game with no home gym still to place: on every gym's card until it's placed (why not here under each).
        const elsewhere = noHome.filter((x) => !onGrid(x) && !extra.includes(x));
        const whyNot = (x: GridGame) =>
          !g.courts.some((c) => fits(x, c.id))
            ? `No court here takes ${divisions[x.divisionId] ?? "its division"}`
            : listedAt.has(x.id)
              ? `Suggested at ${gyms.find((y) => y.key === listedAt.get(x.id))?.name ?? "another gym"}`
              : "Fits here";
        const hostHas = games.some((x) => isHome(x, g.hostId) && !onGrid(x));
        const pool = [...home, ...extra];
        return (
          <details
            key={g.key}
            open={opened.has(g.key)}
            onToggle={(e) => {
              const isOpen = (e.currentTarget as HTMLDetailsElement).open;
              setOpened((o) => {
                if (isOpen === o.has(g.key)) return o;
                const n = new Set(o);
                if (isOpen) n.add(g.key);
                else n.delete(g.key);
                return n;
              });
            }}
            className={`group overflow-hidden rounded-lg ring-1 ring-zinc-200 dark:ring-white/10 ${wide && g.courts.length > 1 ? "min-[68rem]:col-span-2" : ""}`}
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-zinc-50 px-3 py-2 dark:bg-white/5 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 text-sm">
                <span className="font-semibold">
                  <span className="mr-1 inline-block text-zinc-400 transition [details[open]>summary_&]:rotate-90">›</span>
                  {g.name}
                </span>
                <span className="block text-xs text-zinc-500">
                  {g.host}
                  {g.address && ` · ${g.address}`}
                </span>
              </span>
              <span className="flex shrink-0 items-start gap-3">
                <span className="text-right text-xs text-zinc-500">
                  {label(g.opens)} – {label(g.closes)}
                  <span className="block">
                    {g.courts.length} court{g.courts.length === 1 ? "" : "s"} · {placed}/{slots} slots filled
                  </span>
                </span>
                {/* No games here: switch it off the Grid for this day (Unused gyms brings it back). */}
                {!readOnly && placed === 0 && <UnusedCheckbox day={day} gymKey={g.key} name={g.name} />}
              </span>
            </summary>
            {placed > 0 && (
              <div className="flex flex-wrap justify-end gap-2 px-3 pt-2">
                {free > 0 && !readOnly && (
                  <button
                    type="button"
                    disabled={busy2}
                    onClick={() => unschedule(g, free)}
                    className="rounded-full px-3 py-1 text-xs font-semibold text-red-600 ring-1 ring-red-600/30 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-500/10"
                  >
                    Unschedule all ({free})
                  </button>
                )}
                {/* The Head Coaches playing here today, to text from the phone. */}
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => setTextGym((k) => (k === g.key ? null : g.key))}
                    aria-expanded={textGym === g.key}
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-sky-700 ring-1 ring-sky-600/30 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-500/10"
                  >
                    <ChatIcon className="size-3.5" /> Text Head Coaches
                  </button>
                )}
                {/* A Letter page per game placed here, filled in with the teams and their rosters, to print or save as a PDF. */}
                <a
                  href={`/print/scoresheets?day=${day}&gym=${encodeURIComponent(g.key)}`}
                  target="_blank"
                  rel="noopener"
                  className="rounded-full px-3 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10"
                >
                  🖨 Scoresheets ({placed})
                </a>
              </div>
            )}
            {placed > 0 && textGym === g.key && <GymTextPanel key={g.key} day={day} gymKey={g.key} when={dayWords} />}
            {g.blocks.length ? (
              <div className="overflow-x-auto">
                {/* Every court's column the same width (the time column narrow); scrolls sideways when they don't fit. */}
                <table className="w-full table-fixed border-collapse text-xs" style={{ minWidth: 80 + g.courts.length * 144 }}>
                  <colgroup>
                    <col style={{ width: 80 }} />
                    {g.courts.map((c) => (
                      <col key={c.id} />
                    ))}
                  </colgroup>
                  <thead>
                    <tr className="bg-white dark:bg-zinc-950">
                      <th className="sticky left-0 z-[1] bg-white px-2 py-1.5 text-left font-semibold whitespace-nowrap dark:bg-zinc-950">
                        Time
                      </th>
                      {g.courts.map((c) => (
                        <th key={c.id} className="px-2 py-1.5 text-left align-top font-semibold">
                          {c.name}
                          {/* Its allowed divisions beside its name, grades back to back joined (Earl, Dec 7). */}
                          {c.divisions && (
                            <span className="font-normal text-zinc-500">
                              {" · Only "}
                              {joinDivisions(c.divisions.map((d) => divisions[d] ?? "another division"))}
                            </span>
                          )}
                          {(c.starts !== g.opens || c.ends !== g.closes) && (
                            <span className="block font-normal text-zinc-500">
                              {label(c.starts)} – {label(c.ends)}
                            </span>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-white/5">
                    {g.blocks.map((b) => (
                      <tr key={b[0]}>
                        <td className="sticky left-0 z-[1] bg-white px-2 py-px font-medium whitespace-nowrap tabular-nums dark:bg-zinc-950">
                          {label(b[0])}
                        </td>
                        {g.courts.map((c) => {
                          const key = `${c.id}@${b[0]}`;
                          if (!open(c, b))
                            return (
                              <td key={c.id} className="px-0.5 py-px">
                                <span className="flex h-9 items-center justify-center rounded-md bg-zinc-100 text-[11px] text-zinc-400 dark:bg-white/5">
                                  Closed
                                </span>
                              </td>
                            );
                          const here = at(c.id, b[0]);
                          const st = slotFor(g, c, b[0]);
                          // Why: shown in the slot (a tooltip doesn't show while dragging) and on hover.
                          const why = st?.why;
                          return (
                            <td key={c.id} className="px-0.5 py-px">
                              <div
                                {...target(key, { court: c.id, starts: b[0] })}
                                title={why}
                                className={`flex h-9 items-center justify-center rounded-md ${here ? "" : "border border-dashed"} ${
                                  here ? "" : SLOT[st?.tone ?? "idle"]
                                } ${over === key ? "ring-2 ring-scenic-navy dark:ring-white" : ""}`}
                              >
                                {here && card(here, g.hostId, true, g.courts.length > 1)}
                                {why && (
                                  <span
                                    className={`truncate px-1 text-[10px] font-semibold ${WHY[st!.tone]}`}
                                  >
                                    {why}
                                  </span>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-3 py-2 text-sm text-zinc-500">
                Open {label(g.opens)} – {label(g.closes)}: shorter than one game.
              </p>
            )}
            <section
              {...target(`pool:${g.key}`, null)}
              className={`m-2 rounded-lg bg-amber-50/50 p-2 dark:bg-amber-500/5 ${ring(`pool:${g.key}`)}`}
            >
              <h4 className="flex items-baseline justify-between gap-2 text-sm font-semibold">
                {`Home games: ${g.host}`}
                <span className="text-xs font-normal text-zinc-500">{pool.length} to place</span>
              </h4>
              {home.length ? (
                <div className={`mt-1.5 grid grid-cols-2 gap-1.5 ${wide ? "" : "sm:grid-cols-3"}`}>{home.map((x) => card(x, g.hostId))}</div>
              ) : (
                <p className="mt-1 text-xs text-zinc-400">
                  {hostHas ? `${g.host}'s games left to place are for divisions this gym's courts don't take.` : `No ${g.host} games left to place.`}
                </p>
              )}
              {extra.length > 0 && (
                <>
                  <h5 className="mt-2 text-xs font-semibold">No home gym: suggested here ({extra.length})</h5>
                  <div className={`mt-1 grid grid-cols-2 gap-1.5 ${wide ? "" : "sm:grid-cols-3"}`}>
                    {extra.map((x) => (
                      <div key={x.id}>
                        {card(x, g.hostId)}
                        <span className="block px-1 text-[10px] text-zinc-500">{suggested.get(x.id)}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {elsewhere.length > 0 && (
                <details open className="group/nh mt-2">
                  <summary className="cursor-pointer list-none text-xs font-semibold [&::-webkit-details-marker]:hidden">
                    <span className="inline-block transition group-open/nh:rotate-90">›</span> No home gym: not suggested here ({elsewhere.length})
                  </summary>
                  <div className={`mt-1 grid grid-cols-2 gap-1.5 ${wide ? "" : "sm:grid-cols-3"}`}>
                    {elsewhere.map((x) => (
                      <div key={x.id}>
                        {card(x, g.hostId)}
                        <span className="block px-1 text-[10px] text-zinc-500">{whyNot(x)}</span>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </section>
          </details>
        );
      })}
      </div>
      {/* The picked game's colors' key and Conflicts box: here, below the gyms, so tapping a game never moves the Grid (Earl, Dec 7). */}
      {active && (
        <div className="space-y-2">
          {legend()}
          {conflictsBox()}
        </div>
      )}
      {games.length > 0 && (
        <section {...target("pool:none", null)} className={`overflow-hidden rounded-lg px-3 py-2 ${ring("pool:none")}`}>
          <h4 className="flex items-baseline justify-between gap-2 text-sm font-semibold">
            No home gym
            <span className="text-xs font-normal text-zinc-500">
              {noHome.filter((x) => !onGrid(x)).length} of {noHome.length} to place
            </span>
          </h4>
          <p className="text-xs text-zinc-500">
            The home team&apos;s school or organization has no gym open this day, or none whose courts take its division (or the home side is TBD).
          </p>
          {noHome.length ? (
            <ul className="mt-1 divide-y divide-zinc-100 text-sm dark:divide-white/5">
              {noHome.map((x) => {
                const c = x.court ? courts.get(x.court) : null;
                return (
                  <li
                    key={x.id}
                    className={`my-1 flex items-center justify-between gap-3 rounded-md px-2 py-1 ring-1 ${genderCls(x)}`}
                  >
                    <span className="min-w-0">
                      <GameLevel x={x} /> {x.home ? <><TeamName name={x.home.name} className="font-medium" /><AskedTag t={x.home} /></> : <TbdTag />}{" "}
                      <CoachBadge tag={x.home?.coach} />
                      <span className="text-zinc-500"> (H) vs </span>
                      {x.away ? <><TeamName name={x.away.name} className="font-medium" /><AskedTag t={x.away} /></> : <TbdTag />} <CoachBadge tag={x.away?.coach} />
                      <span className="block text-xs text-zinc-500">
                        {(x.home ?? x.away)!.division} · {[x.home, x.away].flatMap((t) => (t ? [t.from] : ["TBD"])).join(" vs ")}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 text-xs ${onGrid(x) ? "text-emerald-700 dark:text-emerald-300" : "text-zinc-400"}`}
                    >
                      {onGrid(x) && c
                        ? `${c.gym.name} ${c.name} · ${label(x.starts!)}`
                        : listedAt.has(x.id)
                          ? `Not placed · suggested at ${gyms.find((g) => g.key === listedAt.get(x.id))?.name}`
                          : "Not placed · no open court takes its division"}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-zinc-400">Every game has a home gym.</p>
          )}
        </section>
      )}
    </div>
  );
}
