import { VIEW_ONLY, phoneUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { easternDate } from "@/lib/time";
import { saveScore, scoreOrgs } from "@/lib/scores";

// The phone app's Scores (SPEC.md section 13), the same rules as Home's Scores card: who may, and when scores open
// (45 minutes after the start; a forfeit any time), are checked in lib/scores from the roles read on this request.
const out = (message: string, status = 401) => Response.json({ ok: false, message }, { status });

// Each organization this person scores for, with its games (newest Game Day first), and today (Eastern).
export async function GET(request: Request) {
  const user = await phoneUser(request);
  if (!user) return out("Please log in again.");
  const now = new Date();
  return Response.json({ ok: true, today: easternDate(now), orgs: await scoreOrgs(db, user, now) });
}

// Save a game's final score, a forfeit ("home" or "away": who forfeited), or clear it (both scores empty).
export async function POST(request: Request) {
  const user = await phoneUser(request);
  if (!user) return out("Please log in again.");
  if (user.actingBy) return out(VIEW_ONLY, 403);
  const body = (await request.json().catch(() => null)) as { id?: unknown; home?: unknown; away?: unknown; forfeit?: unknown } | null;
  if (!body) return out("That didn't come through. Please try again.", 400);
  try {
    return Response.json(await saveScore({ pool: db, now: () => new Date() }, user, String(body.id ?? ""), { home: body.home, away: body.away, forfeit: body.forfeit }));
  } catch (e) {
    console.error("Phone score save failed:", e);
    return out("Something went wrong. Please try again.", 500);
  }
}
