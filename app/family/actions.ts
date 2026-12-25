"use server";

import { revalidatePath } from "next/cache";
import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { answerOffer } from "@/lib/roster-offers";
import { answerUniform } from "@/lib/uniforms";
import { startUniformPayment } from "@/lib/uniform-payments";
import { startOfferPayment, type PayPlan } from "@/lib/player-fees";
import { delayPayment } from "@/lib/fee-charges";
import { startCardChange } from "@/lib/fee-cards";
import { actionBase, stripeDeps } from "../stripe/deps";
import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { askToLeave, withdrawMyPlayer } from "@/lib/tryout-withdraw";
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

// 👕 "Needs a uniform?" (CourtUniforms step 3, Earl, Dec 24): a parent answers for their player on a team. Whether it's their
// player, the size offered and the Season are checked in lib/uniforms by the parent's own login.
export async function answerMyUniform(
  teamId: string,
  player: string,
  needs: boolean,
  size: string | null,
  number: string | null = null,
  alt: string | null = null,
) {
  const viewer = await currentUser();
  if (!viewer) return LOGIN;
  if (viewer.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    const r = await answerUniform({ pool: db, now: () => new Date() }, viewer, String(teamId), String(player), needs === true, size, { number, alt });
    if (r.ok) revalidatePath("/", "layout");
    return r;
  } catch (e) {
    console.error("Answering about a uniform failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Pay the Uniform fee for a parent's order (CourtUniforms step 4, Dec 24): opens Stripe's card form in the page. Checked in
// lib/uniform-payments.
export async function payMyUniform(teamId: string, player: string) {
  const viewer = await currentUser();
  if (!viewer) return LOGIN;
  if (viewer.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await startUniformPayment(stripeDeps(), viewer, String(teamId), String(player), await actionBase());
  } catch (e) {
    console.error("Starting a uniform payment failed:", e);
    return { ok: false as const, message: "Stripe couldn't open its card form. Please try again." };
  }
}

// Pay a team's fee (Earl, Dec 22): in full, or the 1st of its payments. Opens Stripe's card form in the page.
export async function payMyOffer(offerId: string, plan: PayPlan) {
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

// Change card on a payment plan (Earl, Dec 24): Stripe's form to save a new card; nothing charged. Checked in lib/fee-cards.
export async function changeMyCard(offerId: string) {
  const viewer = await currentUser();
  if (!viewer) return LOGIN;
  if (viewer.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await startCardChange(stripeDeps(), viewer, String(offerId), await actionBase());
  } catch (e) {
    console.error("Starting a card change failed:", e);
    return { ok: false as const, message: "Stripe couldn't open its card form. Please try again." };
  }
}

// Delay a plan's next payment once, up to 7 days (Earl, Dec 22). Checked again in lib/fee-charges.
export async function delayMyPayment(paymentId: string, to: string) {
  const viewer = await currentUser();
  if (!viewer) return LOGIN;
  if (viewer.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    const r = await delayPayment({ pool: db, now: () => new Date() }, viewer, String(paymentId), String(to));
    if (r.ok) revalidatePath("/", "layout");
    return r;
  } catch (e) {
    console.error("Delaying a payment failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Withdraw one of the parent's players from a Season's tryouts (Dec 25); whose player is checked in lib/tryout-withdraw.
export async function askToLeaveTeam(programId: string, playerId: string, teamId: string, reason: string) {
  const viewer = await currentUser();
  if (!viewer) return { ok: false as const, message: "Please log in again." };
  try {
    const r = await askToLeave({ pool: db, now: () => new Date(), send: sendMail }, viewer, {
      programId: String(programId),
      playerId: String(playerId),
      teamId: String(teamId),
      reason: String(reason ?? ""),
    });
    if (r.ok) revalidatePath(`/tryouts/${String(programId)}`);
    return r;
  } catch (e) {
    console.error("Ask to leave failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

export async function withdrawMyTryout(programId: string, playerId: string) {
  const viewer = await currentUser();
  if (!viewer) return { ok: false as const, message: "Please log in again." };
  try {
    const r = await withdrawMyPlayer({ pool: db, now: () => new Date(), send: sendMail }, viewer, String(programId), String(playerId));
    if (r.ok) revalidatePath(`/tryouts/${String(programId)}`);
    return r;
  } catch (e) {
    console.error("Tryout withdraw failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
