"use server";

import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { saveGymNote } from "@/lib/gym-notes";

// Post, replace or take down a gym's note (Home → 📌 Gym notes). Session checked here; who may (the gym's
// organization's Facilities managers) and everything typed, in lib/gym-notes.
export async function saveGymNoteAction(gymId: string, input: { bullets: string[]; ends: "today" | "until"; date: string; time: string }) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  try {
    return await saveGymNote({ pool: db, now: () => new Date() }, user, String(gymId), input);
  } catch (e) {
    console.error("Gym note save failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
