import { describe, expect, it } from "vitest";
import { gameQuality, stats, type QGame } from "./game-quality";
import { PI_DEFAULTS } from "./power-index";

const t = (id: string, level = "REC", grade = 5) => ({ id, name: `T${id}`, grade, level, gender: "Boys" });
const g = (day: string, a: string, b: string, sa: number | null, sb: number | null, forfeit: "a" | "b" | null = null, level = "REC"): QGame => ({
  day,
  a: t(a, level),
  b: t(b, level),
  scoreA: sa,
  scoreB: sb,
  forfeit,
});

describe("game quality", () => {
  it("margins, close games and blowouts; forfeits apart", () => {
    expect(stats([g("d", "1", "2", 40, 38), g("d", "3", "4", 50, 20), g("d", "5", "6", 30, 22), g("d", "7", "8", null, null, "b")])).toEqual({
      games: 3,
      forfeits: 1,
      avgMargin: 13.3,
      midMargin: 8,
      close: 2,
      blowouts: 1,
    });
  });

  it("each Game Day newest first; the first has no odds; later ones judge matchups by the Power Index before them", () => {
    const games = [
      g("2026-12-05", "1", "2", 50, 20),
      g("2026-12-05", "3", "4", 40, 38),
      g("2026-12-05", "5", "6", 30, 28, null, "COMP"),
      // Week 2: T1 (won big) plays T3 (won close), the favorite wins; T2 (lost big) plays T4 (lost close), an upset.
      g("2026-12-12", "1", "3", 45, 40),
      g("2026-12-12", "2", "4", 41, 40),
      g("2026-12-12", "5", "6", 50, 25, null, "COMP"),
    ];
    const [w2, w1] = gameQuality(games, PI_DEFAULTS);
    expect(w1.day).toBe("2026-12-05");
    expect(w1.fair).toBeNull();
    expect(w2.levels.map((l) => l.level)).toEqual(["COMP", "REC"]);
    expect(w2.fair).toMatchObject({ called: 3, favoriteWon: 2 }); // T1 and T5 were favored and won; T2 wasn't and did
    expect(w2.fair!.even + w2.fair!.lopsided + w2.fair!.mismatch).toBe(3);
    expect(w2.grades.map((x) => x.group)).toEqual(["5th Boys COMP", "5th Boys REC"]);
    expect(w2.blowouts).toEqual([{ group: "5th Boys COMP", winner: "T5", loser: "T6", score: "50–25", margin: 25, odds: expect.any(Number) }]);
  });
});
