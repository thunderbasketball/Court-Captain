import { describe, expect, it } from "vitest";
import { seasonStart, toWeekends, toWeeks, weekEnd, weekOf } from "./official-weeks";

describe("official weeks", () => {
  it("finds the season's first day", () => {
    expect(seasonStart("2026-12-21")).toBe("2026-11-01");
    expect(seasonStart("2027-02-10")).toBe("2026-11-01");
    expect(seasonStart("2027-04-03")).toBe("2027-03-01");
    expect(seasonStart("2027-08-03")).toBe("2027-07-01");
  });

  it("puts a weekend's Saturday and Sunday in one week (Monday to Sunday)", () => {
    expect(weekOf("2026-12-19")).toBe("2026-12-14"); // Saturday
    expect(weekOf("2026-12-20")).toBe("2026-12-14"); // Sunday
    expect(weekOf("2026-12-21")).toBe("2026-12-21"); // Monday
    expect(weekEnd("2026-12-14")).toBe("2026-12-20");
  });

  it("groups games by week, day and gym, counting open spots; past and current weeks", () => {
    const row = (key: string, day: string, gym: string, place: string, refs: number, names: string[]) => ({
      key,
      kind: "League" as const,
      league: null,
      day,
      gym,
      place,
      org_name: "Scenic City",
      home: "A",
      away: "B",
      starts_at: new Date(`${day}T15:00:00Z`),
      refs,
      home_score: null,
      away_score: null,
      spots: names.map((name, i) => ({ position: i + 1, name, answer: null })),
    });
    const weeks = toWeeks(
      [
        row("m1", "2026-12-13", "L:o1", "Action Church · Main", 2, ["Ann Ref", "Bo Ref"]),
        row("m2", "2026-12-20", "L:o1", "Action Church · Aux", 2, ["Ann Ref"]),
        row("m3", "2026-12-20", "L:o1", "Action Church · Main", 2, []),
        row("m4", "2026-12-26", "L:p2", "Hixson · Court 1", 1, []),
      ],
      "2026-12-21",
    );
    expect(weeks.map((w) => [w.monday, w.past, w.current, w.games, w.open])).toEqual([
      ["2026-12-07", true, false, 1, 0],
      ["2026-12-14", true, false, 2, 3],
      ["2026-12-21", false, true, 1, 1],
    ]);
    const gym = weeks[1].days[0].gyms[0];
    expect(gym.place).toBe("Action Church");
    expect(gym.games.map((g) => g.court)).toEqual(["Aux", "Main"]);
    expect(gym.games[0].spots).toEqual([
      { position: 1, name: "Ann Ref", answer: null },
      { position: 2, name: null, answer: null },
    ]);
  });

  it("sums each weekend's ratings, newest first, without single-game ratings", () => {
    const w = toWeekends(
      [
        { id: "m1", day: "2026-12-13" },
        { id: "m2", day: "2026-12-13" },
        { id: "m3", day: "2026-12-20" },
      ],
      [
        { game: "1", day: "2026-12-13", rating: 5 },
        { game: "1", day: "2026-12-13", rating: 4 },
        { game: "2", day: "2026-12-13", rating: 1 },
        { game: "2", day: "2026-12-13", rating: 2 },
      ],
    );
    expect(w.map((x) => x.monday)).toEqual(["2026-12-14", "2026-12-07"]);
    expect(w[0]).toMatchObject({ games: 1, votes: 0, avg: null, rated: 0 });
    expect(w[1]).toMatchObject({ games: 2, rated: 2, votes: 4, avg: 3, spread: [1, 1, 0, 1, 1], bothHappy: 1, bothUnhappy: 1 });
  });
});
