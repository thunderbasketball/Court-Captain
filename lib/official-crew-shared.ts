// Officials per game's plain rules (lib/official-crew), apart so browser forms can use them.

export const CREW_GRADES = [
  -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
] as const;
export const MAX_CREW = 3;

// The rule before a group sets anything (and the database's fallback in crew_size).
export const defaultCrew = (grade: number): number => (grade <= 1 ? 1 : 2);

export const gradeName = (g: number): string =>
  g === -1
    ? "Pre-K"
    : g === 0
      ? "K"
      : g === 1
        ? "1st"
        : g === 2
          ? "2nd"
          : g === 3
            ? "3rd"
            : `${g}th`;

export type CrewRow = {
  grade: number;
  officials: number;
  standard: number;
  setBy: string | null;
  floor: number; // the fewest allowed: an officials group's, its Leagues' minimum for that grade; a League's, 1
};

// Checks a pick: a grade on the list and 1 to 3 officials.
export function crewInput(
  grade: unknown,
  officials: unknown,
): { grade: number; officials: number } | string {
  if (
    typeof grade !== "number" ||
    !(CREW_GRADES as readonly number[]).includes(grade)
  )
    return "Pick a grade.";
  if (
    typeof officials !== "number" ||
    !Number.isInteger(officials) ||
    officials < 1 ||
    officials > MAX_CREW
  )
    return `Pick 1 to ${MAX_CREW} officials.`;
  return { grade, officials };
}
