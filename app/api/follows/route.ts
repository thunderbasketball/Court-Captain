import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { parseFollowReport, recordFollows } from "@/lib/team-followers";

// A device reports the teams it follows (app/FollowReport.tsx), for each team's follower number (lib/team-followers.ts).
// Anyone may report (logged out too); everything sent is checked, and whether the device is a team's staff or family
// comes from the session, never from the device.
export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > 2000) return new Response(null, { status: 413 });
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {}
  const r = parseFollowReport(body);
  if (!r) return new Response(null, { status: 400 });
  const user = await currentUser().catch(() => null);
  // Viewing as someone else (an Owner's "view as") never counts as that person's device.
  await recordFollows(db, { ...r, coachId: user && !user.actingBy ? user.coachId : null }, new Date());
  return new Response(null, { status: 204 });
}
