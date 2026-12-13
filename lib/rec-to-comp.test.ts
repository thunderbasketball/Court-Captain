import { describe, expect, it } from "vitest";
import type { PiResult } from "./power-index";
import { recToComp, type RecTeam, type ScoredGame } from "./rec-to-comp";

const team = (id: string, level = "REC", grade = 5): RecTeam => ({ id, name: `T${id}`, club: null, gender: "Boys", grade, level });
const pi = (x: Record<string, [number, number, number]>) =>
  new Map(Object.entries(x).map(([id, [p, w, l]]): [string, PiResult] => [id, { pi: p, wins: w, losses: l, games: w + l }]));
const g = (a: string, b: string, sa: number, sb: number): ScoredGame => ({ a, b, scoreA: sa, scoreB: sb, forfeit: null });

describe("recToComp", () => {
  const teams = [team("1"), team("2"), team("3"), team("4"), team("9", "COMP"), team("10", "COMP")];
  const played = [g("1", "2", 50, 20), g("1", "3", 45, 22), g("4", "2", 30, 28), g("4", "3", 31, 30)];

  it("lists a dominant REC team with no test ahead, with why", () => {
    const p = pi({ "1": [640, 2, 0], "2": [450, 0, 2], "3": [470, 0, 2], "4": [520, 2, 0], "9": [500, 1, 1], "10": [520, 1, 1] });
    const out = recToComp(teams, played, [{ a: "1", b: "2" }], p, 100);
    expect(out.map((t) => t.id)).toEqual(["1"]); // T4 wins but isn't dominant (by 1.5 a game)
    expect(out[0]).toMatchObject({ group: "5th Boys", wins: 2, losses: 0, pi: 640, margin: 27 });
    expect(out[0].reasons).toEqual([
      "Dominant: unbeaten (2–0 in 2 games), winning by 27 a game on average",
      "No test ahead: its next opponent is 190+ Power Index points weaker",
    ]);
    expect(out[0].notes).toEqual([
      "Strong enough for COMP: even after COMP's 100-point edge, its Power Index is at or above the middle COMP team's (510)",
      "2 wins by 20 or more",
    ]);
    // The numbers behind it, to open.
    expect(out[0].support).toEqual({
      played: [
        { day: null, opponent: "T2", pi: 450, score: "50–20", margin: 30, forfeit: null },
        { day: null, opponent: "T3", pi: 470, score: "45–22", margin: 23, forfeit: null },
      ],
      coming: [{ day: null, opponent: "T2", pi: 450, gap: 190 }],
      rivals: [
        { name: "T4", pi: 520, record: "2–0" },
        { name: "T3", pi: 470, record: "0–2" },
        { name: "T2", pi: 450, record: "0–2" },
      ],
      comp: [
        { name: "T10", pi: 520, record: "1–1", middle: true },
        { name: "T9", pi: 500, record: "1–1", middle: true },
      ],
    });
  });

  it("not when a close REC rival is ahead on its schedule, or (none scheduled) in its grade", () => {
    const p = pi({ "1": [560, 2, 0], "2": [450, 0, 2], "3": [470, 0, 2], "4": [530, 2, 0] });
    expect(recToComp(teams, played, [{ a: "4", b: "1" }], p, 100)).toEqual([]); // plays T4 next (30 apart)
    expect(recToComp(teams, played, [], p, 100)).toEqual([]); // T4 in its grade is within 50
    expect(recToComp(teams, played, [{ a: "1", b: "2" }], p, 100).map((t) => t.reasons[1])).toEqual([
      "No test ahead: its next opponent is 110+ Power Index points weaker",
    ]);
  });

  it("a loss, too few games, or a COMP team: never; no COMP in its grade is noted", () => {
    const p = pi({ "1": [640, 2, 1], "5": [640, 1, 0] });
    expect(recToComp(teams, played, [], p, 100)).toEqual([]);
    const solo = [team("7", "REC", 1), team("8", "REC", 1)];
    const out = recToComp(solo, [g("7", "8", 40, 10), g("7", "8", 36, 12)], [], pi({ "7": [600, 2, 0], "8": [400, 0, 2] }), 100);
    expect(out[0].reasons[1]).toBe("No test ahead: no games scheduled yet, and the closest REC team in its grade is 200 Power Index points weaker");
    expect(out[0].notes).toContain("No COMP teams in 1st Boys this season");
  });
});
