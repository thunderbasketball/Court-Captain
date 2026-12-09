"use client";

import { useState } from "react";
import type { OrgPublicTeam } from "@/lib/public-league";
import { DayGroups, FollowStar, useFollowed, type Game } from "../../FollowTeams";
import SubCard from "../../SubCard";
import RulesLinks from "../../RulesLinks";
import { LevelTag, genderOf, genderTint } from "../../ui";

// An organization's public page: its teams in a current event, each with a ☆ to follow it on this device (kept on the
// phone, no login; starred teams first, under My teams) and its League games (once the League publishes its schedule),
// opened right here. Team names and games only.
export default function OrgTeams({ org, teams, today }: { org: string; teams: OrgPublicTeam[]; today: string }) {
  const followed = useFollowed(org);
  if (!teams.length) return null;
  const mine = followed.flatMap((id) => teams.filter((t) => t.id === id));
  const rest = teams.filter((t) => !followed.includes(t.id));
  return (
    <section id="teams" className="scroll-mt-4 space-y-2">
      <h2 className="px-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Teams</h2>
      {mine.length > 0 && (
        <SubCard title="My teams" count={mine.length} open>
          <TeamList org={org} teams={mine} today={today} />
        </SubCard>
      )}
      <SubCard title={mine.length ? "All teams" : "Teams"} count={rest.length} open={!mine.length}>
        <p className="px-1 pb-2 text-xs text-zinc-500">Tap ☆ to follow a team on this phone; it moves to My teams.</p>
        <ByGrade org={org} teams={rest} today={today} />
        {!rest.length && <p className="px-1 text-sm text-zinc-500">You follow every team.</p>}
      </SubCard>
    </section>
  );
}

// A team's gender and grade, from the group it plays in ("3rd Boys REC" → Boys, 3rd): Pre-K, K, 1st… 12th.
const gradeOf = (t: OrgPublicTeam) => (t.programs[0]?.group ?? "").split(" ")[0] || "Other";
const genderOfTeam = (t: OrgPublicTeam) => genderOf(t.programs[0]?.group) ?? "Other";
const gradeRank = (g: string) => (g === "Pre-K" ? -1 : g === "K" ? 0 : Number.parseInt(g, 10) || 99);
const genderRank = (g: string) => ["Coed", "Boys", "Girls"].indexOf(g) + 1 || 9;
const gradeTitle = (g: string) => (g === "Pre-K" ? "Pre-K" : g === "K" ? "Kindergarten" : g === "Other" ? "other" : `${g} grade`);

// The teams under a filter bar like the League's Boys and Girls views (Earl, Dec 9): Boys / Girls (Coed teams in
// both), COMP + REC / COMP / REC (only when both are there), then All grades and a chip per grade; the teams that fit
// below, Coed, Boys then Girls, youngest first.
function ByGrade({ org, teams, today }: { org: string; teams: OrgPublicTeam[]; today: string }) {
  const [gender, setGender] = useState("");
  const [level, setLevel] = useState("");
  const [grade, setGrade] = useState("");
  const levelsOf = (t: OrgPublicTeam) => t.programs.map((p) => p.level);
  const ofGender = (t: OrgPublicTeam, g: string) => !g || genderOfTeam(t) === g || genderOfTeam(t) === "Coed";
  const genders = ["Boys", "Girls"].filter((g) => teams.some((t) => genderOfTeam(t) === g));
  const inGender = teams.filter((t) => ofGender(t, gender));
  const levels = ["COMP", "REC"].filter((l) => inGender.some((t) => levelsOf(t).includes(l)));
  const inLevel = inGender.filter((t) => !level || levelsOf(t).includes(level));
  const grades = [...new Set(inGender.map(gradeOf))].sort((a, b) => gradeRank(a) - gradeRank(b));
  const coed = new Set(inGender.filter((t) => genderOfTeam(t) === "Coed").map(gradeOf));
  const shown = inLevel
    .filter((t) => !grade || gradeOf(t) === grade)
    .sort(
      (a, b) =>
        genderRank(genderOfTeam(a)) - genderRank(genderOfTeam(b)) ||
        gradeRank(gradeOf(a)) - gradeRank(gradeOf(b)) ||
        a.name.localeCompare(b.name),
    );
  const chip = (on: boolean) =>
    `shrink-0 rounded-full px-3 py-1.5 text-sm font-bold whitespace-nowrap transition ${on ? "bg-amber-400 text-black" : "bg-white/10 text-white/80 hover:bg-white/20"}`;
  return (
    <div className="space-y-2">
      <div className="rounded-2xl bg-gradient-to-r from-zinc-900 to-black p-2.5 text-white shadow-lg ring-1 ring-white/10">
        <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {genders.length > 1 && (
            <>
              <button type="button" onClick={() => (setGender(""), setLevel(""), setGrade(""))} className={chip(!gender)}>
                Boys + Girls
              </button>
              {genders.map((g) => (
                <button key={g} type="button" onClick={() => (setGender(gender === g ? "" : g), setLevel(""), setGrade(""))} className={chip(gender === g)}>
                  {g}
                </button>
              ))}
            </>
          )}
          {genders.length === 1 && <span className="shrink-0 px-1 font-black tracking-tight uppercase italic">{genders[0]}</span>}
          {levels.length > 1 && (
            <>
              <span className="mx-0.5 h-6 w-px shrink-0 bg-white/20" aria-hidden />
              <button type="button" onClick={() => setLevel("")} className={chip(!level)}>
                {levels.join(" + ")}
              </button>
              {levels.map((l) => (
                <button key={l} type="button" onClick={() => setLevel(level === l ? "" : l)} className={chip(level === l)}>
                  {l}
                </button>
              ))}
            </>
          )}
        </div>
        <div className="mt-2 flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
          <button type="button" onClick={() => setGrade("")} className={chip(!grade)}>
            All grades
          </button>
          {grades.map((g) => (
            <button key={g} type="button" onClick={() => setGrade(grade === g ? "" : g)} className={chip(grade === g)}>
              {g}
              {coed.has(g) && " Coed"}
            </button>
          ))}
        </div>
      </div>
      <p className="px-1 text-xs text-zinc-500">
        {shown.length} {shown.length === 1 ? "team" : "teams"}
        {[gender, level, grade && gradeTitle(grade)].filter(Boolean).length > 0 && ` · ${[gender, level, grade && gradeTitle(grade)].filter(Boolean).join(" · ")}`}
      </p>
      {shown.length > 0 ? <TeamList org={org} teams={shown} today={today} /> : <p className="px-1 text-sm text-zinc-500">No teams fit.</p>}
    </div>
  );
}

function TeamList({ org, teams, today }: { org: string; teams: OrgPublicTeam[]; today: string }) {
  return (
    <ul className="grid items-start gap-2 lg:grid-cols-2">
      {teams.map((t) => (
        <TeamRow key={t.id} org={org} team={t} today={today} />
      ))}
    </ul>
  );
}

// One team: its name and event, its latest final and every coming game (a card per date), ☆; tap for every game.
function TeamRow({ org, team, today }: { org: string; team: OrgPublicTeam; today: string }) {
  const [open, setOpen] = useState(false);
  const games: Game[] = team.programs
    .flatMap((p) => (p.games ?? []).map((g) => ({ ...g, program: p.name, team: team.name, group: p.group })))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.starts ?? "99").localeCompare(b.starts ?? "99"));
  const next = games.find((g) => g.date >= today && !g.final);
  const last = games.filter((g) => g.final).at(-1); // its latest final, shown closed too
  const posted = team.programs.some((p) => p.games !== null);
  const soon = [...new Set(team.programs.filter((p) => p.soon).map((p) => p.level))];
  return (
    <li className={`rounded-xl px-3 py-2.5 ring-1 ${genderTint(genderOf(team.programs[0]?.group)) ?? "ring-zinc-950/10 dark:ring-white/10"}`}>
      <div className="flex items-start gap-1.5">
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="min-w-0 flex-1 text-left">
          {/* Its level as the badge the games carry (REC outlined, COMP black). */}
          <span className="block truncate font-semibold">
            {[...new Set(team.programs.map((p) => p.level))].map((l) => (
              <LevelTag key={l} level={l} className="mr-1.5 align-[2px]" />
            ))}
            {team.name}
          </span>
          <span className="block truncate text-xs text-zinc-500">{team.programs.map((p) => `${p.name} · ${p.group}`).join(" / ")}</span>
          <span className="block text-xs text-zinc-500">
            {soon.length > 0 && !next ? `${soon.join(" and ")} Schedule will be published soon` : !posted ? "Schedule not posted yet" : next ? "Next game below" : "No more games"}
            {posted && <span className="text-thunder-blue dark:text-blue-400"> · {open ? "Hide games" : `All games (${games.length})`}</span>}
          </span>
        </button>
        <FollowStar org={org} id={team.id} name={team.name} />
      </div>
      <RulesLinks rules={team.programs.flatMap((p) => (p.rules ? [{ id: p.id, name: p.name, href: p.rules }] : []))} className="mt-1.5" />
      {posted && (open ? games.length > 0 : !!next || !!last) && (
        <div className="mt-2">
          {/* A card per date: coming ones open, past ones faded and closed (tap to look back). */}
          <DayGroups games={open ? games : [...(last ? [last] : []), ...games.filter((g) => g.date >= today && !g.final)]} today={today} />
        </div>
      )}
    </li>
  );
}
