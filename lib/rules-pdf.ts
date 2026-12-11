// A League's rules as a PDF (Earl, Dec 11: the blue Print did nothing on an iPhone; phones open a PDF in their own viewer,
// where Share → Print always works). Laid out like the printed page (app/rules/[id]): the organization, the title and
// Updated under a line, then each group's heading underlined and each section's bold title with its text; no contents;
// a section is never split across pages (only one longer than a page breaks), and a group's heading stays with its first
// section. Letter, half-inch margins, Helvetica; each page's foot says the rules' name and Page n of N.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { RulesSection } from "./rules-doc";

const W = 612;
const H = 792;
const M = 36; // half an inch
const BODY = 10.5;
const LEAD = 14;
const FOOT = 24; // kept free at the bottom for the page's foot

type Op =
  | { kind: "text"; text: string; x: number; size: number; bold?: boolean; grey?: boolean; dy: number }
  | { kind: "line"; thick: number; grey?: boolean; dy: number }
  | { kind: "gap"; dy: number };

export type RulesPdfInput = { org: string | null; name: string; updated: string | null; sections: RulesSection[] };

export async function rulesPdf(input: RulesPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${input.name} rules`);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // Only characters the standard fonts can write (an emoji or the like is left out; curly quotes and dashes stay).
  const ok = new Map<string, boolean>();
  const clean = (s: string) =>
    [...s.replace(/\t/g, " ")]
      .filter((ch) => {
        if (!ok.has(ch))
          try {
            regular.encodeText(ch);
            ok.set(ch, true);
          } catch {
            ok.set(ch, false);
          }
        return ok.get(ch);
      })
      .join("")
      .replace(/\s+/g, " ")
      .trim();

  // Words onto lines no wider than `width` (a word longer than a line is cut).
  const wrap = (text: string, font: PDFFont, size: number, width: number): string[] => {
    const lines: string[] = [];
    let line = "";
    for (let word of clean(text).split(" ").filter(Boolean)) {
      while (font.widthOfTextAtSize(word, size) > width) {
        let n = word.length - 1;
        while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
        if (line) {
          lines.push(line);
          line = "";
        }
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    return lines;
  };

  const height = (ops: Op[]) => ops.reduce((h, o) => h + o.dy, 0);
  const inner = W - 2 * M;

  // A group's heading (no text of its own): a gap, its name in capitals, a thick line.
  const groupOps = (s: RulesSection): Op[] => [
    { kind: "gap", dy: 10 },
    ...wrap(s.title.toUpperCase(), bold, 11, inner).map((t): Op => ({ kind: "text", text: t, x: M, size: 11, bold: true, dy: 15 })),
    { kind: "line", thick: 1.5, dy: 5 },
  ];

  // A section: its bold title, then its paragraphs, list items (indented with a bullet) and table rows (a thin line under).
  const sectionOps = (s: RulesSection): Op[] => {
    const indent = s.level === 3 ? 14 : 0;
    const x0 = M + indent;
    const width = inner - indent;
    const ops: Op[] = [{ kind: "gap", dy: 8 }];
    if (s.title) for (const t of wrap(s.title, bold, 12, width)) ops.push({ kind: "text", text: t, x: x0, size: 12, bold: true, dy: 16 });
    for (const b of s.blocks) {
      if (b.kind === "li") {
        const x = x0 + b.depth * 14;
        wrap(b.text, regular, BODY, width - b.depth * 14 - 10).forEach((t, i) => {
          if (i === 0) ops.push({ kind: "text", text: "•", x, size: BODY, dy: LEAD });
          ops.push({ kind: "text", text: t, x: x + 10, size: BODY, dy: i === 0 ? 0 : LEAD });
        });
      } else if (b.kind === "row") {
        for (const t of wrap(b.text, regular, 10, width)) ops.push({ kind: "text", text: t, x: x0, size: 10, dy: 13 });
        ops.push({ kind: "line", thick: 0.5, grey: true, dy: 3 });
      } else {
        for (const t of wrap(b.text, regular, BODY, width)) ops.push({ kind: "text", text: t, x: x0, size: BODY, dy: LEAD });
      }
      ops.push({ kind: "gap", dy: 2 });
    }
    return ops;
  };

  // The heading at the top of the first page.
  const head: Op[] = [];
  if (input.org) head.push({ kind: "text", text: clean(input.org).toUpperCase(), x: M, size: 10, bold: true, dy: 12 });
  for (const t of wrap(`${input.name} rules`, bold, 18, inner)) head.push({ kind: "text", text: t, x: M, size: 18, bold: true, dy: 22 });
  if (input.updated) head.push({ kind: "text", text: `Updated ${input.updated}`, x: M, size: 9, dy: 12 });
  head.push({ kind: "line", thick: 0.75, dy: 6 });

  // The pieces kept together: a group's heading with the section after it; each section on its own.
  const blocks: Op[][] = [head];
  const list = input.sections;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.title && !s.blocks.length) {
      const next = list[i + 1];
      if (next && next.blocks.length) {
        blocks.push([...groupOps(s), ...sectionOps(next)]);
        i++;
      } else blocks.push(groupOps(s));
    } else if (s.blocks.length || s.title) blocks.push(sectionOps(s));
  }

  const pages: PDFPage[] = [];
  let page = doc.addPage([W, H]);
  pages.push(page);
  let y = H - M;
  const bottom = M + FOOT;
  const newPage = () => {
    page = doc.addPage([W, H]);
    pages.push(page);
    y = H - M;
  };
  for (const ops of blocks) {
    const h = height(ops);
    // Move the whole piece to the next page when it doesn't fit, unless it's taller than a page anyway.
    if (y - h < bottom && y < H - M && h <= H - M - bottom) newPage();
    let first = true;
    for (const o of ops) {
      // At the top of a page a piece's leading gap is dropped.
      if (o.kind === "gap") {
        if (!(first && y === H - M)) y -= o.dy;
        continue;
      }
      first = false;
      if (y - o.dy < bottom) newPage(); // only inside a piece taller than a page
      y -= o.dy;
      if (o.kind === "text") {
        page.drawText(o.text, { x: o.x, y, size: o.size, font: o.bold ? bold : regular, color: o.grey ? rgb(0.4, 0.4, 0.4) : rgb(0, 0, 0) });
      } else {
        page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: o.thick, color: o.grey ? rgb(0.8, 0.8, 0.8) : rgb(0, 0, 0) });
      }
    }
  }

  // Each page's foot.
  const footName = clean(`${input.name} rules`);
  pages.forEach((p, i) => {
    const label = `${footName}  ·  Page ${i + 1} of ${pages.length}`;
    const size = 8;
    p.drawText(label, { x: (W - regular.widthOfTextAtSize(label, size)) / 2, y: M - 8, size, font: regular, color: rgb(0.45, 0.45, 0.45) });
  });
  return doc.save();
}
