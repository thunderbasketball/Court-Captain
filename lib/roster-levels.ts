// Spring tryouts (Earl, Dec 26): a family checks the team levels they're interested in, and a player is only considered
// for those. The roster board warns before offering a spot at a level they didn't check. Plain, so the board can use it.

// Whether a team's level is one the family didn't check. False when they weren't asked (a Winter or older sign-up).
export function uncheckedLevel(levels: string[] | null | undefined, level: string | null | undefined): boolean {
  if (!levels?.length || !level) return false;
  return !levels.some((l) => l.trim().toLowerCase() === level.trim().toLowerCase());
}

// The question asked before such a move.
export function uncheckedLevelAsk(firstName: string, level: string, levels: string[]): string {
  return `${firstName}'s family didn't check ${level} on the tryout form (they checked ${levels.join(", ")}). Families were told a player isn't considered for levels they didn't check. Offer the spot anyway?`;
}
