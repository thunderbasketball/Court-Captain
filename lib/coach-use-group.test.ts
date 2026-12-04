import { describe, expect, it } from "vitest";
import { byOrgTeamPerson } from "./coach-use";

const row = (org: string, teamId: string, coach: string, done: boolean, at: string | null = null) => ({
  org, teamId, team: `T${teamId}`, coach, first: coach, last: "X", done, at: at ? new Date(at) : null,
});

describe("byOrgTeamPerson", () => {
  it("groups by organization, then team, then person, fewest done first, with when", () => {
    const parts = byOrgTeamPerson([
      row("A", "1", "Ann", true, "2026-12-03T23:42:00Z"),
      row("A", "1", "Bo", false),
      row("A", "2", "Ann", false), // Ann isn't done on every A team: not done in A
      row("B", "3", "Cy", true, "2026-12-02T15:00:00Z"),
    ]);
    expect(parts.map((p) => [p.name, p.using, p.total])).toEqual([["A", 0, 2], ["B", 1, 1]]);
    const a = parts[0].kids!;
    expect(a.map((t) => [t.name, t.using, t.total])).toEqual([["T2", 0, 1], ["T1", 1, 2]]);
    expect(a[1].people).toEqual([
      { name: "Bo X", done: false, at: null },
      { name: "Ann X", done: true, at: "Thu, Dec 3, 6:42 PM" },
    ]);
  });
});
