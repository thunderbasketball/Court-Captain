import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { rulesPdf } from "./rules-pdf";
import type { RulesSection } from "./rules-doc";

const section = (id: string, lines: number, title = `Section ${id}`): RulesSection => ({
  id,
  title,
  level: 2,
  blocks: Array.from({ length: lines }, (_, i) => ({ kind: i % 2 ? "li" : "p", text: `Rule ${id}.${i} — “quoted” text that is long enough to wrap onto a second line on a letter page with half-inch margins 🏀`, depth: i % 3 === 1 ? 1 : 0 })),
});

describe("rules PDF", () => {
  it("makes a letter-size PDF, with emoji left out and long rules over several pages", async () => {
    const one = await PDFDocument.load(await rulesPdf({ org: "Scenic City Basketball", name: "Winter 🏀", updated: "December 2, 2026", sections: [section("a", 3)] }));
    expect(one.getPageCount()).toBe(1);
    expect(one.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(one.getTitle()).toBe("Winter 🏀 rules");

    // Many sections: several pages; a group heading with no text of its own is fine.
    const many = await rulesPdf({
      org: null,
      name: "Winter",
      updated: null,
      sections: [{ id: "g", title: "Game Format", level: 1, blocks: [] }, ...Array.from({ length: 12 }, (_, i) => section(String(i), 8))],
    });
    expect((await PDFDocument.load(many)).getPageCount()).toBeGreaterThan(2);

    // A section longer than a page still prints (it breaks).
    const long = await rulesPdf({ org: null, name: "Long", updated: null, sections: [section("x", 120)] });
    expect((await PDFDocument.load(long)).getPageCount()).toBeGreaterThan(1);
  });
});
