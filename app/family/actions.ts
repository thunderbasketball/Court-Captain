"use server";

import { revalidatePath } from "next/cache";
import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { answerOffer } from "@/lib/roster-offers";
import { startOfferPayment } from "@/lib/player-fees";
import { actionBase, stripeDeps } from "../stripe/deps";
import { db } from "@/lib/db";
import { addParent, savePlayer, type PlayerInput } from "@/lib/family-players";
import { orgFeatureKeys } from "@/lib/features";
import { isOrgSlug } from "@/lib/orgs";

// 👪 A family's players (Earl, Dec 21): add and edit their players, add another parent. Only in an organization with
// CourtPlayers; whose player it is is checked in lib/family-players, by the parent's own login.
const LOGIN = {
  ok: false as const,
  message: "Log in to your family account first.",
};
async function familyOrg(org: unknown) {
  return isOrgSlug(org) && (await orgFeatureKeys(db, org)).has("court-players")
    ? org
    : null;
}

export async function saveMyPlayer(org: string, input: PlayerInput) {
  const viewer = await currentUser();
  if (!viewer) return LOGIN;
  try {
    const o = await familyOrg(org);
    if (!o)
      return {
        ok: false as const,
        message: "This organization doesn't take player registrations.",
      };
    const r = await savePlayer(
      { pool: db, now: () => new Date() },
      viewer,
      o,
      input ?? ({} as PlayerInput),
    );
    if (r.ok) revalidatePath("/", "layout");
    return r;
  } catch (e) {
    console.error("Saving a family player failed:", e);
    return {
      ok: false as const,
      message: "Something went wrong. Please try again.",
    };
  }
}

export async function addMyParent(
  org: string,
  playerId: string,
  cell: string,
  role: string,
) {
  const viewer = await currentUser();
  if (!viewer) return LOGIN;
  try {
    const o = await familyOrg(org);
    if (!o)
      return {
        ok: false as const,
        message: "This organization doesn't take player registrations.",
      };
    const r = await addParent(
      { pool: db, now: () => new Date() },
      viewer,
      o,
      playerId,
      cell,
      role,
    );
    if (r.ok) revalidatePath("/", "layout");
    return r;
  } catch (e) {
    console.error("Adding a parent failed:", e);
    return {
      ok: false as const,
      message: "Something went wrong. Please try again.",
    };
  }
}

// 🏀 A team's offer (Earl, Dec 22: Spring rosters): a parent on the player accepts or declines it. Who's a parent on the
// player, and whether it's still open, is checked in lib/roster-offers by the parent's own login.
export async function answerMyOffer(offerId: string, accept: boolean) {
  const viewer = await currentUser();
  if (!viewer) return LOGIN;
  if (viewer.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    const r = await answerOffer({ pool: db, now: () => new Date() }, viewer, String(offerId), accept === true);
    if (r.ok) revalidatePath("/", "layout");
    return r;
  } catch (e) {
    console.error("Answering an offer failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Pay a team's fee (Earl, Dec 22): in full, or the 1st of its payments. Opens Stripe's card form in the page.
export async function payMyOffer(offerId: string, plan: "full" | "parts") {
  const viewer = await currentUser();
  if (!viewer) return LOGIN;
  if (viewer.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await startOfferPayment(stripeDeps(), viewer, String(offerId), plan, await actionBase());
  } catch (e) {
    console.error("Starting a fee payment failed:", e);
    return { ok: false as const, message: "Stripe couldn't open its card form. Please try again." };
  }
}
