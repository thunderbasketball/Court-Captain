"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { hideSetup } from "@/lib/org-setup";
import { isOrgSlug } from "@/lib/orgs";

// 📋 Get set up's Hide this: the person and their role there are checked again in lib/org-setup.
export async function hideSetupCard(org: unknown) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  if (!isOrgSlug(org)) return { ok: false as const, message: "Reload the page and try again." };
  return hideSetup(db, user, org, new Date());
}
