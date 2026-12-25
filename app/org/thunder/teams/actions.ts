"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { featureRefusal } from "@/lib/features-server";
import type { Feature } from "@/lib/features";
import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import * as evaluations from "@/lib/evaluations";
import * as rosters from "@/lib/rosters";
import { recordPayment } from "@/lib/player-fees";
import { refundFee } from "@/lib/fee-refunds";
import { stripeApi } from "@/lib/stripe/client";
import * as teams from "@/lib/teams";
import * as thunderImport from "@/lib/thunder-team-import";
import * as uniforms from "@/lib/uniforms";
import * as uniformPay from "@/lib/uniform-payments";
import type { CreateTeamInput, CreateTeamResult, UpdateTeamInput } from "@/lib/teams";

const deps = { pool: db, now: () => new Date() };
const offerDeps = () => ({ ...deps, send: sendMail, appUrl: process.env.APP_URL || "http://localhost:3000" });
type Result = ({ ok: true } & object) | { ok: false; message: string };

// Session and role are checked again inside each lib/teams function.
async function guarded<T extends Result>(
  fn: (user: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<T>,
  feature: Feature = "team-building",
): Promise<T | { ok: false; message: string }> {
  const user = await currentUser();
  if (!user) return { ok: false, message: "Please log in again." };
  if (user.actingBy) return { ok: false, message: VIEW_ONLY };
  const refused = await featureRefusal("thunder", feature);
  if (refused) return refused;
  try {
    return await fn(user);
  } catch (e) {
    console.error("Team change failed:", e);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
}

export async function createTeam(input: CreateTeamInput): Promise<CreateTeamResult> {
  return guarded((u) => teams.createTeam(deps, u, input));
}

// Import teams (pasted or a CSV): preview, add the new ones, undo an import.
export async function previewThunderImport(text: string) {
  return guarded((u) => thunderImport.previewThunderImport(deps, u, text));
}
export async function importThunderTeams(text: string) {
  return guarded((u) => thunderImport.importThunderTeams(deps, u, text));
}
export async function undoThunderImport(importId: string) {
  return guarded((u) => thunderImport.undoThunderImport(deps, u, importId));
}

export async function deleteTeam(id: string) {
  return guarded((u) => teams.deleteTeam(deps, u, String(id)));
}
export async function updateTeam(id: string, input: UpdateTeamInput) {
  return guarded((u) => teams.updateTeam(deps, u, String(id), input));
}

export async function addStaff(teamId: string, input: { role: unknown; person: unknown }) {
  return guarded((u) => teams.addStaff(deps, u, String(teamId), input));
}

export async function removeStaff(teamId: string, input: { coachId: unknown; role: unknown }) {
  return guarded((u) => teams.removeStaff(deps, u, String(teamId), input));
}

// Spring tryout players get an offer, emailed to their parents (Earl, Dec 22).
export async function addPlayers(teamId: string, ids: string[], second = false) {
  return guarded((u) => rosters.addPlayers(offerDeps(), u, String(teamId), ids, second === true));
}
export async function removePlayer(teamId: string, registrantId: string) {
  return guarded((u) => rosters.removePlayer(deps, u, String(teamId), String(registrantId)));
}

// A Director of Programs records a Spring offer's fee as paid by cash or check, or waives it (Earl, Dec 22).
export async function recordOfferPayment(offerId: string, method: "cash" | "check" | "waived") {
  return guarded((u) => recordPayment({ ...deps, stripe: stripeApi() }, u, String(offerId), method, ""));
}

// Refund a player's Spring team fee, across its payments (Thunder's Owners; checked again in lib/fee-refunds): `remove`
// also takes the player off the team and cancels the payments left.
export async function refundTeamFee(offerId: string, cents: number, remove: boolean) {
  return guarded((u) =>
    refundFee({ ...deps, stripe: stripeApi(), send: sendMail, appUrl: process.env.APP_URL || "https://court-captain.com" }, u, String(offerId), Number(cents), remove === true),
  );
}

// changes: only the fields that changed (checked again in lib/evaluations).
export async function saveEvaluation(teamId: string, registrantId: string, changes: Record<string, unknown>) {
  return guarded((u) => evaluations.saveEvaluation(deps, u, String(teamId), String(registrantId), changes));
}

export async function saveUniform(
  teamId: string,
  registrantId: string,
  changes: { number?: string | null; size?: string | null },
) {
  const clean = changes && typeof changes === "object" ? changes : {};
  return guarded((u) => uniforms.saveUniform(deps, u, String(teamId), String(registrantId), clean), "uniforms");
}

// on: the player needs a uniform though their family didn't order one (checked again in lib/uniforms).
export async function setNeedsUniform(teamId: string, registrantId: string, on: boolean) {
  return guarded((u) => uniforms.setNeedsUniform(deps, u, String(teamId), String(registrantId), on === true), "uniforms");
}

// CourtUniforms step 4 (Earl, Dec 24): a coach asks the parent to order a uniform (they're emailed), or takes the ask back.
export async function askParentToOrder(teamId: string, registrantId: string, on: boolean) {
  return guarded((u) => uniformPay.askParentToOrder(offerDeps(), u, String(teamId), String(registrantId), on === true), "uniforms");
}

// A Director of Uniforms: a parent's order waiting for payment, paid in cash or check, or waived (checked in lib/uniform-payments).
export async function recordUniformPayment(teamId: string, registrantId: string, method: "cash" | "check" | "waived") {
  return guarded((u) => uniformPay.recordUniformPayment(deps, u, String(teamId), String(registrantId), method), "uniforms");
}

// Unlock a player's uniform info to change it (a team coach, Admin, Director of Programs or Owner), or Lock it again.
export async function setUniformLock(teamId: string, registrantId: string, unlock: boolean) {
  return guarded((u) => uniforms.setUniformLock(deps, u, String(teamId), String(registrantId), unlock === true), "uniforms");
}

// Directors of Programs (Home): the player's uniform is on the TeamSnap order now.
export async function markUniformAdded(teamId: string, registrantId: string) {
  return guarded((u) => uniforms.markUniformAdded(deps, u, String(teamId), String(registrantId)), "uniforms");
}

// A Head Coach named without a cell yet: fix the name, or remove them (null). Their cell goes through addStaff (Head
// Coach, a new person). Checked again in lib/teams.
export async function saveWaitingCoach(teamId: string, input: { first: string; last: string } | null) {
  return guarded((u) => teams.setWaitingCoach(deps, u, String(teamId), input));
}
export async function saveHeadCoachEmail(teamId: string, email: string) {
  return guarded((u) => teams.setHeadCoachEmail(deps, u, String(teamId), String(email)));
}

// ⤴ Advance a team into a coming Season (Earl, Dec 21); the Director check and every rule are in lib/teams.
export async function advanceTeam(input: teams.AdvanceTeamInput): Promise<CreateTeamResult> {
  return guarded((u) => teams.advanceTeam(deps, u, input));
}
