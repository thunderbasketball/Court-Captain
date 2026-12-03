"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { orgHasArea } from "@/lib/org-admin";
import { isOrgSlug } from "@/lib/orgs";
import { reftownDayPlaces, reftownGames, reftownPreview, reftownUnplaced, saveReftownDayPlaces, type RefPlace, type RefPreview } from "@/lib/reftown";

// ⬇ RefTown's preview (app/RefTownButton.tsx): the file's rows with anything to check first. The same people as the
// download (app/reftown/route.ts), checked here.
export async function previewReftown(org: string, day: string): Promise<({ ok: true; places: RefPlace[] } & RefPreview) | { ok: false; message: string }> {
  const user = await currentUser();
  if (!user) return { ok: false, message: "Please log in again." };
  if (!isOrgSlug(org) || typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, message: "That Game Day isn't there." };
  if (!(await orgHasArea(db, user.coachId, org, "programs", "scheduling"))) return { ok: false, message: "This export isn't available to you." };
  const [games, unplaced, places] = await Promise.all([reftownGames(db, org, day), reftownUnplaced(db, org, day), reftownDayPlaces(db, user, org, day)]);
  return { ok: true, ...reftownPreview(games, unplaced), places: places.ok ? places.places : [] };
}

// The preview's Gyms card: each court of the day in RefTown or left out, and its RefTown names (checked in lib/reftown).
export async function saveReftownGyms(org: string, day: string, list: { key: string; location: string; subLocation: string; excluded: boolean }[]) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  return saveReftownDayPlaces({ pool: db, now: () => new Date() }, user, org, day, list);
}
