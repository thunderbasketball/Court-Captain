"use server";

import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { jobAidNeeds } from "@/lib/job-aid-groups";
import type { JobAidNeed } from "@/lib/job-aids";

// 🧰 Job Aids (app/JobAidsDrop.tsx): the roles the person holds that have aids, read from their record each time it opens.
// org: the organization whose page they're on (only what fits there); none: every role of theirs (All roles).
export async function loadJobAidGroups(org?: string): Promise<{ ok: true; needs: JobAidNeed[]; all: number } | { ok: false; message: string }> {
  const user = await currentUser();
  if (!user) return { ok: false, message: "Please log in again." };
  const [needs, all] = await Promise.all([jobAidNeeds(db, user, org), jobAidNeeds(db, user)]);
  return { ok: true, needs, all: all.length };
}
