// The time the game confirmation pop-up goes by (Earl, Dec 21: to try it before a game is 96 hours away).
// Only on this Mac (`npm run dev`): CONFIRM_TEST_AT in .env.local (e.g. 2027-01-07T12:00:00-05:00) makes the pop-up, its
// 5-minute check and the green ✓ act as at that time. Never on the live site: there it is always now.
export function confirmNow(): Date {
  const at = process.env.CONFIRM_TEST_AT;
  if (process.env.NODE_ENV !== "production" && at) {
    const d = new Date(at);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date();
}
