"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { rateOfficiating } from "@/lib/official-ratings";

// The officiating pop-up's Save (only their own games, re-read in lib/official-ratings).
export async function rateGames(list: { id: string; rating: number }[]) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await rateOfficiating({ pool: db, now: () => new Date() }, user, list);
  } catch (e) {
    console.error("Rating the officiating failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
