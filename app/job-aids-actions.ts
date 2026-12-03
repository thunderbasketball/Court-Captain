"use server";

import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { jobAidNeeds } from "@/lib/job-aid-groups";
import type { JobAidNeed } from "@/lib/job-aids";

// 🧰 Job Aids (app/JobAidsDrop.tsx): the roles the person holds that have aids, read from their record each time it opens.
export async function loadJobAidGroups(): Promise<{ ok: true; needs: JobAidNeed[] } | { ok: false; message: string }> {
  const user = await currentUser();
  if (!user) return { ok: false, message: "Please log in again." };
  return { ok: true, needs: await jobAidNeeds(db, user) };
}
