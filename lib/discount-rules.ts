// Registration discounts' math (Earl, Dec 26, 2026), shared by the server and the Pick teams confirmation (no database
// here). The organization's team-count tiers and its Discount Group for the paying organization; the better one only.

export type DiscountRules = { tiers: { minTeams: number; percent: number }[]; group: { name: string; percent: number } | null };
export type Discount = { percent: number; label: string };

// The discount for a checkout of `n` new paid registrations: the best tier reached, or the group's, whichever is more.
export function pickDiscount(rules: DiscountRules | null | undefined, n: number): Discount | null {
  if (!rules || n < 1) return null;
  const tier = rules.tiers.filter((t) => n >= t.minTeams).sort((a, b) => b.percent - a.percent || b.minTeams - a.minTeams)[0];
  const fromTier = tier ? { percent: tier.percent, label: `${tier.minTeams}+ teams: ${tier.percent}% off` } : null;
  const fromGroup = rules.group ? { percent: rules.group.percent, label: `${rules.group.name}: ${rules.group.percent}% off` } : null;
  if (fromTier && fromGroup) return fromGroup.percent > fromTier.percent ? fromGroup : fromTier;
  return fromTier ?? fromGroup;
}

// A price after a percent off (whole cents, rounded).
export const discounted = (cents: number, percent: number | null | undefined) => (percent ? Math.round((cents * (100 - percent)) / 100) : cents);
