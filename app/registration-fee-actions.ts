"use server";

import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { applyFeeEntry } from "@/lib/registration-fees";

// A payment, discount or fee on a Winter player's fees (lib/registration-fees checks Owners and the amount).
export async function applyFeeEntryAction(registrantId: string, kind: "payment" | "discount" | "fee", amount: string, note: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  try {
    const r = await applyFeeEntry({ pool: db, now: () => new Date() }, user, { registrantId, kind, amount, note });
    if (r.ok) revalidatePath("/", "layout");
    return r;
  } catch (e) {
    console.error("Fee entry failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
