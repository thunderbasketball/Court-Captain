import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { parseHomeReport, recordHomeScreen } from "@/lib/home-screen";

// A phone reports the 📲 home screen pop-up (app/AddToHomeScreen.tsx): shown, Got it, Not now, Installed, or opened
// from the home screen icon (lib/home-screen.ts). Anyone may report (logged out too); everything sent is checked, and
// who is logged in comes from the session, never from the phone.
export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > 300) return new Response(null, { status: 413 });
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {}
  const r = parseHomeReport(body);
  if (!r) return new Response(null, { status: 400 });
  const user = await currentUser().catch(() => null);
  await recordHomeScreen(db, { ...r, coachId: user?.coachId ?? null }, new Date());
  return new Response(null, { status: 204 });
}
