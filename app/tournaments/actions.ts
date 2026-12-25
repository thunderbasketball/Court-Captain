"use server";

import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { featureRefusal } from "@/lib/features-server";
import { isOrgSlug } from "@/lib/orgs";
import * as t from "@/lib/tournaments";
import * as ev from "@/lib/team-events";
import { sendMail } from "@/lib/email";
import { after } from "next/server";

// CourtCredit's Tournaments card (app/tournaments/TournamentsCard.tsx). Session, organization, feature and role are all
// checked on the server (roles in lib/tournaments).
const deps = { pool: db, now: () => new Date() };

async function run(org: unknown, fn: (user: NonNullable<Awaited<ReturnType<typeof currentUser>>>, org: string) => Promise<t.Result>): Promise<t.Result> {
  const user = await currentUser();
  if (!user) return { ok: false, message: "Please log in again." };
  if (!isOrgSlug(org)) return { ok: false, message: "That organization isn't there." };
  const refused = await featureRefusal(org, "credits");
  if (refused) return refused;
  try {
    return await fn(user, org);
  } catch (e) {
    console.error("Tournament step failed:", e);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
}

export async function addTournamentAction(org: string, input: t.TournamentInput) {
  return run(org, (user, o) => t.addTournament(deps, user, o, input));
}
export async function updateTournamentAction(org: string, id: string, input: t.TournamentInput) {
  return run(org, (user, o) => t.updateTournament(deps, user, o, id, input));
}
export async function approveTournamentAction(org: string, id: string) {
  return run(org, (user, o) => t.approveTournament(deps, user, o, id));
}
export async function removeTournamentAction(org: string, id: string) {
  return run(org, (user, o) => t.removeTournament(deps, user, o, id));
}

// 🏆 Spring Events on a Spring team's page (CourtCredit step 2): who may is checked in lib/team-events.

// Each step answers with the card's fresh data, so only the card redraws (not the whole team page).
type Step = ev.R & { data?: ev.SpringEvents | null };
async function onTeam(teamId: string, fn: (user: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<ev.R>): Promise<Step> {
  const user = await currentUser();
  if (!user) return { ok: false, message: "Please log in again." };
  const refused = await featureRefusal("thunder", "credits");
  if (refused) return refused;
  try {
    const r = await fn(user);
    if (!r.ok) return r;
    return { ...r, data: await ev.springEvents({ pool: db, now: () => new Date() }, user, String(teamId)) };
  } catch (e) {
    console.error("Spring Events step failed:", e);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
}
// Families' emails go out after the answer, so Confirm doesn't wait on them.
const sendLater = async (m: Parameters<typeof sendMail>[0]) => {
  after(() => sendMail(m).catch((e) => console.error("Spring Events email failed:", e)));
};
const evDeps = () => ({ pool: db, now: () => new Date(), send: sendLater, appUrl: process.env.APP_URL || "https://court-captain.com" });

export async function selectEventAction(teamId: string, tournamentId: string) {
  return onTeam(teamId, (u) => ev.selectEvent(evDeps(), u, teamId, tournamentId));
}
export async function removeEventAction(teamId: string, tournamentId: string) {
  return onTeam(teamId, (u) => ev.removeEvent(evDeps(), u, teamId, tournamentId));
}
export async function registeredAction(teamId: string, tournamentId: string, on: boolean) {
  return onTeam(teamId, (u) => ev.setRegistered(evDeps(), u, teamId, tournamentId, on === true));
}
export async function availabilityAction(teamId: string, tournamentId: string, playerId: string, canGo: boolean | null) {
  return onTeam(teamId, (u) => ev.setAvailability(evDeps(), u, teamId, tournamentId, playerId, canGo === true ? true : canGo === false ? false : null));
}
export async function teamCreditsAction(teamId: string, credits: string) {
  return onTeam(teamId, (u) => ev.setTeamCredits(evDeps(), u, teamId, credits));
}
