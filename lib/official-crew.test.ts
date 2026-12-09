import { describe, expect, it } from "vitest";
import { crewInput, defaultCrew, gradeName } from "./official-crew-shared";

describe("officials per game", () => {
  it("starts from the rule before: Pre-K, K and 1st one official, every other grade two", () => {
    expect([-1, 0, 1].map(defaultCrew)).toEqual([1, 1, 1]);
    expect([2, 5, 12].map(defaultCrew)).toEqual([2, 2, 2]);
  });

  it("takes 1 to 3 officials for a grade on the list", () => {
    expect(crewInput(4, 3)).toEqual({ grade: 4, officials: 3 });
    expect(crewInput(0, 1)).toEqual({ grade: 0, officials: 1 });
    expect(crewInput(4, 4)).toBe("Pick 1 to 3 officials.");
    expect(crewInput(4, 0)).toBe("Pick 1 to 3 officials.");
    expect(crewInput(4, 1.5)).toBe("Pick 1 to 3 officials.");
    expect(crewInput(13, 2)).toBe("Pick a grade.");
    expect(crewInput("4", 2)).toBe("Pick a grade.");
  });

  it("names the grades", () => {
    expect([-1, 0, 1, 2, 3, 4, 12].map(gradeName)).toEqual([
      "Pre-K",
      "K",
      "1st",
      "2nd",
      "3rd",
      "4th",
      "12th",
    ]);
  });
});
