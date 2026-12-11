"use server";

import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { publishedDay } from "@/lib/published-report";

// One Game Day of 📊 Reports → 📰 Published Games (who may, checked in lib/published-report).
export async function loadPublishedDay(programId: string, day: string) {
  const user = await currentUser();
  if (!user) return null;
  try {
    return await publishedDay(db, user, String(programId), String(day));
  } catch (e) {
    console.error("Published Games report failed:", e);
    return null;
  }
}
