import { confirmPlayerPayment } from "@/lib/player-fees";
import { goTo, stripeDeps } from "../../stripe/deps";

// Back from Stripe's card form (a player's team fee, Earl Dec 22): asks Stripe whether it's paid; if so the player is
// on the roster. Then Home, with how it went. The ids are checked against our own record and with Stripe (never trusted).
export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    const r = await confirmPlayerPayment(stripeDeps(), url.searchParams.get("pp"), url.searchParams.get("session_id"));
    return goTo(`/?feePaid=${!r.ok ? "failed" : r.paid ? "done" : "pending"}`);
  } catch (e) {
    console.error("Fee payment check failed:", e);
    return goTo("/?feePaid=failed");
  }
}
