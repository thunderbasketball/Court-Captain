import { describe, expect, it } from "vitest";
import { popupDay } from "./assigner-day";

describe("Assigner's Game Day pop-up: Wednesday to Friday before the weekend's games", () => {
  it("shows Wed, Thu and Fri for that weekend only", () => {
    // Jan 2027: Wed 6, Thu 7, Fri 8, Sat 9, Sun 10.
    expect(popupDay("2027-01-06", "2027-01-09")).toBe(true); // Wed → Sat
    expect(popupDay("2027-01-06", "2027-01-10")).toBe(true); // Wed → Sun
    expect(popupDay("2027-01-07", "2027-01-09")).toBe(true); // Thu → Sat
    expect(popupDay("2027-01-08", "2027-01-08")).toBe(true); // Fri → a Friday night Game Day
    expect(popupDay("2027-01-08", "2027-01-10")).toBe(true); // Fri → Sun
  });
  it("never Saturday to Tuesday, nor for a later weekend", () => {
    expect(popupDay("2027-01-09", "2027-01-09")).toBe(false); // Sat
    expect(popupDay("2027-01-10", "2027-01-16")).toBe(false); // Sun
    expect(popupDay("2027-01-04", "2027-01-09")).toBe(false); // Mon
    expect(popupDay("2027-01-05", "2027-01-09")).toBe(false); // Tue
    expect(popupDay("2027-01-06", "2027-01-16")).toBe(false); // Wed → next weekend
    expect(popupDay("2027-01-08", "2027-01-07")).toBe(false); // already past
  });
});
