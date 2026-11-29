"use server";

import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { markRegistrationsSeen } from "@/lib/my-roles";

// Registrations were opened: My Roles' $ badge starts over from now (the organization's Owners only, checked there).
export async function seenRegistrations(org: string): Promise<void> {
  const user = await currentUser();
  if (!user || user.actingBy) return; // never while viewing as someone
  await markRegistrationsSeen({ pool: db, now: () => new Date() }, user, org);
}
