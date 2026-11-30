"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { confirmCheckin, gateList, requestCheckin } from "@/lib/coach-checkin";
import { db } from "@/lib/db";

// Coach check-in (lib/coach-checkin.ts checks the session's person and their role on the server).
async function guarded<T>(fn: (u: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<T>) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await fn(user);
  } catch (e) {
    console.error("Coach check-in failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

const deps = () => ({ pool: db, now: () => new Date() });

export async function requestCheckinAction() {
  return guarded((u) => requestCheckin(deps(), u));
}

// The gate's list, refreshed while its card is open.
export async function gateListAction(org: string) {
  return guarded(async (u) => {
    const list = await gateList(db, u, String(org), new Date());
    return list ? { ok: true as const, list } : { ok: false as const, message: "Only this organization's gate staff see this." };
  });
}

export async function confirmCheckinAction(org: string, coachId: string) {
  return guarded((u) => confirmCheckin(deps(), u, String(org), String(coachId)));
}
