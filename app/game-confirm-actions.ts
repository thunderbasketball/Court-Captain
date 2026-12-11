"use server";

import { VIEW_ONLY, currentUser, rememberDevice } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { confirmStamp, confirmWeek, deviceConfirm } from "@/lib/game-confirm";

// The green ✓ on the week's games pop-up: the session is read here, and the coach's games again in lib/game-confirm.
export async function confirmMyWeek() {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await confirmWeek({ pool: db, now: () => new Date() }, user);
  } catch (e) {
    console.error("Confirming the week failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Whether the week's games pop-up should be up now (the session read here): checked when a coach comes back to the app
// and every few minutes, so a page left open on a phone still shows it (app/AppHeader.tsx). Null: can't tell now.
export async function checkMyWeek(): Promise<string | null> {
  const user = await currentUser();
  if (!user || user.actingBy) return null;
  try {
    // Someone logged in before the device was remembered at login (Dec 11): remember it now (lib/device-coach).
    await rememberDevice(user.coachId).catch((e) => console.error("Remembering the device's coach failed:", e));
    return await confirmStamp(db, user, new Date());
  } catch (e) {
    console.error("Checking the week's games failed:", e);
    return null;
  }
}

// A page without the app's header (a public page) while logged in (app/ConfirmOnPublicPage.tsx): whether their week's
// games need confirming, with their first name (the session read here). Null: nothing to ask.
export async function publicPageAsk(): Promise<{ first: string } | null> {
  const user = await currentUser();
  if (!user || user.actingBy) return null;
  try {
    await rememberDevice(user.coachId).catch(() => {});
    const r = await deviceConfirm(db, user.coachId, new Date());
    return r ? { first: r.first } : null;
  } catch (e) {
    console.error("Checking the week's games on a public page failed:", e);
    return null;
  }
}
