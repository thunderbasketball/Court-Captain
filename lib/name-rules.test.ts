import { describe, expect, it } from "vitest";
import { cleanName } from "./auth/validate";
import { nameToFinish } from "./name-needed";

describe("names", () => {
  it("allow one nickname in quotes or parentheses, and stay formula-safe", () => {
    expect(cleanName("Quadarius (Snow)")).toBe("Quadarius (Snow)");
    expect(cleanName('Quadarius "Snow"')).toBe('Quadarius "Snow"');
    expect(cleanName("Chris “CJ” Jones")).toBe('Chris "CJ" Jones');
    expect(cleanName("Jo ( Snow )")).toBe("Jo (Snow)");
    expect(cleanName("O'Neil-Smith Jr.")).toBe("O'Neil-Smith Jr.");
    for (const bad of ["=cmd", "+1", "@x", "(Snow)", "A (B) (C)", 'A "B', "Ann <b>", "a".repeat(41)]) expect(cleanName(bad)).toBeNull();
  });
  it("ask for a TBD first or last name, never while viewed as them", () => {
    expect(nameToFinish({ firstName: "Quadarius (Snow)", lastName: "TBD" })).toEqual({ first: false, last: true });
    expect(nameToFinish({ firstName: "tbd", lastName: "Jones" })).toEqual({ first: true, last: false });
    expect(nameToFinish({ firstName: "Ann", lastName: "Jones" })).toBeNull();
    expect(nameToFinish({ firstName: "Ann", lastName: "TBD", actingBy: { coachId: "1", name: "Earl" } })).toBeNull();
  });
});
