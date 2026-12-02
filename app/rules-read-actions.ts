"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { markRulesRead } from "@/lib/rules-read";

// "I have read the rules" on the League rules pop-up (who may, checked in lib/rules-read).
export async function confirmRulesRead(programId: string, version: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await markRulesRead({ pool: db, now: () => new Date() }, user, String(programId), String(version));
  } catch (e) {
    console.error("Rules read failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
