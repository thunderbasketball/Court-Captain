import { describe, expect, it } from "vitest";
import { joinDivisions } from "./division-label";

describe("joinDivisions", () => {
  it("joins grades back to back, per gender", () => {
    expect(joinDivisions(["Boys 4th–5th", "Boys 6th–7th", "Boys 8th–9th", "Girls 6th–8th", "Girls 4th–5th"])).toBe("Boys 4th–9th · Girls 4th–8th");
  });
  it("keeps a gap apart, single grades and K", () => {
    expect(joinDivisions(["Boys K–1st", "Boys 2nd", "Boys 6th–7th", "Coed Pre-K"])).toBe("Boys K–2nd, 6th–7th · Coed Pre-K");
  });
  it("keeps names it can't read", () => {
    expect(joinDivisions(["Boys 4th–5th", "another division"])).toBe("Boys 4th–5th · another division");
  });
});
