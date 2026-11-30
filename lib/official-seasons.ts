// Officials' seasons (SPEC.md section 14, Officials): a game's season by its date (Eastern): Winter November–February,
// Spring March–June, Fall July–October. An official is on the list to assign for a game when they aren't Inactive and
// that season is marked. Safe for the browser (no server code).
export const SEASONS = ["Spring", "Fall", "Winter"] as const;
export type Season = (typeof SEASONS)[number];
export const BADGES = ["Inactive", ...SEASONS] as const;
export type Badge = (typeof BADGES)[number];

// "YYYY-MM-DD" (or any date string starting so) → its season.
export function seasonOf(date: string): Season {
  const m = Number(date.slice(5, 7));
  return m >= 11 || m <= 2 ? "Winter" : m <= 6 ? "Spring" : "Fall";
}

export const assignable = (o: { inactive: boolean; seasons: readonly string[] }, season: Season) => !o.inactive && o.seasons.includes(season);
