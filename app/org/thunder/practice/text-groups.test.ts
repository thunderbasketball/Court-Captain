import { describe, expect, it } from "vitest";
import { textGroups } from "./text-groups";

const sizes = (n: number) => textGroups(Array.from({ length: n }, (_, i) => i)).map((g) => g.length);

describe("textGroups", () => {
  it("keeps 19 or less in one group", () => {
    expect(sizes(0)).toEqual([]);
    expect(sizes(1)).toEqual([1]);
    expect(sizes(19)).toEqual([19]);
  });
  it("splits into the fewest equal groups of 19 or less, keeping everyone once", () => {
    expect(sizes(20)).toEqual([10, 10]);
    expect(sizes(29)).toEqual([15, 14]);
    expect(sizes(34)).toEqual([17, 17]);
    expect(sizes(40)).toEqual([14, 13, 13]);
    expect(textGroups(Array.from({ length: 40 }, (_, i) => i)).flat()).toEqual(Array.from({ length: 40 }, (_, i) => i));
  });
});
