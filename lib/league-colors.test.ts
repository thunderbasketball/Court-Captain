import { describe, expect, it } from "vitest";
import { colorsFor } from "./league-colors";

describe("league colors", () => {
  it("keeps each picked color; gives the rest the first ones nobody picked", () => {
    const m = colorsFor([
      { name: "Scenic City Basketball", color: "sky" },
      { name: "Ft. Oglethorpe Recreation", color: null },
      { name: "Another League", color: null },
    ]);
    expect(m.get("Scenic City Basketball")).toBe("sky");
    expect(m.get("Another League")).toBe("violet");
    expect(m.get("Ft. Oglethorpe Recreation")).toBe("teal");
    expect(new Set(m.values()).size).toBe(3);
  });
});
