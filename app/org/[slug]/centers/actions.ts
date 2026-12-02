"use server";

import { revalidatePath } from "next/cache";
import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import * as centers from "@/lib/centers";

// Session checked here; CourtCenters and the Director of Centers role are checked in lib/centers.
async function guarded<T extends { ok: boolean }>(org: string, fn: (user: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<T>) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    const r = await fn(user);
    if (r.ok) revalidatePath(`/org/${org}`);
    return r;
  } catch (e) {
    console.error("Center change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
const deps = () => ({ pool: db, now: () => new Date() });

export async function addCenter(org: string, name: string) {
  return guarded(org, (u) => centers.addCenter(deps(), u, org, name));
}
export async function renameCenter(org: string, id: string, name: string) {
  return guarded(org, (u) => centers.renameCenter(deps(), u, org, id, name));
}
export async function removeCenter(org: string, id: string) {
  return guarded(org, (u) => centers.removeCenter(deps(), u, org, id));
}
export async function setTeamCenter(org: string, teamId: string, center: string) {
  return guarded(org, (u) => centers.setTeamCenter(deps(), u, org, teamId, center));
}
export async function placeTeamsByName(org: string) {
  return guarded(org, (u) => centers.placeTeamsByName(deps(), u, org));
}
// A Center's own Directors: someone here ("user:<id>") or a new person { first, last, cell }.
export async function addCenterDirector(org: string, centerId: string, person: string | { first: string; last: string; cell: string }) {
  return guarded(org, (u) => centers.addCenterDirector(deps(), u, org, centerId, person));
}
export async function removeCenterDirector(org: string, centerId: string, coachId: string) {
  return guarded(org, (u) => centers.removeCenterDirector(deps(), u, org, centerId, coachId));
}
// A Center's gym (Director of Centers): link (on) or unlink it.
export async function setCenterGym(org: string, centerId: string, gymId: string, on: boolean) {
  return guarded(org, (u) => centers.setCenterGym(deps(), u, org, centerId, gymId, on));
}
// A Center's Scorer or Gate Staff (its Center Director, or the Director of Centers).
export async function addCenterStaff(org: string, centerId: string, role: string, person: string | { first: string; last: string; cell: string }) {
  return guarded(org, (u) => centers.addCenterStaff(deps(), u, org, centerId, role, person));
}
export async function removeCenterStaff(org: string, centerId: string, role: string, coachId: string) {
  return guarded(org, (u) => centers.removeCenterStaff(deps(), u, org, centerId, role, coachId));
}
