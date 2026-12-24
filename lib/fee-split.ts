// Splitting a player's fee into payments (Earl, Dec 22). No database here: 👪 My family's Pay buttons use it too.
import { cardFee } from "./stripe/card-fee";

// A fee split into n payments: equal parts, the 1st taking any odd cents.
export function splitCents(total: number, n: number): number[] {
  const parts = Math.max(1, Math.floor(n));
  const each = Math.floor(total / parts);
  return Array.from({ length: parts }, (_, i) => (i === 0 ? total - each * (parts - 1) : each));
}

// "YYYY-MM-DD" n months after a date, kept to the month's last day (Jan 31 → Feb 28).
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

// What paying looks like for one accepted offer (shown in 👪 My family before Stripe's form opens).
export type PayChoice = { full: { cents: number; card: number }; parts: { n: number; first: number; card: number; each: number } | null };
export function payChoice(feeCents: number, payments: number, familyPaysCardFee = true): PayChoice {
  const fee = (c: number) => (familyPaysCardFee ? cardFee(c) : 0);
  const split = splitCents(feeCents, payments);
  return {
    full: { cents: feeCents, card: fee(feeCents) },
    parts: payments > 1 ? { n: payments, first: split[0], card: fee(split[0]), each: split[1] } : null,
  };
}


// A card's last good day from its expiry month ("2027-01" → "2027-01-31"); null when Stripe didn't give one.
export function expiresOn(month: string | null | undefined): string | null {
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return null;
  const [y, m] = month.split("-").map(Number);
  if (m < 1 || m > 12) return null;
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
// "01/27" for a card's expiry day.
export const expiryWords = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
