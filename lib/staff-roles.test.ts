import { describe, expect, it } from "vitest";
import { AREAS } from "./org-admin";
import { STAFF_GROUPS, areaTitle, groupAreas, staffTitles } from "./staff-roles";

describe("staff roles", () => {
  const all = AREAS.map((a) => a.key);

  it("every area sits in exactly one Director's group", () => {
    const placed = STAFF_GROUPS.flatMap(groupAreas);
    expect([...placed].sort()).toEqual([...all].sort());
    expect(new Set(placed).size).toBe(placed.length);
  });

  it("a Director when they hold every role of the group the organization offers, else each role", () => {
    expect(staffTitles(["programs", "scheduling", "scores", "gate", "facilities"], all)).toEqual(["Director of Events"]);
    expect(staffTitles(["scores", "gate"], all)).toEqual(["Scorer", "Gate Staff"]);
    // A host offers only some of Events: holding those is its Director of Events.
    expect(staffTitles(["scores", "gate", "facilities"], ["teams", "facilities", "support", "scores", "gate"])).toEqual(["Director of Events"]);
    expect(staffTitles(["support", "teams"], all)).toEqual(["Director of Support", "Rosters"]);
    expect(staffTitles(["officials", "assign"], all)).toEqual(["Director of Officials"]);
    expect(staffTitles(["assign"], all)).toEqual(["Scheduler"]);
    expect(staffTitles(["officials"], all)).toEqual(["Director of Officials"]); // the list holder is its Director
    expect(staffTitles([], all)).toEqual([]);
  });

  it("names each area by its role", () => {
    expect(["players", "practices", "teams", "programs", "scheduling", "assign", "support"].map(areaTitle)).toEqual([
      "Registration",
      "Development",
      "Rosters",
      "Registration",
      "Scheduler",
      "Scheduler",
      "Director of Support",
    ]);
  });
});
