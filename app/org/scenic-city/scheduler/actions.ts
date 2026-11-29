"use server";

import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { schedulerStamp } from "@/lib/scheduler-stamp";

// The Scheduler's fingerprint, for the open page to notice changes made elsewhere (null: not someone who sees it).
export async function checkScheduler(): Promise<string | null> {
  const user = await currentUser();
  if (!user) return null;
  return schedulerStamp(db, user, new Date());
}
