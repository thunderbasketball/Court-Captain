import { describe, expect, it } from "vitest";
import { matches, searchWords } from "./league-search";

describe("League page search", () => {
  it("takes 2 to 40 characters, up to 4 words", () => {
    expect(searchWords("a")).toBeNull();
    expect(searchWords(7)).toBeNull();
    expect(searchWords("x".repeat(41))).toBeNull();
    expect(searchWords("  Ava  L. ")).toEqual(["ava", "l"]);
  });
  it("matches every word, any order, any case; a public name only", () => {
    expect(matches("Ava L.", ["ava"])).toBe(true);
    expect(matches("Ava L.", ["l", "ava"])).toBe(true);
    expect(matches("Ava L.", ["lopez"])).toBe(false);
    expect(matches("5G Thunder Jenkins 5th Girls REC", ["jenkins", "5g"])).toBe(true);
  });
});
