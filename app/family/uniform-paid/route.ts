import { confirmUniformPayment } from "@/lib/uniform-payments";
import { goTo, stripeDeps } from "../../stripe/deps";

// Back from Stripe's card form (a Uniform fee, CourtUniforms Dec 24): asks Stripe whether it's paid; if so the uniform goes on
// the next vendor order. Then Home. The ids are checked against our own record and with Stripe (never trusted).
export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    const r = await confirmUniformPayment(stripeDeps(), url.searchParams.get("up"), url.searchParams.get("session_id"));
    return goTo(`/?uniformPaid=${!r.ok ? "failed" : r.paid ? "done" : "pending"}`);
  } catch (e) {
    console.error("Uniform payment check failed:", e);
    return goTo("/?uniformPaid=failed");
  }
}
