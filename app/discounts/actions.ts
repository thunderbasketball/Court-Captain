"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import * as d from "@/lib/registration-discounts";

// Home → Discounts. Session here; organization, feature and role (Owners, Directors of Programs) in lib/registration-discounts.
const deps = { pool: db, now: () => new Date() };
type R = { ok: true } | { ok: false; message: string };

async function run(fn: (user: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<R>): Promise<R> {
  const user = await currentUser();
  if (!user) return { ok: false, message: "Please log in again." };
  if (user.actingBy) return { ok: false, message: VIEW_ONLY };
  try {
    return await fn(user);
  } catch (e) {
    console.error("Discount change failed:", e);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
}

export async function saveTierAction(org: string, minTeams: string, percent: string) {
  return run((u) => d.saveDiscountTier(deps, u, org, { minTeams, percent }));
}
export async function removeTierAction(org: string, id: string) {
  return run((u) => d.removeDiscountTier(deps, u, org, id));
}
export async function saveGroupAction(org: string, id: string | null, name: string, percent: string) {
  return run((u) => d.saveDiscountGroup(deps, u, org, { id, name, percent }));
}
export async function removeGroupAction(org: string, id: string) {
  return run((u) => d.removeDiscountGroup(deps, u, org, id));
}
export async function addMemberAction(org: string, groupId: string, member: string) {
  return run((u) => d.addDiscountMember(deps, u, org, groupId, member));
}
export async function removeMemberAction(org: string, member: string) {
  return run((u) => d.removeDiscountMember(deps, u, org, member));
}
