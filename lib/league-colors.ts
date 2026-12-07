// The slot colors for leagues on an officials group's Games to officiate board (never red, amber or green: those mean
// a problem or a fit). The group picks one per league in CourtSync → Leagues to officiate; otherwise the board picks
// the first one no other league uses. Static class names so Tailwind keeps them. Keys match migration 259.
export const LEAGUE_COLORS = {
  sky: { name: "Sky", swatch: "bg-sky-500", card: "bg-sky-50 border-l-4 border-sky-500 dark:bg-sky-500/10", tag: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300" },
  violet: { name: "Violet", swatch: "bg-violet-500", card: "bg-violet-50 border-l-4 border-violet-500 dark:bg-violet-500/10", tag: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300" },
  teal: { name: "Teal", swatch: "bg-teal-500", card: "bg-teal-50 border-l-4 border-teal-500 dark:bg-teal-500/10", tag: "bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300" },
  fuchsia: { name: "Fuchsia", swatch: "bg-fuchsia-500", card: "bg-fuchsia-50 border-l-4 border-fuchsia-500 dark:bg-fuchsia-500/10", tag: "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-500/15 dark:text-fuchsia-300" },
  indigo: { name: "Indigo", swatch: "bg-indigo-500", card: "bg-indigo-50 border-l-4 border-indigo-500 dark:bg-indigo-500/10", tag: "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300" },
  cyan: { name: "Cyan", swatch: "bg-cyan-500", card: "bg-cyan-50 border-l-4 border-cyan-500 dark:bg-cyan-500/10", tag: "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/15 dark:text-cyan-300" },
  blue: { name: "Blue", swatch: "bg-blue-600", card: "bg-blue-50 border-l-4 border-blue-600 dark:bg-blue-500/10", tag: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300" },
  pink: { name: "Pink", swatch: "bg-pink-500", card: "bg-pink-50 border-l-4 border-pink-500 dark:bg-pink-500/10", tag: "bg-pink-100 text-pink-800 dark:bg-pink-500/15 dark:text-pink-300" },
  slate: { name: "Slate", swatch: "bg-slate-500", card: "bg-slate-100 border-l-4 border-slate-500 dark:bg-slate-500/15", tag: "bg-slate-200 text-slate-800 dark:bg-slate-500/20 dark:text-slate-200" },
  orange: { name: "Orange", swatch: "bg-orange-500", card: "bg-orange-50 border-l-4 border-orange-500 dark:bg-orange-500/10", tag: "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300" },
} as const;
export type LeagueColor = keyof typeof LEAGUE_COLORS;
export const COLOR_KEYS = Object.keys(LEAGUE_COLORS) as LeagueColor[];
export const isLeagueColor = (v: unknown): v is LeagueColor => typeof v === "string" && v in LEAGUE_COLORS;

// Each league's color on the board: its picked one, else the first not picked by another (in name order).
export function colorsFor(leagues: { name: string; color: LeagueColor | null }[]): Map<string, LeagueColor> {
  const out = new Map<string, LeagueColor>();
  const taken = new Set(leagues.flatMap((l) => (l.color ? [l.color] : [])));
  let i = 0;
  for (const l of [...leagues].sort((a, b) => a.name.localeCompare(b.name))) {
    if (l.color) out.set(l.name, l.color);
    else {
      const c = COLOR_KEYS.find((k) => !taken.has(k)) ?? COLOR_KEYS[i++ % COLOR_KEYS.length]; // all 10 used: share
      out.set(l.name, c);
      taken.add(c);
    }
  }
  return out;
}
