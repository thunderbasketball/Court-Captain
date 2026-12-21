"use server";

import { followerCounts } from "@/lib/team-followers";
import { programRules } from "@/lib/league-rules";
import { db } from "@/lib/db";
import { hasFeature } from "@/lib/features";
import { isOrgSlug } from "@/lib/orgs";
import { leagueGyms } from "@/lib/league-gyms";
import { MAX_FOLLOWED, followedTeams, publicLeague } from "@/lib/public-league";
import { easternDate } from "@/lib/time";
import { publicly } from "@/lib/public-cache";
import { findableTeams, searchTeams } from "@/lib/team-finder";
import { followedGroups, leagueStandouts, teamResults, teamTotals } from "@/lib/league-standouts";

// One program's public Teams and Schedule, loaded when it's opened on the login page. No login on purpose: only what the
// public League page already shows (team names, groups, game times and places; no contact information), and only a
// program on the public list (registration opened, ended no more than 30 days ago).
export async function loadPublicProgram(org: string, id: string) {
  if (!isOrgSlug(org) || !(await hasFeature(db, org, "programs"))) return { ok: false as const, message: "Not found." };
  const now = new Date();
  if (!/^\d{1,18}$/.test(String(id))) return { ok: false as const, message: "That program isn't public right now." };
  const today = easternDate(now);
  const p = await publicly(`program:${today}:${org}:${id}`, () => publicLeague(db, now, String(id), org)); // only that organization's programs
  if (!p) return { ok: false as const, message: "That program isn't public right now." };
  const gyms = p.kind === "League" ? await publicly(`league-gyms:${today}:${p.id}`, () => leagueGyms(db, now, p.id)) : null;
  const rules = (await programRules(db, [p.id])).get(p.id) ?? null; // 📖 League rules, when it has them
  return { ok: true as const, gyms, groups: p.groups, schedule: p.schedule, soon: p.soon, today, rules };
}

// My Teams on the login page: the teams a device follows (ids kept on the device; nothing stored here). The same public
// details only: team names, groups, game times and places.
// Any organization's page: one that runs programs shows its own programs' games; one whose teams play in someone else's
// League (Thunder in Scenic City's) shows every public program's.
export async function loadFollowedTeams(org: string, ids: string[]) {
  if (!isOrgSlug(org)) return { ok: false as const, message: "Not found." };
  const now = new Date();
  const today = easternDate(now);
  const list = Array.isArray(ids) ? [...new Set(ids.filter((x) => typeof x === "string" && /^\d{1,18}$/.test(x)))].slice(0, MAX_FOLLOWED) : [];
  const own = await hasFeature(db, org, "programs");
  const teams = await publicly(`followed:${today}:${own ? org : "*"}:${list.join(",")}`, () => followedTeams(db, now, list, own ? org : undefined));
  // Each team's follower number (lib/team-followers.ts): a count only, read fresh.
  const counts = await followerCounts(db, teams.map((t) => t.id), now);
  const followers = Object.fromEntries(teams.map((t) => [t.id, counts[t.id]?.total ?? 0]));
  return { ok: true as const, teams, today, followers };
}

// Find your team, as they type a coach's last name (no login): teams only, no coach's name or contact. The list is read at
// most every 30 seconds and searched here, never sent whole.
export async function findTeams(org: string, text: string) {
  if (!isOrgSlug(org) || !(await hasFeature(db, org, "programs"))) return { ok: false as const, message: "Not found." };
  const now = new Date();
  const teams = await publicly(`find:${easternDate(now)}:${org}`, () => findableTeams(db, now, org));
  return { ok: true as const, teams: searchTeams(teams, text) };
}

// The public page's spotlight (lib/league-standouts.ts): for each League given (at most 3, each checked as public), the
// standings of every grade (the device's teams' grades named), and its Standouts. Public details only, as on the League page.
export async function loadSpotlight(leagues: { id: string; org: string }[], ids: string[]) {
  const list = Array.isArray(leagues) ? leagues.filter((l) => l && isOrgSlug(l.org) && /^\d{1,18}$/.test(String(l.id))).slice(0, 3) : [];
  const teams = Array.isArray(ids) ? [...new Set(ids.filter((x) => typeof x === "string" && /^\d{1,18}$/.test(x)))].slice(0, MAX_FOLLOWED) : [];
  const now = new Date();
  const today = easternDate(now);
  const out = [];
  for (const l of list) {
    if (!(await hasFeature(db, l.org, "programs"))) continue;
    const p = await publicly(`program:${today}:${l.org}:${l.id}`, () => publicLeague(db, now, String(l.id), l.org));
    if (!p || p.kind !== "League") continue;
    // Every grade's standings (the carousel goes from the device's teams' grades to the whole League's).
    out.push({ id: p.id, name: p.name, groups: p.groups, mine: followedGroups(p.groups, teams).map((g) => g.label), standouts: leagueStandouts(p.groups, p.schedule), totals: teamTotals(p.groups, p.schedule), results: teamResults(p.schedule) });
  }
  return { ok: true as const, leagues: out };
}

