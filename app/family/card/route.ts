import { confirmCardChange } from "@/lib/fee-cards";
import { goTo, stripeDeps } from "../../stripe/deps";

// Back from Stripe's form for Change card (a payment plan, Earl Dec 24): asks Stripe what card it saved; if one, the
// plan's payments left are charged to it. Then Home. The ids are checked against our own record and with Stripe.
export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    const r = await confirmCardChange(stripeDeps(), url.searchParams.get("cc"), url.searchParams.get("session_id"));
    return goTo(`/?cardChanged=${!r.ok ? "failed" : r.done ? "done" : "pending"}`);
  } catch (e) {
    console.error("Card change check failed:", e);
    return goTo("/?cardChanged=failed");
  }
}
