"use server";
import { lookingForOfficials } from "@/lib/officials-looking";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { decideOfficiating, requestOfficiating, setGymOfficials, setLeagueColor } from "@/lib/officiating";
import { answerGame, askReplacement, assignOfficial, removeOfficialFrom } from "@/lib/officiating-schedule";
import { setAvailability } from "@/lib/official-availability";
import { setWorked } from "@/lib/officials-worked";
import { addConflict, removeConflict } from "@/lib/official-conflicts";
import { setCrewSize } from "@/lib/official-crew";

// Session checked here; who may (each side) in lib/officiating.
async function guarded<T>(fn: (u: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<T>) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await fn(user);
  } catch (e) {
    console.error("Officiating change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

export async function requestOfficiatingAction(officialsOrg: string, forOrg: string) {
  return guarded((u) => requestOfficiating({ pool: db, now: () => new Date() }, u, officialsOrg, forOrg));
}
export async function decideOfficiatingAction(id: string, approve: boolean) {
  return guarded((u) => decideOfficiating({ pool: db, now: () => new Date() }, u, id, approve === true));
}
export async function setGymOfficialsAction(org: string, gymKey: string, officialsOrg: string | null) {
  return guarded((u) => setGymOfficials({ pool: db, now: () => new Date() }, u, org, gymKey, officialsOrg));
}

export async function assignOfficialAction(
  officialsOrg: string,
  input: { gameId: string; position: number; officialId: string | null; from?: { gameId: string; position: number } | null },
) {
  return guarded((u) => assignOfficial({ pool: db, now: () => new Date() }, u, officialsOrg, input));
}

export async function removeOfficialFromAction(officialsOrg: string, officialId: string, gameIds: string[]) {
  return guarded((u) => removeOfficialFrom({ pool: db, now: () => new Date() }, u, officialsOrg, officialId, gameIds));
}
// An official's ✓ / ✗ on a game they're on (their own spot only; checked in lib/officiating-schedule).
export async function answerGameAction(gameId: string, answer: "yes" | "no" | null) {
  return guarded((u) => answerGame({ pool: db, now: () => new Date() }, u, { gameId, answer }));
}
// A confirmed official asks the Assigner to put someone else on (lib checks it's their own confirmed game).
export async function askReplacementAction(gameId: string, note: string) {
  return guarded((u) => askReplacement({ pool: db, now: () => new Date() }, u, { gameId, note }));
}
// An official's own availability on a Game Day (lib/official-availability checks who and what).
// `coachId`: an official's availability set by the group's Admins and Directors of Officials (checked in lib).
export async function setAvailabilityAction(org: string, date: string, allDay: boolean, hours: number[], coachId?: string) {
  return guarded((u) => setAvailability({ pool: db, now: () => new Date() }, u, { org, date, allDay, hours, coachId }));
}
// Who actually officiated a played game's spot (checked in lib/officials-worked).
export async function setWorkedAction(officialsOrg: string, input: { gameId: string; position: number; officialId: string | null }) {
  return guarded((u) => setWorked({ pool: db, now: () => new Date() }, u, officialsOrg, input));
}

// Team conflicts (lib/official-conflicts): the official's own.
export async function addConflictAction(teamId: string, reason: string) {
  return guarded((u) => addConflict({ pool: db, now: () => new Date() }, u, teamId, reason));
}
export async function removeConflictAction(id: string) {
  return guarded((u) => removeConflict({ pool: db, now: () => new Date() }, u, id));
}

export async function setLeagueColorAction(officialsOrg: string, forOrg: string, color: string | null) {
  return guarded((u) => setLeagueColor({ pool: db }, u, officialsOrg, forOrg, color));
}

// Officials per game: one grade's number for the officials group (who may, and the Leagues' minimum: lib/official-crew).
export async function setCrewSizeAction(officialsOrg: string, grade: number, officials: number) {
  return guarded((u) => setCrewSize({ pool: db, now: () => new Date() }, u, officialsOrg, grade, officials));
}

// 📣 Looking for officials (Earl, Dec 31): the officials free on a Game Day, to text. A read, so View as can see it too;
// lib/officials-looking checks the viewer assigns this group's officials.
export async function lookingForOfficialsAction(org: string, day: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  try {
    const list = await lookingForOfficials({ pool: db, now: () => new Date() }, user, String(org), String(day));
    return list ? { ok: true as const, list } : { ok: false as const, message: "Only this group's Assigners can see this." };
  } catch (e) {
    console.error("Looking for officials failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
