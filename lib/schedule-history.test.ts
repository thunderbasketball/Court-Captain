import { describe, expect, it } from "vitest";
import { teamHistory, type Copy } from "./schedule-history";
import type { SnapGame } from "./schedule-snapshots";

const game = (id: string, starts: string, x: Partial<SnapGame> = {}): SnapGame => ({ id, date: "2026-12-12", starts, gym: "Action Church", court: "Main", group: "5th Boys COMP", home: "Magic", away: "Hawks", ...x });
const at = (d: number) => new Date(Date.UTC(2026, 11, d, 12));
const names = new Set(["Magic", "Hawks", "Lions"]);

describe("a team's posted games and what changed since", () => {
  const copy = (d: number, ...games: SnapGame[]): Copy => ({ at: at(d), games });
  it("publishing the same games again keeps the first posted time and isn't a change (nor is a matchup made again, or another team's change)", () => {
    const h = teamHistory([copy(1, game("1", "09:00")), copy(5, game("1", "09:00")), copy(9, game("7", "09:00"), game("2", "10:00", { home: "Lions", away: "Bulls" }))], [game("7", "09:00")], "Magic", names);
    expect(h).toEqual({ posted: at(1), changed: null });
  });
  it("a real change: posted moves to when the change was first published (not a later republish), and what changed", () => {
    const now = [game("1", "09:55")];
    expect(teamHistory([copy(1, game("1", "09:00")), copy(5, game("1", "09:55")), copy(9, game("1", "09:55"))], now, "Magic", names)).toEqual({
      posted: at(5),
      changed: { at: at(5), what: ["time 9:00 AM → 9:55 AM"] },
    });
    // Changed but not published again yet: posted stays the published one's.
    expect(teamHistory([copy(1, game("1", "09:00")), copy(3, game("1", "09:00"))], [game("1", "10:00")], "Magic", names)!.posted).toEqual(at(1));
    expect(teamHistory([copy(1, game("1", "09:00"))], [game("1", "09:00", { gym: "Gym B", home: "Lions", away: "Magic" })], "Magic", names)!.changed).toEqual({
      at: null, // while published
      what: ["9:00 AM game: place Action Church → Gym B, opponent Hawks → Lions, now away"],
    });
    expect(teamHistory([copy(1, game("1", "09:00")), copy(5, game("1", "09:00"), game("3", "13:00", { away: "Lions" }))], [game("1", "09:00"), game("3", "13:00", { away: "Lions" })], "Magic", names)!.changed!.what).toEqual(["game added, 1:00 PM vs Lions"]);
    expect(teamHistory([copy(1, game("1", "09:00"), game("3", "13:00", { away: "Lions" })), copy(5, game("1", "09:00"))], [game("1", "09:00")], "Magic", names)!.changed!.what).toEqual(["game taken off, 1:00 PM vs Lions"]);
  });
  it("a different opponent in a matchup made again is one change, not a game added and one taken off", () => {
    const now = [game("8", "10:00", { away: "Lions" })];
    expect(teamHistory([copy(1, game("1", "09:00")), copy(5, ...now)], now, "Magic", names)!.changed!.what).toEqual(["time 9:00 AM → 10:00 AM, opponent Hawks → Lions"]);
  });
  it("posted once the team is on it; a renamed team isn't a change; never posted: null", () => {
    expect(teamHistory([copy(1, game("2", "10:00", { home: "Lions" })), copy(5, game("1", "09:00", { home: "Old Magic" }))], [game("1", "09:00")], "Magic", names)).toEqual({ posted: at(5), changed: null });
    expect(teamHistory([copy(1, game("2", "10:00", { home: "Lions" }))], [], "Magic", names)).toBeNull();
  });
});
