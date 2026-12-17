import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { forgetPushDevice, parsePushReport, savePushDevice } from "@/lib/push";

// The CourtCaptain phone app's page reports its push token (app/AppPush.tsx; lib/push.ts). Logged in: the phone gets
// that person's notifications. Logged out: it gets nobody's. Who is logged in comes from the session, never the phone;
// viewing as someone else changes nothing. Answers whether someone is logged in, so the app asks for permission only then.
export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > 400) return new Response(null, { status: 413 });
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {}
  const r = parsePushReport(body);
  if (!r) return new Response(null, { status: 400 });
  const user = await currentUser().catch(() => null);
  if (r.token) {
    if (!user) await forgetPushDevice(db, r.token);
    else if (!user.actingBy) await savePushDevice(db, { token: r.token, platform: r.platform, coachId: user.coachId }, new Date());
  }
  return Response.json({ in: !!user && !user.actingBy });
}
