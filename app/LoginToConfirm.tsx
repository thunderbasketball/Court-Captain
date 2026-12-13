import { cookies } from "next/headers";
import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { DEVICE_COOKIE, readDevice } from "@/lib/device-coach";
import { deviceConfirm } from "@/lib/game-confirm";
import { deviceRate } from "@/lib/official-ratings";
import LoginToConfirmPopup from "./LoginToConfirmPopup";
import ConfirmOnPublicPage from "./ConfirmOnPublicPage";

// On every page (app/layout.tsx), for someone not logged in: if this device's coach (lib/device-coach) has games this week
// to confirm, a pop-up asks them to log in to confirm (Earl, Dec 11); else, games whose officiating they haven't rated (Dec 12). Logged in, the header's own pop-up does it on the
// app's pages, and app/ConfirmOnPublicPage.tsx on a public page.
// A problem here never breaks the page.
export default async function LoginToConfirm() {
  // Read at request time (never caught: Next.js waits for the request here while building pages).
  const device = (await cookies()).get(DEVICE_COOKIE)?.value;
  // Logged in: the app's header asks on its pages; a public page asks from the browser once it settles (no query here).
  if (await currentUser()) return <ConfirmOnPublicPage />;
  if (!device) return null;
  const coachId = readDevice(device);
  if (!coachId) return null;
  const now = new Date();
  const ask = await deviceConfirm(db, coachId, now).catch((e) => {
    console.error("Log in to confirm pop-up failed:", e);
    return null;
  });
  if (ask) return <LoginToConfirmPopup first={ask.first} login={ask.login} />;
  // No games to confirm: a Head Coach with games' officiating to rate is asked to log in and rate them (Dec 12).
  const rate = await deviceRate(db, coachId, now).catch((e) => {
    console.error("Log in to rate pop-up failed:", e);
    return null;
  });
  return rate ? <LoginToConfirmPopup first={rate.first} login={rate.login} what="rate" /> : null;
}
