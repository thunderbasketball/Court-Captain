// Weekly emails (lib/weekly-emails.ts), started by netlify/functions/weekly-emails.mjs every 15 minutes. Only with the
// job key (JOB_KEY, a setting on the host and in .env.local): without it, or with the wrong one, nothing happens.
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { isLiveSite, sendMail } from "@/lib/email";
import { runWeeklyEmails } from "@/lib/weekly-emails";
import { runActivityEmails } from "@/lib/league-activity";
import { runPushReminders } from "@/lib/push-reminders";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(req: Request) {
  const key = process.env.JOB_KEY ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (key.length < 32 || !same(got, key)) return new Response("Not allowed", { status: 403 });
  const r = await runWeeklyEmails({ pool: db, now: () => new Date(), sendMail, live: isLiveSite(), appUrl: process.env.APP_URL || "https://court-captain.com" });
  // League activity to Earl (lib/league-activity.ts): new changes every run, the week's summary on Sunday. Live site only.
  const activity = isLiveSite()
    ? await runActivityEmails({ pool: db, now: () => new Date(), sendMail, appUrl: process.env.APP_URL || "https://court-captain.com" }).catch((e) => {
        console.error("League activity emails failed:", e);
        return null;
      })
    : null;
  // Phone app reminders (lib/push-reminders.ts): confirm your games, rate the officiating. Live site only.
  const push = isLiveSite()
    ? await runPushReminders({ pool: db, now: () => new Date() }).catch((e) => {
        console.error("Phone reminders failed:", e);
        return null;
      })
    : null;
  return Response.json({ sent: r.sent, activity, push });
}
