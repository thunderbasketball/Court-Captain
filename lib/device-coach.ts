// The coach who last logged in on this device (Earl, Dec 11): kept in a signed cookie for 60 days, so when their login
// has run out and they open a public page, the app can pop up "Log in to confirm your games". It's never a login: it only
// decides whether to show that pop-up (with their first name), and is checked against its signature, never trusted as
// written. Set when a session starts; cleared on Log out.
import { createHmac, timingSafeEqual } from "node:crypto";

export const DEVICE_COOKIE = "cc_device_coach";
export const DEVICE_DAYS = 60;

// The signing key: DEVICE_COOKIE_KEY if set, else one made from the database address (a secret only the server has).
function key(): string {
  const k = process.env.DEVICE_COOKIE_KEY || process.env.DATABASE_URL;
  if (!k) throw new Error("No key for the device cookie");
  return `device-coach:${k}`;
}

const sig = (coachId: string, k: string) => createHmac("sha256", k).update(coachId).digest("base64url");

// Pure (with the key given): the cookie's value for a coach, and the coach it names if its signature checks out.
export function signDevice(coachId: string, k: string = key()): string {
  return `${coachId}.${sig(coachId, k)}`;
}
export function readDevice(value: string | undefined, k: string = key()): string | null {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot < 1) return null;
  const coachId = value.slice(0, dot);
  if (!/^[0-9A-Za-z_-]{1,40}$/.test(coachId)) return null;
  const want = Buffer.from(sig(coachId, k));
  const got = Buffer.from(value.slice(dot + 1));
  return want.length === got.length && timingSafeEqual(want, got) ? coachId : null;
}
