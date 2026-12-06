// Weekly emails (lib/weekly-emails.ts), started by netlify/functions/weekly-emails.mjs every 15 minutes. Only with the
// job key (JOB_KEY, a setting on the host and in .env.local): without it, or with the wrong one, nothing happens.
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { isLiveSite, sendMail } from "@/lib/email";
import { runWeeklyEmails } from "@/lib/weekly-emails";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(req: Request) {
  const key = process.env.JOB_KEY ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (key.length < 32 || !same(got, key)) return new Response("Not allowed", { status: 403 });
  const r = await runWeeklyEmails({ pool: db, now: () => new Date(), sendMail, live: isLiveSite(), appUrl: process.env.APP_URL || "https://court-captain.com" });
  return Response.json({ sent: r.sent });
}
