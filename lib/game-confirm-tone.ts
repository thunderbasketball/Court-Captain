// The check beside a team on a published game (SPEC.md section 14, coaches confirm their week's games): green once its
// coaches confirmed it (as it is now); not yet confirmed: yellow from Thursday morning before its Game Day (8 AM Eastern,
// 2 days before), red from Friday morning (8 AM, the day before); before that, no check. Plain, safe in the browser.
import { zonedTime } from "./time";

export type CheckTone = "green" | "yellow" | "red";
export const CHECK_HOUR = 8;

export function checkTone(confirmed: boolean, day: string, now: Date): CheckTone | null {
  if (confirmed) return "green";
  const [y, m, d] = day.split("-").map(Number);
  const at = (back: number) => zonedTime(y, m, d - back, CHECK_HOUR);
  if (now >= at(1)) return "red";
  if (now >= at(2)) return "yellow";
  return null;
}
