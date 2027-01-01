// Runs once when the server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    // The TeamSnap sheet sync is gone (Jan 1, 2027: Earl no longer uses TeamSnap; Winter 26/27's players stay as the
    // app's record).
    // The automatic unread emails (lib/notify/scheduler) are off (Nov 24; may be revisited).
  }
}
