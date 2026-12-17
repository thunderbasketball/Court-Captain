// Group texts hold at most 19 people: split a list into the fewest groups of 19 or less, as equal as can be
// (40 → 14, 13, 13).
export function textGroups<T>(list: T[], max = 19): T[][] {
  const n = Math.ceil(list.length / max);
  if (n <= 1) return list.length ? [list] : [];
  const base = Math.floor(list.length / n);
  const extra = list.length % n;
  const out: T[][] = [];
  let at = 0;
  for (let i = 0; i < n; i++) {
    const size = base + (i < extra ? 1 : 0);
    out.push(list.slice(at, at + size));
    at += size;
  }
  return out;
}
