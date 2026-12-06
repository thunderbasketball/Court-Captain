"use server";

import { addWrittenIn, fixWrittenIn, removeWrittenIn } from "@/lib/written-in";
import { addOfficialNote, removeOfficialNote } from "@/lib/official-notes";
import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { saveScore } from "@/lib/scores";
import { addIncident, incidentPeople, removeIncident, reviewIncident, settleIncident } from "@/lib/game-incidents";

// A game's final score, a forfeit, or clearing it. Session checked here; who may (a Scorer of the gym's
// organization or the League's) in lib/scores.
export async function saveGameScore(matchupId: string, input: { home: string; away: string; forfeit: "" | "home" | "away" }) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await saveScore({ pool: db, now: () => new Date() }, user, String(matchupId), input);
  } catch (e) {
    console.error("Score save failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Technicals and ejections on a game (lib/game-incidents checks who may: the game's Scorers).
async function guarded<T>(fn: (u: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<T>) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await fn(user);
  } catch (e) {
    console.error("Technicals and ejections failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
// as: noting as a Scorer (Scores) or as one of the game's officials (their games); checked on the server.
const sideOf = (as: unknown) => (as === "official" ? "official" : "scorer") as "scorer" | "official";
export async function loadIncidentPeople(matchupId: string, as?: string) {
  return guarded(async (u) => {
    const people = await incidentPeople(db, u, String(matchupId), sideOf(as));
    return people ? { ok: true as const, people } : { ok: false as const, message: "Only the game's Scorers or officials can note this." };
  });
}
export async function addGameIncident(
  matchupId: string,
  input: { side: string; kind: string; who: string; person: string; name: string; note: string },
  as?: string,
) {
  return guarded((u) => addIncident({ pool: db, now: () => new Date() }, u, String(matchupId), input, sideOf(as)));
}
// The other side's ✓ / ✗ (the pop-up), and settling a rejected one (the League, the officials' Schedulers).
export async function reviewGameIncident(id: string, answer: string, reason?: string) {
  return guarded((u) => reviewIncident({ pool: db, now: () => new Date() }, u, String(id), answer, reason));
}
export async function settleGameIncident(id: string, how: string) {
  return guarded((u) => settleIncident({ pool: db, now: () => new Date() }, u, String(id), how));
}
export async function removeGameIncident(id: string) {
  return guarded((u) => removeIncident({ pool: db, now: () => new Date() }, u, String(id)));
}

// Players written in on a game (lib/written-in: its Scorers report; the team's organization or the League marks fixed).
export async function addGameWrittenIn(matchupId: string, input: { side: string; details: string }) {
  return guarded((u) => addWrittenIn({ pool: db, now: () => new Date() }, u, String(matchupId), input));
}
export async function removeGameWrittenIn(id: string) {
  return guarded((u) => removeWrittenIn({ pool: db, now: () => new Date() }, u, String(id)));
}
export async function fixGameWrittenIn(id: string) {
  return guarded((u) => fixWrittenIn({ pool: db, now: () => new Date() }, u, String(id)));
}

// Officials' game notes (lib/official-notes: the game's officials write; the writer takes theirs off).
export async function addGameOfficialNote(matchupId: string, note: string) {
  return guarded((u) => addOfficialNote({ pool: db, now: () => new Date() }, u, String(matchupId), note));
}
export async function removeGameOfficialNote(id: string) {
  return guarded((u) => removeOfficialNote({ pool: db, now: () => new Date() }, u, String(id)));
}
