import "server-only";
import { db } from "@/lib/db";
import { isOrgAdmin } from "@/lib/org-admin";
import { isPlatformAdmin } from "@/lib/platform";
import type { currentUser } from "@/lib/auth/server";

// Who may open preview D: Scenic City's Owners and Admins and CourtCaptain staff. While one of them views the app as
// someone (View as), it's the real person who is checked, so the page opens as that coach or parent sees it.
export async function mayPreview(user: Awaited<ReturnType<typeof currentUser>>, org: string): Promise<boolean> {
  if (!user || org !== "scenic-city") return false;
  const real = user.actingBy?.coachId ?? user.coachId;
  return (await isOrgAdmin(db, real, org)) || (await isPlatformAdmin(db, real));
}
