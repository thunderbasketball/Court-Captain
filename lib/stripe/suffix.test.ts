// The level on a card statement (Earl, Dec 24): THUNDER* REGIONAL. Stripe's suffix rules: letters, numbers, spaces.
import { describe, expect, it } from "vitest";
import { suffixOf } from "./statement";

describe("statement suffix", () => {
  it("uppercase, only letters/numbers/spaces, at most 10, at least one letter", () => {
    expect(suffixOf("Regional")).toBe("REGIONAL");
    expect(suffixOf("National")).toBe("NATIONAL");
    expect(suffixOf("Local <'*>")).toBe("LOCAL");
    expect(suffixOf("Super Elite Travel")).toBe("SUPER ELIT");
    expect(suffixOf("123")).toBeNull();
    expect(suffixOf(null)).toBeNull();
  });
});
