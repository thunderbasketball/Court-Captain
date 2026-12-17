"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import * as platform from "@/lib/platform";
import { deleteOrganization as deleteOrg } from "@/lib/org-delete";
import { changeTodo } from "@/lib/platform-health";
import * as people from "@/lib/platform-people";
import { runPacket } from "@/lib/backup-packet";
import { sendMail } from "@/lib/email";
import { sendPush } from "@/lib/push";

const deps = { pool: db, now: () => new Date() };

// Session checked here; the CourtCaptain Admin role is re-read inside lib/platform for every change.
async function guarded(
  fn: (
    user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  ) => Promise<({ ok: true } & Record<string, unknown>) | { ok: false; message: string }>,
) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await fn(user);
  } catch (e) {
    console.error("Platform change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

export async function setOrgFeature(org: string, feature: string, on: boolean) {
  return guarded((u) => platform.setOrgFeature(deps, u, org, feature, on === true));
}
export async function setPlatformAdmin(coachId: string, on: boolean) {
  return guarded((u) => platform.setPlatformAdmin(deps, u, coachId, on === true));
}
export async function setOrgOwner(org: string, coachId: string, on: boolean) {
  return guarded((u) => platform.setOrgOwner(deps, u, org, coachId, on === true));
}
export async function addOrgOwnerByCell(org: string, input: { first: string; last: string; cell: string }) {
  return guarded((u) => platform.addOrgOwnerByCell(deps, u, org, input));
}

// Delete an organization and all its teams (CourtCaptain Admins; its name typed to confirm; checked in lib/org-delete).
export async function deleteOrganization(org: string, typedName: string) {
  return guarded((u) => deleteOrg(deps, u, org, typedName));
}

// The To do list (CourtCaptain staff; checked again in lib/platform-health).
export async function addTodo(text: string, note: string) {
  return guarded((u) => changeTodo(deps, u, { add: { text, note } }));
}
export async function setTodoDone(id: string, done: boolean) {
  return guarded((u) => changeTodo(deps, u, { done: id, value: done === true }));
}
export async function moveTodo(id: string, dir: "up" | "down") {
  return guarded((u) => changeTodo(deps, u, { move: id, dir: dir === "up" ? "up" : "down" }));
}
export async function removeTodo(id: string) {
  return guarded((u) => changeTodo(deps, u, { remove: id }));
}

// People: delete a login for good (asked first; who may, and what blocks it, checked in lib/platform-people).
export async function deletePerson(coachId: string) {
  return guarded((u) => people.deletePerson(deps, u, coachId));
}

// CourtCaptain's Owners: email the Game Day backup packet now (it goes to the Owners, as the nightly one does).
export async function sendBackupPacket() {
  return guarded(async (u) => {
    const own = await db.query("select 1 from platform_admins where coach_id = $1 and role = 'Owner'", [u.coachId]);
    if (!own.rowCount) return { ok: false as const, message: "Only a CourtCaptain Owner can send the backup packet." };
    const r = await runPacket({ ...deps, mail: sendMail }, `${u.firstName} ${u.lastName}`);
    return r.problem && !r.sent.length ? { ok: false as const, message: r.problem } : { ok: true as const, days: r.days, sent: r.sent };
  });
}

// CourtCaptain staff: a test notification to their own phones with the CourtCaptain app (lib/push.ts).
export async function sendTestPush() {
  return guarded(async (u) => {
    const staff = await db.query("select 1 from platform_admins where coach_id = $1", [u.coachId]);
    if (!staff.rowCount) return { ok: false as const, message: "CourtCaptain staff only." };
    const r = await sendPush({ pool: db }, [u.coachId], {
      title: "CourtCaptain",
      body: `Test notification for ${u.firstName}. Tap to open CourtCaptain.`,
      url: "/platform",
    });
    return r.sent ? { ok: true as const, sent: r.sent } : { ok: false as const, message: "No phone with the CourtCaptain app and notifications allowed is logged in as you yet." };
  });
}
