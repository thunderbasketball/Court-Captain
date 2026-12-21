import "server-only";
import type { currentUser } from "@/lib/auth/server";

// Who gets the new view logged in: everyone logged in (Earl, Dec 21: all users switched to the new view; the Classic
// view is a link, lib/classic-view.ts). Until then it was Owners, Admins and CourtCaptain staff. While someone views the
// app as another person (View as), the page opens as that person sees it.
export async function mayPreview(
  user: Awaited<ReturnType<typeof currentUser>>,
  org: string,
): Promise<boolean> {
  return !!user && org === "scenic-city";
}
