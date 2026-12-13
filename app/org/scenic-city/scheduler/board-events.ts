// Matchups → Grid on the same page: each game whose teams or home side just changed, so the Grid redraws at once instead of
// waiting for the page to reload (which follows and confirms it). home/away: team ids (null: TBD).
export type GameChange = { id: string; home: string | null; away: string | null };
const EVENT = "scheduler:games";

export function announce(changes: GameChange[]) {
  if (changes.length && typeof window !== "undefined") window.dispatchEvent(new CustomEvent<GameChange[]>(EVENT, { detail: changes }));
}

export function onGameChanges(fn: (changes: GameChange[]) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<GameChange[]>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

// Matchups → Grid: the team just tapped on a Game Day (team null: none), so that day's Grid lights up its games and scrolls to them.
export type ShownTeam = { day: string; team: string | null };
const SHOW = "scheduler:team";
export function showTeam(shown: ShownTeam) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<ShownTeam>(SHOW, { detail: shown }));
}
export function onShowTeam(fn: (shown: ShownTeam) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<ShownTeam>).detail);
  window.addEventListener(SHOW, h);
  return () => window.removeEventListener(SHOW, h);
}

// Grid → Matchups (Earl, Dec 6): the game just clicked on a Game Day's Grid (game null: none), so its matchup lights up,
// its division opens and (Scheduler View) it scrolls into view.
export type ShownGame = { day: string; game: string | null };
const GAME = "scheduler:game";
export function showGame(shown: ShownGame) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<ShownGame>(GAME, { detail: shown }));
}
export function onShowGame(fn: (shown: ShownGame) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<ShownGame>).detail);
  window.addEventListener(GAME, h);
  return () => window.removeEventListener(GAME, h);
}

// Matchups → its division's card header (Earl, Dec 7): the live counts right after each change, so "n short of their
// games", "n TBD" and the matchups count update at once instead of waiting for the page to reload (which then replaces them).
export type DivisionCounts = { day: string; division: string; matchups: number; short: Record<string, number>; tbd: Record<string, number>; again: Record<string, number> };
const COUNTS = "scheduler:counts";
export function announceCounts(c: DivisionCounts) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<DivisionCounts>(COUNTS, { detail: c }));
}
export function onCounts(fn: (c: DivisionCounts) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<DivisionCounts>).detail);
  window.addEventListener(COUNTS, h);
  return () => window.removeEventListener(COUNTS, h);
}

// Matchups → Grid (Earl, Dec 13): the division open in Matchups on a Game Day (null: none), so the Grid greys out every
// other division's games and that division's stand out.
export type OpenDivision = { day: string; division: string | null };
const DIVISION = "scheduler:division";
const openNow = new Map<string, string | null>(); // the last one per day, for a Grid drawn after it opened
export const openDivision = (day: string) => openNow.get(day) ?? null;
export function showDivision(d: OpenDivision) {
  openNow.set(d.day, d.division);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<OpenDivision>(DIVISION, { detail: d }));
}
export function onShowDivision(fn: (d: OpenDivision) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<OpenDivision>).detail);
  window.addEventListener(DIVISION, h);
  return () => window.removeEventListener(DIVISION, h);
}
