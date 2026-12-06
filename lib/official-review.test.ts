import { describe, expect, it } from "vitest";
import { analyze, coachHabits, kindOf, type Vote } from "./official-review";

const info = new Map([
  ["r1", { name: "Ann Ref", level: "Certified" }],
  ["r2", { name: "Bo Ref", level: "Student" }],
  ["r3", { name: "Cy Ref", level: "Experienced" }],
]);
const vote = (game: string, coach: string, rating: number, officials: string[], more: Partial<Vote> = {}): Vote => ({
  game,
  coach,
  rating,
  officials,
  day: "2026-12-05",
  starts: "10:00",
  gym: "North Gym",
  host: "north",
  grade: 4,
  level: "COMP",
  result: null,
  margin: null,
  nth: Object.fromEntries(officials.map((o) => [o, 1])),
  ...more,
});

describe("Officiating Review", () => {
  it("names each game's two votes", () => {
    expect(kindOf([1, 2])).toBe("unhappy");
    expect(kindOf([5, 1])).toBe("split");
    expect(kindOf([4, 5])).toBe("happy");
    expect(kindOf([3, 4])).toBe("mixed");
    expect(kindOf([3])).toBeNull();
  });

  it("measures each vote against the coach's habit, pulls small samples to the average, and flags both-unhappy games", () => {
    const votes = [
      // A tough grader (always 2) and an easy one (always 5) on the same games: their habits cancel out.
      vote("g1", "tough", 2, ["r1", "r2"], { result: "lost", margin: 3 }),
      vote("g1", "easy", 5, ["r1", "r2"], { result: "won", margin: 3 }),
      vote("g2", "tough", 2, ["r1"], { result: "won", margin: 20 }),
      vote("g2", "easy", 5, ["r1"], { result: "lost", margin: 20 }),
      // Both benches unhappy with Cy.
      vote("g3", "c1", 1, ["r3"], { level: "REC", grade: 1, gym: "South Gym", host: "south", starts: "15:00" }),
      vote("g3", "c2", 2, ["r3"], { level: "REC", grade: 1, gym: "South Gym", host: "south", starts: "15:00" }),
    ];
    const r = analyze(votes, info);
    expect([r.votes, r.games]).toEqual([6, 3]);
    expect(r.benches).toEqual({ unhappy: 1, split: 2, happy: 0, mixed: 0, single: 0 });
    const by = Object.fromEntries(r.officials.map((o) => [o.name, o]));
    expect(by["Ann Ref"]).toMatchObject({ games: 2, votes: 4, raw: 3.5, sure: "some", losers: { avg: 3.5, n: 2 } });
    // Cy's 1.5 raw is pulled toward the League average (2.83) with only 2 votes, and stays lowest.
    expect(by["Cy Ref"].raw).toBe(1.5);
    expect(by["Cy Ref"].fair).toBeGreaterThan(1.5);
    expect(r.officials.at(-1)!.name).toBe("Cy Ref");
    expect(r.needsLook.map((n) => [n.name, n.why])).toEqual([["Cy Ref", ["1 game both benches unhappy"]]]);
    expect(r.needsLook[0].games[0]).toMatchObject({ ratings: [1, 2], kind: "unhappy", officials: ["Cy Ref"] });
    // Ann and Bo worked g1 together.
    expect(r.crews).toHaveLength(1);
    expect(r.crews[0]).toMatchObject({ a: "Ann Ref", b: "Bo Ref", games: 1 });
    const slip = (t: string) => r.slips.find((s) => s.title === t)!.buckets;
    expect(slip("COMP or REC")).toEqual([
      { label: "COMP", avg: 3.5, n: 4 },
      { label: "REC", avg: 1.5, n: 2 },
    ]);
    expect(slip("Close games or blowouts").map((b) => b.label)).toEqual(["Close (5 or less)", "Blowout (15+)"]);
    expect(slip("Winning or losing bench")).toEqual([
      { label: "Winning bench", avg: 3.5, n: 2 },
      { label: "Losing bench", avg: 3.5, n: 2 },
    ]);
    // Facilities: best average first, with their games, both-unhappy games, time slots and officials there.
    expect(r.facilities.map((f) => [f.name, f.host, f.games, f.avg, f.unhappy])).toEqual([
      ["North Gym", "north", 2, 3.5, 0],
      ["South Gym", "south", 1, 1.5, 1],
    ]);
    expect(r.facilities[1].times).toEqual([{ label: "Afternoon (2 on)", avg: 1.5, n: 2 }]);
    expect(r.facilities[0].officials.map((o) => [o.name, o.n])).toEqual([["Ann Ref", 4], ["Bo Ref", 2]]);
    expect(slip("By official's Level").map((b) => b.label)).toEqual(["Certified", "Experienced", "Student"]);

    // An officials group with only Bo: its games only, against the whole League's average.
    const g = analyze(votes, info, new Set(["r2"]));
    expect([g.average, g.votes, g.games]).toEqual([r.average, 2, 1]);
    expect(g.officials.map((o) => o.name)).toEqual(["Bo Ref"]);
    expect(g.needsLook).toEqual([]);
    expect(g.crews.map((c) => [c.a, c.b])).toEqual([["Ann Ref", "Bo Ref"]]);
    expect(g.slips.find((s) => s.title === "By official's Level")!.buckets).toEqual([{ label: "Student", avg: 3.5, n: 2 }]);
    expect(g.facilities.map((f) => [f.name, f.officials.map((o) => o.name)])).toEqual([["North Gym", ["Bo Ref"]]]);
  });

  it("Coach Habits: each coach's average against the League's, Tough, Typical or Easy once they have 3 votes", () => {
    const g = (n: number) => `g${n}`;
    const votes = [
      ...[1, 2, 3, 4].map((n) => vote(g(n), "tough", 1, ["r1"])),
      ...[1, 2, 3, 4].map((n) => vote(g(n), "easy", 5, ["r1"])),
      ...[5, 6, 7].map((n) => vote(g(n), "mid", 3, ["r1"])),
      vote(g(8), "new", 5, ["r1"]),
    ];
    const h = coachHabits(votes);
    // League average 38/12 = 3.17; the tough coach's habit (1 - 3.17) x 4/6 = -1.44.
    // Lowest average first; on a tie (easy and new both 5.00), more votes first.
    expect(h.map((c) => [c.coach, c.grade])).toEqual([
      ["tough", "Tough"],
      ["mid", "Typical"],
      ["easy", "Easy"],
      ["new", "Too few"],
    ]);
    expect(h[0]).toMatchObject({ votes: 4, avg: 1, vsLeague: -1.44, spread: [4, 0, 0, 0, 0] });
  });
});
