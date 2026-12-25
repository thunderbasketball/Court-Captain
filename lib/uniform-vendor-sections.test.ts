// The vendor's order in sections (Earl, Dec 24): GIRLS then BOYS, and with more than one Program, each Program's own.
import { describe, expect, it } from "vitest";
import { orderCsv, orderText, type VendorRow } from "./uniform-vendor";

const row = (team: string, gender: string, name: string, program: string | null): VendorRow => ({
  teamId: team,
  team,
  gender,
  registrantId: name,
  name,
  number: "9",
  size: "YM",
  program,
});

describe("the vendor order's sections", () => {
  it("one Program: GIRLS, then BOYS, as before", () => {
    const text = orderText([row("4G A", "Girls", "ZED", "Winter (26/27)"), row("4B A", "Boys", "YOUNG", "Winter (26/27)")], false, "Earl X", "Dec 24", "20261224");
    expect(text).toContain("\nGIRLS\n");
    expect(text).toContain("\nBOYS\n");
    expect(text).not.toContain("WINTER");
  });
  it("two Programs: each Program's GIRLS and BOYS, earliest Program first", () => {
    const rows = [
      row("4G A", "Girls", "ZED", "Winter (26/27)"),
      row("4B A", "Boys", "YOUNG", "Winter (26/27)"),
      row("4G Epps", "Girls", "RAY", "Spring 2027"),
    ];
    const text = orderText(rows, false, "Earl X", "Dec 24", "20261224");
    const at = (s: string) => text.indexOf(s);
    expect(at("WINTER (26/27) · GIRLS")).toBeGreaterThan(0);
    expect(at("WINTER (26/27) · BOYS")).toBeGreaterThan(at("WINTER (26/27) · GIRLS"));
    expect(at("SPRING 2027 · GIRLS")).toBeGreaterThan(at("WINTER (26/27) · BOYS"));
    expect(orderCsv(rows, "20261224")).toContain("SPRING 2027 · GIRLS");
  });
});
