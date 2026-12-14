"use server";

import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { featureRefusal } from "@/lib/features-server";
import type { Feature } from "@/lib/features";
import { db } from "@/lib/db";
import * as scenic from "@/lib/scenic";
import * as partners from "@/lib/scenic-partners";
import * as programs from "@/lib/scenic-programs";
import * as teams from "@/lib/scenic-teams";
import * as clubs from "@/lib/scenic-club-teams";
import * as swap from "@/lib/matchup-swap";
import { requestsOff, teamRequests, type AskedOff } from "@/lib/schedule-requests";
import * as matchups from "@/lib/scenic-matchups";
import { reftownPlaces, saveReftownPlaces, setRefAssignor } from "@/lib/reftown";
import { leagueCrewMinimums, setProgramCrewMinimum } from "@/lib/official-crew";
import { officialPay, setOfficialPay } from "@/lib/official-pay";
import { saveWeeklyEmail, sendWeeklyTest, weeklyEmailLog, weeklyEmails } from "@/lib/weekly-emails";
import { isLiveSite } from "@/lib/email";
import * as removals from "@/lib/schedule-removal";
import * as grid from "@/lib/scenic-grid";
import * as courts from "@/lib/scenic-courts";
import * as bindings from "@/lib/scenic-bindings";
import * as fastbreak from "@/lib/fastbreak/orgs";
import * as fbRegister from "@/lib/fastbreak/register";
import * as rosterConflicts from "@/lib/roster-conflicts";
import * as changes from "@/lib/league-team-change";
import * as corrections from "@/lib/schedule-corrections";
import * as publicLeague from "@/lib/public-league";
import * as transfers from "@/lib/registration-transfer";
import { sendMail } from "@/lib/email";
import { refresh } from "next/cache";
import { fastbreakClient } from "@/lib/fastbreak/client";
import { setProgramGradeRules as saveProgramGradeRules } from "@/lib/grade-rules";

const deps = { pool: db, now: () => new Date() };

// Session (and, inside lib/scenic, the Scenic City role) checked on the server for every change.
async function guarded<T>(fn: (user: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<T>, feature?: Feature) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  const refused = feature && (await featureRefusal("scenic-city", feature));
  if (refused) return refused;
  try {
    return await fn(user);
  } catch (e) {
    console.error("Scenic City change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

export async function approveRequest(coachId: string, as: string) {
  return guarded((u) => scenic.approveRequest(deps, u, coachId, as));
}
export async function denyRequest(coachId: string) {
  return guarded((u) => scenic.denyRequest(deps, u, coachId));
}
export async function setScenicRoles(coachId: string, roles: string[]) {
  return guarded((u) => scenic.setScenicRoles(deps, u, coachId, roles));
}

// ---- Partners, gyms, courts, game days (rules and role checks in lib/scenic-partners) ----

export async function savePartner(id: string | null, input: partners.PartnerInput) {
  return guarded((u) => partners.savePartner(deps, u, id, input), "hosting-partners");
}
export async function saveGym(partnerId: string, gymId: string | null, input: { name: string; address: string }) {
  return guarded((u) => partners.saveGym(deps, u, partnerId, gymId, input), "hosting-partners");
}
export async function deleteGym(gymId: string) {
  return guarded((u) => partners.deleteGym(deps, u, gymId), "hosting-partners");
}
export async function addCourt(gymId: string, name: string) {
  return guarded((u) => partners.addCourt(deps, u, gymId, name), "hosting-partners");
}
export async function deleteCourt(courtId: string) {
  return guarded((u) => partners.deleteCourt(deps, u, courtId), "hosting-partners");
}
export async function setHours(partnerId: string, input: partners.HoursInput) {
  return guarded((u) => partners.setHours(deps, u, partnerId, input), "hosting-partners");
}
export async function setContact(partnerId: string, coachId: string, on: boolean) {
  return guarded((u) => partners.setContact(deps, u, partnerId, coachId, on), "hosting-partners");
}

// ---- Teams (rules and role checks in lib/scenic-teams) ----

export async function createScenicTeam(input: teams.TeamInput) {
  return guarded((u) => teams.createScenicTeam(deps, u, input), "team-registration");
}
export async function updateScenicTeam(id: string, input: teams.TeamInput) {
  return guarded((u) => teams.updateScenicTeam(deps, u, id, input), "team-registration");
}
export async function setScenicCoachEmail(id: string, email: string) {
  return guarded((u) => teams.setScenicCoachEmail(deps, u, id, String(email)), "team-registration");
}
export async function deleteScenicTeam(id: string) {
  return guarded((u) => teams.deleteScenicTeam(deps, u, id), "team-registration");
}

// ---- Programs (rules and role checks in lib/scenic-programs) ----

export async function saveProgram(id: string | null, input: programs.ProgramInput) {
  return guarded((u) => programs.saveProgram(deps, u, id, input), "programs");
}
// A program's logo: the chosen image, or remove it (no file).
export async function setProgramLogo(id: string, form: FormData) {
  return guarded(async (u) => {
    const f = form.get("logo");
    const logo =
      f instanceof File && f.size
        ? { bytes: f.size > 600 * 1024 ? new Uint8Array(f.size) : new Uint8Array(await f.arrayBuffer()), type: f.type }
        : null;
    if (!logo && form.get("remove") !== "1") return { ok: false as const, message: "Choose an image." };
    return programs.setProgramLogo(deps, u, id, logo);
  }, "programs");
}
// A League's rules PDF (checked again in lib/scenic-programs: Directors of Events, a real PDF, 4 MB at most).
export async function setProgramRulesUrl(id: string, url: string) {
  return guarded((u) => programs.setProgramRulesUrl(deps, u, id, url), "programs");
}
// A League's rules page: read its Google Doc again (Directors of Events, checked in lib/scenic-programs).
export async function refreshProgramRules(id: string) {
  return guarded((u) => programs.refreshProgramRules(deps, u, id), "programs");
}
// A League's rules page text, edited in the app (Directors of Events, checked in lib/scenic-programs).
export async function loadProgramRulesText(id: string) {
  return guarded(async (u) => {
    const r = await programs.programRulesText(deps, u, id);
    return r ? { ok: true as const, ...r } : { ok: false as const, message: "Only a Scenic City Director of Events can do that." };
  }, "programs");
}
export async function saveProgramRulesText(id: string, text: string) {
  return guarded((u) => programs.setProgramRulesText(deps, u, id, text), "programs");
}
// A League's officials' pay per game by Level (its gear → Officials; Directors of Events, checked in lib/official-pay).
export async function loadOfficialPay(id: string) {
  return guarded((u) => officialPay(db, u, id), "programs");
}
export async function saveOfficialPay(id: string, rates: Record<string, string>) {
  return guarded((u) => setOfficialPay(deps, u, id, rates), "programs");
}
// A League's minimum officials per game for each grade (its Directors of Events; lib/official-crew).
export async function loadCrewMinimums(id: string) {
  return guarded(async (u) => {
    const rows = await leagueCrewMinimums(db, u, id);
    return rows ? { ok: true as const, rows } : { ok: false as const, message: "Only a Scenic City Director of Events can see that." };
  }, "programs");
}
export async function saveCrewMinimum(id: string, grade: number, officials: number) {
  return guarded((u) => setProgramCrewMinimum(deps, u, id, grade, officials), "programs");
}
// A League's Weekly Emails Setup (its gear; Directors of Events, checked in lib/weekly-emails).
export async function loadWeeklyEmails(id: string) {
  return guarded((u) => weeklyEmails(deps, u, id), "programs");
}
export async function saveWeeklyEmailAction(
  id: string,
  kind: string,
  input: { enabled: boolean; weekday: number; weekdays?: number[]; time: string; message: string },
) {
  return guarded((u) => saveWeeklyEmail(deps, u, id, kind, input), "programs");
}
export async function loadWeeklyEmailLog(id: string, kind: string) {
  return guarded((u) => weeklyEmailLog(deps, u, id, kind), "programs");
}
export async function sendWeeklyTestAction(id: string, kind: string) {
  return guarded(
    (u) => sendWeeklyTest({ ...deps, sendMail, live: isLiveSite(), appUrl: process.env.APP_URL || "http://localhost:3000" }, u, id, kind),
    "programs",
  );
}
export async function saveRefAssignor(id: string, name: string) {
  return guarded((u) => setRefAssignor(deps, u, id, name), "programs");
}
export async function loadReftownPlaces(id: string) {
  return guarded((u) => reftownPlaces(db, u, id), "programs");
}
export async function saveReftownNames(id: string, list: { key: string; location: string; subLocation: string; excluded: boolean }[]) {
  return guarded((u) => saveReftownPlaces(deps, u, id, list), "programs");
}
export async function setProgramRules(id: string, form: FormData) {
  return guarded(async (u) => {
    const f = form.get("rules");
    const file =
      f instanceof File && f.size
        ? { bytes: f.size > programs.RULES_MAX ? new Uint8Array(programs.RULES_MAX + 1) : new Uint8Array(await f.arrayBuffer()), name: f.name }
        : null;
    if (!file && form.get("remove") !== "1") return { ok: false as const, message: "Choose a PDF." };
    return programs.setProgramRules(deps, u, id, file);
  }, "programs");
}
export async function deleteProgram(id: string) {
  return guarded((u) => programs.deleteProgram(deps, u, id), "programs");
}
export async function registerTeam(programId: string, teamId: string, choice?: unknown) {
  return guarded((u) => programs.registerTeam(deps, u, programId, teamId, choice), "programs");
}
export async function registerAllScenicTeams(programId: string, preview?: boolean, only?: string[], choices?: Record<string, unknown>) {
  return guarded((u) => programs.registerAllScenicTeams(deps, u, programId, preview === true, only, choices), "programs");
}
export async function reviewRosterConflict(programId: string, pair: string, decision: "different" | "allowed" | null, reason?: string) {
  return guarded((u) => rosterConflicts.reviewConflict(deps, u, programId, pair, decision, reason), "programs");
}
export async function setTeamOff(programId: string, teamId: string, what: string, out: boolean) {
  return guarded((u) => programs.setTeamOff(deps, u, programId, teamId, what, out === true), "programs");
}
export async function withdrawTeam(programId: string, teamId: string) {
  return guarded((u) => programs.withdrawTeam(deps, u, programId, teamId), "programs");
}
// A team's Game Day moved to a later one (rules, the invoice and its email in lib/registration-transfer).
export async function transferDay(input: { programId: string; teamId: string; from: string; to: string; games: number; why?: string }) {
  const mailDeps = { ...deps, mail: sendMail, appUrl: process.env.APP_URL || "http://localhost:3000" };
  const r = await guarded((u) => transfers.transferDay(mailDeps, u, input), "programs");
  if (r.ok) refresh(); // the page comes back redrawn with the answer (Registrations, Matchups, Grid)
  return r;
}
export async function markTransferPaid(id: string, paid: boolean) {
  const r = await guarded((u) => transfers.markTransferPaid(deps, u, id, paid === true), "programs");
  if (r.ok) refresh();
  return r;
}
export async function setTeamsOff(programId: string, teamIds: string[], out: boolean) {
  return guarded((u) => programs.setTeamsOff(deps, u, programId, teamIds, out === true), "programs");
}
export async function withdrawTeams(programId: string, teamIds: string[]) {
  return guarded((u) => programs.withdrawTeams(deps, u, programId, teamIds), "programs");
}
export async function setPaid(programId: string, teamId: string, paid: boolean) {
  return guarded((u) => programs.setPaid(deps, u, programId, teamId, paid === true), "programs");
}
export async function setDayPublished(programId: string, day: string, level: string, on: boolean) {
  return guarded((u) => publicLeague.setDayPublished(deps, u, programId, day, level, on === true), "programs");
}
export async function copyDivisions(programId: string, fromProgramId: string) {
  return guarded((u) => programs.copyDivisions(deps, u, programId, fromProgramId), "programs");
}
export async function addDivision(programId: string, input: programs.DivisionInput) {
  return guarded((u) => programs.addDivision(deps, u, programId, input), "programs");
}
export async function removeDivision(id: string) {
  return guarded((u) => programs.removeDivision(deps, u, id), "programs");
}
// Directors of Events (checked in lib/grade-rules): a program's grade requirements.
export async function setProgramGradeRules(programId: string, rules: unknown) {
  return guarded((u) => saveProgramGradeRules(deps, u, programId, rules), "programs");
}
export async function setRecLimit(programId: string, limited: boolean, partners: string[]) {
  return guarded((u) => programs.setRecLimit(deps, u, programId, { limited, partners }), "programs");
}
export async function setGradeLevel(programId: string, input: programs.GradeLevelInput) {
  return guarded((u) => programs.setGradeLevel(deps, u, programId, input), "programs");
}
export async function addPool(groupId: string) {
  return guarded((u) => programs.addPool(deps, u, groupId), "programs");
}
export async function removePool(poolId: string) {
  return guarded((u) => programs.removePool(deps, u, poolId), "programs");
}
export async function moveTeam(programId: string, teamId: string, poolId: string) {
  return guarded((u) => programs.moveTeam(deps, u, programId, teamId, poolId), "programs");
}
export async function saveProgramDates(programId: string, input: { add: string[]; addBrackets: string[]; remove: string[] }) {
  return guarded((u) => programs.saveProgramDates(deps, u, programId, input), "programs");
}

// Outside clubs' teams (Directors of Programs; checked in lib/scenic-club-teams).
export async function addClubTeam(input: clubs.ClubTeamInput) {
  return guarded((u) => clubs.addClubTeam(deps, u, input), "team-registration");
}
export async function previewClubImport(text: string) {
  return guarded((u) => clubs.previewClubImport(deps, u, text), "team-registration");
}
export async function importClubTeams(text: string) {
  return guarded((u) => clubs.importClubTeams(deps, u, text), "team-registration");
}
export async function undoClubImport(id: string) {
  return guarded((u) => clubs.undoClubImport(deps, u, id), "team-registration");
}

// FastBreak page (Directors of Programs; checked in lib/fastbreak/orgs).
export async function setFastbreakOrg(fbOrgId: string, pick: unknown) {
  return guarded((u) => fastbreak.setFastbreakOrg(deps, u, fbOrgId, pick), "team-registration");
}
export async function syncFastbreakNow() {
  return guarded((u) => fastbreak.syncFastbreakNow({ ...deps, client: fastbreakClient }, u), "team-registration");
}

// The FastBreak list on Teams (the pill; Directors of Programs, checked in lib/fastbreak/register): FastBreak's teams, and
// Register one into Scenic City.
const fbClient = () => {
  try {
    return fastbreakClient();
  } catch {
    return null;
  }
};
export async function loadFastbreakList() {
  return guarded(async (u) => {
    const client = fbClient();
    if (!client) return { ok: false as const, message: "FastBreak isn't set up on this server (its API key is missing)." };
    return (await fbRegister.fastbreakList({ ...deps, client }, u)) ?? { ok: false as const, message: "Only a Scenic City Director of Programs can do that." };
  }, "team-registration");
}
export async function registerFromFastbreak(fbId: number, opts: { part?: string; level?: "COMP" | "REC"; twoGames?: string[] }) {
  return guarded(async (u) => {
    const client = fbClient();
    if (!client) return { ok: false as const, message: "FastBreak isn't set up on this server (its API key is missing)." };
    return fbRegister.registerFastbreakTeam({ ...deps, client }, u, fbId, opts);
  }, "team-registration");
}

// Scheduler: create (or create again) one division's matchups on a Game Day (Admins and Schedulers).
export async function createMatchups(programId: string, day: string, divisionId: string, level: string) {
  return guarded((u) => matchups.createMatchups(deps, u, programId, day, divisionId, [], level), "programs");
}
// Scheduler: Create REC (or COMP) matchups for a Game Day, in every division playing that day.
export async function createDayMatchups(day: string, programId: string, level: string) {
  return guarded((u) => matchups.createDayMatchups(deps, u, day, programId, level), "programs");
}
// A registered team's gender, grade or level (League staff; an organization's or Thunder's team too).
export async function playIn(teamId: string, programId: string, poolId: string, why: string, anyway = false) {
  return guarded((u) => changes.playIn(deps, u, teamId, programId, poolId, why, anyway === true), "team-registration");
}
export async function setDivisionGender(id: string, gender: string) {
  return guarded((u) => programs.setDivisionGender(deps, u, id, gender), "programs");
}
// Scheduler: a game to correct: TBD in a team's place (null: remove the game).
export async function correctGame(matchupId: string, teamId: string | null) {
  return guarded((u) => corrections.correctGame(deps, u, matchupId, teamId), "programs");
}
// Scheduler: clear a division's REC (or COMP) matchups that day (not those on the Grid); fill a TBD in with a team (null: back to TBD).
export async function clearMatchups(programId: string, day: string, divisionId: string, level: string) {
  return guarded((u) => matchups.clearMatchups(deps, u, programId, day, divisionId, level), "programs");
}
export async function addGame(programId: string, day: string, divisionId: string, a: string, b: string | null) {
  return guarded((u) => matchups.addGame(deps, u, programId, day, divisionId, a, b), "programs");
}
export async function switchHome(matchupId: string) {
  return guarded((u) => matchups.switchHome(deps, u, matchupId), "programs");
}
// 🕒 Requests on a Matchups team (Dec 13): its schedule requests and the League's blocks for that Game Day, to change in
// place (who may: lib/schedule-requests teamRequests; null when they can't).
export async function teamDayRequests(teamId: string, day: string) {
  return guarded(async (u) => {
    const days = await teamRequests(deps, u, String(teamId));
    return { ok: true as const, days: days ? days.filter((d) => d.day === String(day)) : null };
  }, "programs");
}
// After a change in 🕒 Requests: the team's times off that day (its requests and the League's blocks), so Matchups' purple
// line under its name updates at once (Earl, Dec 13). Only for those who may see its requests.
export async function teamDayOff(teamId: string, day: string) {
  return guarded(async (u) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day)) || !(await teamRequests(deps, u, String(teamId)))) return { ok: false as const, message: "Not found." };
    const off: AskedOff[] = (await requestsOff(deps.pool, String(day))).get(String(teamId)) ?? [];
    return { ok: true as const, off };
  }, "programs");
}
// ⇄ Swap on a published game's team (lib/matchup-swap): the candidates, then the swap.
export async function swapOptionsAction(matchupId: string, teamId: string) {
  return guarded((u) => swap.swapOptions(deps, u, matchupId, teamId), "programs");
}
export async function swapOpponentAction(matchupId: string, teamId: string, otherId: string, otherTeam: string) {
  return guarded((u) => swap.swapOpponent(deps, u, matchupId, teamId, otherId, otherTeam), "programs");
}
export async function fillTbd(matchupId: string, teamId: string | null) {
  return guarded((u) => matchups.fillTbd(deps, u, matchupId, teamId), "programs");
}
export async function saveMatchups(programId: string, day: string, divisionId: string, games: [string, string | null][]) {
  return guarded((u) => matchups.saveMatchups(deps, u, programId, day, divisionId, games), "programs");
}
// Scheduler Grid: a Game Day's game length in minutes (Admins and Schedulers).
export async function setGameLength(day: string, minutes: number) {
  return guarded((u) => grid.setGameLength(deps, u, day, minutes), "programs");
}
// A Game Day's override (its own game length, or Custom times: break points for every gym) and cancelling it.
export async function setDayOverride(day: string, minutes: number | null, breaks: { start: string; minutes: number }[] | null) {
  return guarded((u) => grid.setDayOverride(deps, u, day, { minutes, breaks }), "programs");
}
export async function clearDayOverride(day: string) {
  return guarded((u) => grid.clearDayOverride(deps, u, day), "programs");
}
// A program's game length, for its Game Days without an override.
export async function setProgramGameLength(programId: string, minutes: number) {
  return guarded((u) => grid.setProgramGameLength(deps, u, programId, minutes), "programs");
}
// Scheduler Grid: put a game in a slot (court and start time), move it, or take it off the grid (null).
// Scheduler Grid: every game at a gym that day off the grid.
export async function unscheduleGym(day: string, gymKey: string, programId: string) {
  return guarded((u) => grid.unscheduleGym(deps, u, day, gymKey, programId), "programs");
}
export async function placeGame(matchupId: string, slot: { court: string; starts: string } | null) {
  return guarded((u) => grid.placeGame(deps, u, matchupId, slot), "programs");
}


// Facilities → Courts: which divisions may play on a court (none: every division).
export async function setCourtDivisions(courtKey: string, divisionIds: string[]) {
  return guarded((u) => courts.setCourtDivisions(deps, u, courtKey, divisionIds), "hosting-partners");
}

// Scheduler → Bindings: bind teams by hand (or undo one). Admins and Schedulers (checked in the lib).
export async function bindTeams(teamIds: string[], reason: string) {
  return guarded((u) => bindings.bindTeams(deps, u, teamIds, reason), "programs");
}
export async function unbindTeams(id: string) {
  return guarded((u) => bindings.unbind(deps, u, id), "programs");
}

// A team's request to come off an event's schedule: Approve (TBD in its games, then withdrawn) or Decline. Directors of
// Scheduling only (checked in lib/schedule-removal).
export async function decideScheduleRemoval(id: string, approve: boolean) {
  return guarded((u) => removals.decideRemoval(deps, u, id, approve === true));
}

// A League's named price groups (Directors of Events; checked in lib/scenic-programs): add or change one (`id` null:
// new), delete one (its organizations back to the standard price), or tag organizations with one (`groupId` null: none).
export async function savePriceGroup(programId: string, id: string | null, input: { name: string; allSeason: string; payLater: boolean }) {
  return guarded((u) => programs.savePriceGroup(deps, u, programId, id, input), "programs");
}
export async function deletePriceGroup(programId: string, id: string) {
  return guarded((u) => programs.deletePriceGroup(deps, u, programId, id), "programs");
}
export async function tagOrgs(programId: string, orgs: string[], groupId: string | null) {
  return guarded((u) => programs.tagOrgs(deps, u, programId, orgs, groupId), "programs");
}
