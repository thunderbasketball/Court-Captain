"use server";

import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { signDueWaivers } from "@/lib/waivers-due";

// The waivers pop-up's Sign: who and what is due are worked out on the server (lib/waivers-due).
export async function signWaivers(input: { waivers: string[]; signature: string; playerSignature?: string }) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  try {
    const r = await signDueWaivers({ pool: db, now: () => new Date() }, user, input ?? {});
    if (r.ok) revalidatePath("/", "layout");
    return r;
  } catch (e) {
    console.error("Signing waivers failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
