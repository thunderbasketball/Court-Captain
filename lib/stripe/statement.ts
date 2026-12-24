// A card statement's suffix (after the account's shortened descriptor, "THUNDER* REGIONAL"): Stripe's rules: letters,
// numbers and spaces (no < > \ ' " *), at least one letter, short enough to fit beside the prefix (22 in all). Null when
// nothing is left.
export function suffixOf(v: string | null | undefined): string | null {
  const s = (v ?? "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 10).trim();
  return /[A-Z]/.test(s) ? s : null;
}
