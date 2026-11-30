// Safe for the browser (no server code).
import type { BoardGame } from "./officiating-schedule";

// Referee pairing (Earl, Nov 29): Certified 3, Experienced 2, Student 1. A game's two should add up to about 4 (a 3 and a
// 1, or two 2s): two Students is a red warning, two Certified a yellow one. A gym's day averages its full 2-referee games:
// over 4.5 too high, under 3 too low, 3.75–4.25 balanced.
export const POINTS: Record<string, number> = { Certified: 3, Experienced: 2, Student: 1 };
export type Levels = (id: string, given?: string | null) => string | null;
export const pairOf = (x: BoardGame, levelOf: Levels): { tone: "red" | "yellow"; text: string } | null => {
  if (x.spots.length < 2 || x.spots.some((s) => !s.official)) return null;
  const lv = x.spots.map((s) => levelOf(s.official!.id, s.official!.level));
  if (lv.every((l) => l === "Student")) return { tone: "red", text: "Two Students" };
  if (lv.every((l) => l === "Certified")) return { tone: "yellow", text: "Two Certified" };
  return null;
};
export const balanceOf = (games: BoardGame[], levelOf: Levels): { avg: number; label: string; cls: string } | null => {
  const sums = games
    .filter((x) => x.spots.length === 2 && x.spots.every((s) => s.official))
    .map((x) => x.spots.reduce((n, s) => n + (POINTS[levelOf(s.official!.id, s.official!.level) ?? ""] ?? 0), 0));
  if (!sums.length) return null;
  const avg = sums.reduce((a, b) => a + b, 0) / sums.length;
  const shown = avg.toFixed(1);
  if (avg > 4.5) return { avg, label: `Too high ${shown}`, cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" };
  if (avg < 3) return { avg, label: `Too low ${shown}`, cls: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300" };
  if (avg >= 3.75 && avg <= 4.25) return { avg, label: `Balanced ${shown}`, cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" };
  return { avg, label: `Avg ${shown}`, cls: "bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300" };
};
