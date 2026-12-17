"use server";

import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { schedulerStamp } from "@/lib/scheduler-stamp";
import { daySnapshots } from "@/lib/schedule-snapshots";
import { setGymUnused } from "@/lib/unused-gyms";
import { gymHeadCoaches } from "@/lib/gym-texting";

// The Scheduler's fingerprint, for the open page to notice changes made elsewhere (null: not someone who sees it).
export async function checkScheduler(): Promise<string | null> {
  const user = await currentUser();
  if (!user) return null;
  return schedulerStamp(db, user, new Date());
}

// A Game Day's published versions, each with what's changed since (lib/schedule-snapshots; who may, checked there).
export async function loadSnapshots(programId: string, day: string) {
  const user = await currentUser();
  if (!user) return null;
  return daySnapshots(db, user, String(programId), String(day));
}

// A gym switched off the Grid for a Game Day, or on again (lib/unused-gyms: Schedulers only, checked there).
export async function setGymUnusedAction(day: string, gymKey: string, unused: boolean) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  try {
    return await setGymUnused({ pool: db, now: () => new Date() }, user, day, gymKey, !!unused);
  } catch (e) {
    console.error("Unused gym failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// The Head Coaches playing at a gym on a Game Day, to text from the phone (lib/gym-texting: Schedulers only, checked there).
export async function gymCoachList(day: string, gymKey: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  try {
    return await gymHeadCoaches({ pool: db, now: () => new Date() }, user, day, gymKey);
  } catch (e) {
    console.error("Gym coaches failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
