"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { featureRefusal } from "@/lib/features-server";
import * as vendor from "@/lib/uniform-vendor";
import { addSpares, removeSpare } from "@/lib/uniform-spares";
import { findPlayers, orderPlayerUniform, takePlayerOffOrder } from "@/lib/uniform-player-order";

// The Uniforms card's vendor gear and Email the vendor. Role checked again in lib/uniform-vendor.
const deps = { pool: db, now: () => new Date(), sendMail };
type Result = ({ ok: true } & object) | { ok: false; message: string };

async function guarded<T extends Result>(
  fn: (user: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<T>,
): Promise<T | { ok: false; message: string }> {
  const user = await currentUser();
  if (!user) return { ok: false, message: "Please log in again." };
  if (user.actingBy) return { ok: false, message: VIEW_ONLY };
  const refused = await featureRefusal("thunder", "uniforms");
  if (refused) return refused;
  try {
    return await fn(user);
  } catch (e) {
    console.error("Uniform vendor step failed:", e);
    return { ok: false, message: "Something went wrong (the email may not have sent). Please try again." };
  }
}

export async function saveUniformVendor(email: string, cc: string) {
  return guarded((u) => vendor.saveVendor(deps, u, email, cc));
}

// One Program's order (Earl, Dec 24): `program` is its id, or "none" (checked again in lib/uniform-vendor).
export async function emailUniformVendor(everyone: boolean, program: string) {
  return guarded((u) => vendor.sendToVendor(deps, u, everyone, program));
}

export async function previewUniformOrder(everyone: boolean, program: string) {
  return guarded((u) => vendor.previewVendorOrder(deps, u, everyone, program));
}

export async function addSparesToOrder(order: unknown) {
  return guarded((u) => addSpares(deps, u, order));
}

export async function removeSpareFromOrder(id: string) {
  return guarded((u) => removeSpare(deps, u, id));
}

export async function cancelUniformOrder(orderNo: string, notify: boolean) {
  return guarded((u) => vendor.cancelOrder(deps, u, orderNo, notify));
}

// Order for a player (lib/uniform-player-order): find a rostered player, add their new uniform to the next order, or take
// it off. Role checked again there (Directors of Programs with Uniforms).
export async function findUniformPlayers(text: string) {
  return guarded((u) => findPlayers(db, u, text));
}

export async function orderUniformForPlayer(input: { teamId: string; registrantId: string; number: string; size: string }) {
  return guarded((u) => orderPlayerUniform(deps, u, input));
}

export async function takeUniformOffOrder(teamId: string, registrantId: string) {
  return guarded((u) => takePlayerOffOrder(deps, u, teamId, registrantId));
}
