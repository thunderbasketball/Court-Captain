"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { addOutsideGame, addOutsideGames, askGroup, removeOutsideGame, type BulkInput, type OutsideInput } from "@/lib/outside-games";

// CourtGames (lib/outside-games): session checked here; who may, and the organization's feature, in lib.
async function guarded<T>(fn: (u: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<T>) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await fn(user);
  } catch (e) {
    console.error("Other league game change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

export async function addOutsideGameAction(org: string, input: OutsideInput) {
  return guarded((u) => addOutsideGame({ pool: db, now: () => new Date() }, u, org, input));
}
export async function addOutsideGamesAction(org: string, input: BulkInput) {
  return guarded((u) => addOutsideGames({ pool: db, now: () => new Date() }, u, org, input));
}
export async function removeOutsideGameAction(id: string) {
  return guarded((u) => removeOutsideGame({ pool: db, now: () => new Date() }, u, id));
}
export async function askGroupAction(org: string, officialsOrg: string) {
  return guarded((u) => askGroup({ pool: db, now: () => new Date() }, u, org, officialsOrg));
}
