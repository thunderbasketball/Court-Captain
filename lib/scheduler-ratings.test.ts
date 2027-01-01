import { describe, expect, it } from "vitest";
import { flagOf, ratingsDay } from "./scheduler-ratings";

describe("The Scheduler's ratings pop-up", () => {
  it("shows Saturday to Tuesday only", () => {
    // Jan 2027: Sat 9, Sun 10, Mon 11, Tue 12, Wed 13, Thu 14, Fri 15.
    expect(["2027-01-09", "2027-01-10", "2027-01-11", "2027-01-12"].map(ratingsDay)).toEqual([true, true, true, true]);
    expect(["2027-01-13", "2027-01-14", "2027-01-15"].map(ratingsDay)).toEqual([false, false, false]);
  });
  it("flags who needs help, who to watch and who is doing well", () => {
    expect(flagOf({ average: 2.6, count: 2 }, { average: 1, count: 1 })).toBe("few");
    expect(flagOf({ average: 2.8, count: 5 }, { average: 3, count: 2 })).toBe("help");
    expect(flagOf({ average: 3.8, count: 6 }, { average: 3.3, count: 2 })).toBe("watch");
    expect(flagOf({ average: 4.2, count: 6 }, { average: 4.5, count: 2 })).toBe("good");
    expect(flagOf({ average: 3.5, count: 6 }, { average: 3.5, count: 2 })).toBeNull();
  });
});
