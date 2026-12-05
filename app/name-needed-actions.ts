"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { finishMyName } from "@/lib/name-needed";

// The name pop-up's Save (checked again in lib/name-needed: only their own TBD parts).
export async function saveMyName(first: string, last: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await finishMyName({ pool: db, now: () => new Date() }, user, { first, last });
  } catch (e) {
    console.error("Saving a name failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
