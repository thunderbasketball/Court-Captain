"use server";

import { VIEW_ONLY, currentUser, rememberDevice } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { confirmStamp, confirmWeek, deviceConfirm } from "@/lib/game-confirm";
import { deviceRate, rateStamp } from "@/lib/official-ratings";
import { confirmNow } from "@/lib/confirm-clock";

// The green ✓ on the week's games pop-up: the session is read here, and the coach's games again in lib/game-confirm.
export async function confirmMyWeek() {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await confirmWeek({ pool: db, now: confirmNow }, user);
  } catch (e) {
    console.error("Confirming the week failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Whether the week's games pop-up should be up now, and which games the officiating ratings pop-up asks about (Dec 12) (the session read here): checked when a coach comes back to the app
// and every few minutes, so a page left open on a phone still shows it (app/AppHeader.tsx). Null: can't tell now.
export async function checkMyWeek(): Promise<string | null> {
  const user = await currentUser();
  if (!user || user.actingBy) return null;
  try {
    // Someone logged in before the device was remembered at login (Dec 11): remember it now (lib/device-coach).
    await rememberDevice(user.coachId).catch((e) => console.error("Remembering the device's coach failed:", e));
    const now = new Date();
    const [week, rate] = await Promise.all([confirmStamp(db, user, confirmNow()), rateStamp(db, user, now)]);
    return `${week}|${rate}`;
  } catch (e) {
    console.error("Checking the week's games failed:", e);
    return null;
  }
}

// A page without the app's header (a public page) while logged in (app/ConfirmOnPublicPage.tsx): whether their week's
// games need confirming, else whether they have games' officiating to rate (Dec 12), with their first name (the session
// read here). Null: nothing to ask.
export async function publicPageAsk(): Promise<{ first: string; what: "confirm" | "rate" } | null> {
  const user = await currentUser();
  if (!user || user.actingBy) return null;
  try {
    await rememberDevice(user.coachId).catch(() => {});
    const now = new Date();
    const r = await deviceConfirm(db, user.coachId, confirmNow());
    if (r) return { first: r.first, what: "confirm" };
    const rate = await deviceRate(db, user.coachId, now);
    return rate ? { first: rate.first, what: "rate" } : null;
  } catch (e) {
    console.error("Checking the week's games on a public page failed:", e);
    return null;
  }
}
