// A team's schedule request beside its name: the times it asked not to play, in parentheses, back-to-back times joined
// (5–7 PM and 7–9 PM: 5–9 PM), the team's and the League's alike (Earl, Dec 7).
const clock = (m: number) => {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return { t: `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}`, ap: h < 12 ? "AM" : "PM" };
};
const span = (a: number, b: number) => {
  const x = clock(a);
  const y = clock(b);
  return x.ap === y.ap ? `${x.t}–${y.t} ${y.ap}` : `${x.t} ${x.ap}–${y.t} ${y.ap}`;
};
export function askedLabel(off: { label: string; start: number; end: number }[]) {
  const out: [number, number][] = [];
  for (const b of [...off].sort((a, c) => a.start - c.start)) {
    const last = out.at(-1);
    if (last && b.start <= last[1]) last[1] = Math.max(last[1], b.end);
    else out.push([b.start, b.end]);
  }
  return out.map(([a, b]) => span(a, b)).join(", ");
}
