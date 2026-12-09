// A court's allowed divisions, read easily: grades back to back joined per gender (Boys 4th–5th, Boys 6th–7th and
// Boys 8th–9th: Boys 4th–9th; Earl, Dec 7). A name it can't read ("Boys 4th–5th" style) is kept as it is.
const GRADE: Record<string, number> = { "Pre-K": -1, K: 0 };
const num = (g: string) => (g in GRADE ? GRADE[g] : /^\d+(st|nd|rd|th)$/.test(g) ? parseInt(g, 10) : null);
const ord = (n: number) => (n === -1 ? "Pre-K" : n === 0 ? "K" : `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`);
const NAME = /^(Boys|Girls|Coed) (Pre-K|K|\d+(?:st|nd|rd|th))(?:[–-](Pre-K|K|\d+(?:st|nd|rd|th)))?( \(.+\))?$/;

export function joinDivisions(names: string[]): string {
  const groups = new Map<string, [number, number][]>(); // "Boys" (or "Boys|(Program)") → grade runs
  const other: string[] = [];
  for (const n of names) {
    const m = NAME.exec(n);
    const a = m && num(m[2]);
    const b = m && (m[3] ? num(m[3]) : a);
    if (!m || a == null || b == null) {
      other.push(n);
      continue;
    }
    const k = `${m[1]}|${m[4] ?? ""}`;
    groups.set(k, [...(groups.get(k) ?? []), [a, b]]);
  }
  const out: string[] = [];
  for (const [k, runs] of groups) {
    const [gender, prog] = k.split("|");
    const joined: [number, number][] = [];
    for (const r of [...runs].sort((x, y) => x[0] - y[0])) {
      const last = joined.at(-1);
      if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
      else joined.push([...r]);
    }
    out.push(`${gender} ${joined.map(([a, b]) => (a === b ? ord(a) : `${ord(a)}–${ord(b)}`)).join(", ")}${prog}`);
  }
  return [...out, ...other].join(" · ");
}
