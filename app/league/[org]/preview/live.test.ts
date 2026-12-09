import { describe, expect, it } from "vitest";
import type { PublicGame } from "@/lib/public-league";
import { isLive, liveGyms } from "./live";

const g = (starts: string | null, court = "Main", gym = "Action", final = false): PublicGame => ({
  starts,
  gym,
  court,
  map: null,
  group: "5th Girls REC",
  home: `H${starts}${court}`,
  away: "A",
  homeId: null,
  awayId: null,
  final: final ? { id: "1", home: 20, away: 10, forfeit: null, share: true } : null,
  hype: null,
  details: null,
});
const at = (h: number, m = 0) => h * 60 + m;

describe("live Game Day", () => {
  const day = { date: "2026-12-12", soon: [], games: [g("09:00"), g("09:55"), g("10:50"), g("09:00", "Aux"), g("10:00", "Aux"), g("09:00", "Main", "Other", true)] };
  it("now playing: started, before the next game on its court (else 55 minutes), not scored", () => {
    const [action, other] = liveGyms(day, at(9, 30));
    expect(action.now.map((x) => x.home)).toEqual(["H09:00Main", "H09:00Aux"]);
    expect(other.now).toEqual([]); // scored: over
    expect(liveGyms(day, at(10, 30))[0].now.map((x) => x.home)).toEqual(["H09:55Main", "H10:00Aux"]);
    expect(liveGyms(day, at(11, 50))[0].now).toEqual([]); // 10:50 + 55 minutes
  });
  it("up next: each court's first game not started", () => {
    expect(liveGyms(day, at(9, 30))[0].next.map((x) => x.home)).toEqual(["H09:55Main", "H10:00Aux"]);
    expect(liveGyms(day, at(10, 30))[0].next.map((x) => x.home)).toEqual(["H10:50Main"]);
  });
  it("live from 30 minutes before the first game to 30 after the last one ends", () => {
    expect(isLive(day, at(8, 29))).toBe(false);
    expect(isLive(day, at(8, 30))).toBe(true);
    expect(isLive(day, at(12, 15))).toBe(true);
    expect(isLive(day, at(12, 16))).toBe(false);
    expect(isLive({ ...day, games: [g(null)] }, at(10))).toBe(false);
  });
});
