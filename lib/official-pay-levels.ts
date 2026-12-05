// The official Levels that are paid per game (lib/official-pay), kept apart so browser forms can list them.
export const PAID_LEVELS = ["Certified", "Experienced", "Student"] as const;
export type PaidLevel = (typeof PAID_LEVELS)[number];
export type PayRates = Record<PaidLevel, number | null>; // cents per game (null: not set)
