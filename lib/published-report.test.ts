import { describe, expect, it } from "vitest";
import { versionChanges } from "./published-report";
import type { SnapGame } from "./schedule-snapshots";

const g = (id: string, home: string, away: string, starts = "09:00"): SnapGame => ({ id, date: "2026-12-12", starts, gym: "Gym", court: "Main", group: "5th Boys REC", home, away });

describe("versionChanges", () => {
  it("published again with the matchups made again: nothing changed", () => {
    expect(versionChanges([g("1", "A", "B"), g("2", "C", "D")], [g("8", "A", "B"), g("9", "C", "D")])).toEqual([]);
  });
  it("only what changed: a new time, home and away, a game added and one taken off", () => {
    const now = [g("1", "A", "B", "10:00"), g("9", "D", "C"), g("3", "E", "F")];
    expect(versionChanges([g("1", "A", "B"), g("2", "C", "D"), g("4", "G", "H")], now).map((c) => [c.kind, c.game.home, c.what])).toEqual([
      ["changed", "A", ["Time: 9:00 AM → 10:00 AM"]],
      ["changed", "D", ["Home and away switched: D is home now"]],
      ["added", "E", []],
      ["removed", "G", []],
    ]);
  });
});
