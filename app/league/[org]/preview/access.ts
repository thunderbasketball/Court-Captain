import "server-only";
import { db } from "@/lib/db";
import { isOrgAdmin } from "@/lib/org-admin";
import { isPlatformAdmin } from "@/lib/platform";
import type { currentUser } from "@/lib/auth/server";

// Who may open preview D: Scenic City's Owners and Admins, CourtCaptain staff, and (Earl, Dec 9: one view for every
// organization, its Owners first) any organization's Owners and Admins. While one of them views the app as someone
// (View as), it's the real person who is checked, so the page opens as that coach or parent sees it.
export async function mayPreview(
  user: Awaited<ReturnType<typeof currentUser>>,
  org: string,
): Promise<boolean> {
  if (!user || org !== "scenic-city") return false;
  const real = user.actingBy?.coachId ?? user.coachId;
  if ((await isOrgAdmin(db, real, org)) || (await isPlatformAdmin(db, real)))
    return true;
  return !!(
    await db.query(
      "select 1 from org_roles where coach_id = $1 and role in ('Owner', 'Admin') limit 1",
      [real],
    )
  ).rowCount;
}
