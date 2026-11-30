// The nightly Game Day backup packet (lib/backup-packet.ts), started by netlify/functions/backup-packet.mjs at midnight
// Eastern, Sunday night through Friday night. Only with the job key (JOB_KEY, a setting on the host and in .env.local):
// without it, or with the wrong one, nothing happens. It emails CourtCaptain's Owners only, whoever calls it.
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { runPacket } from "@/lib/backup-packet";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(req: Request) {
  const key = process.env.JOB_KEY ?? "";
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (key.length < 32 || !same(got, key)) return new Response("Not allowed", { status: 403 });
  const r = await runPacket({ pool: db, now: () => new Date(), mail: sendMail }, "nightly");
  return Response.json({ days: r.days, sent: r.sent.length, problem: r.problem });
}
