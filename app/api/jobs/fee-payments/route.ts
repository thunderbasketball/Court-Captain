// Fee payments (lib/fee-charges.ts: reminders, a payment plan's monthly charges, retries), started by
// netlify/functions/fee-payments.mjs every 15 minutes. Only with the job key (JOB_KEY, a setting on the host and in
// .env.local): without it, or with the wrong one, nothing happens.
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { runFeeJob } from "@/lib/fee-charges";
import { runTryoutDigest } from "@/lib/tryout-digest";
import { stripeApi } from "@/lib/stripe/client";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(req: Request) {
  const key = process.env.JOB_KEY ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (key.length < 32 || !same(got, key)) return new Response("Not allowed", { status: 403 });
  const appUrl = process.env.APP_URL || "https://court-captain.com";
  const r = await runFeeJob({ pool: db, stripe: stripeApi(), now: () => new Date(), send: sendMail, appUrl });
  // The daily tryout summary to Directors of Programs (lib/tryout-digest.ts), from 7 AM Eastern, once a day.
  let digest = { sent: 0 };
  try {
    digest = await runTryoutDigest({ pool: db, now: () => new Date(), send: sendMail, appUrl });
  } catch (e) {
    console.error("Tryout summary failed:", e);
  }
  return Response.json({ ...r, tryoutSummaries: digest.sent });
}
