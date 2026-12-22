import { inName } from "@/lib/team-names";
import Link from "next/link";
import type { ReactNode } from "react";
import { dupLabel } from "@/lib/duplicate-numbers";
import { dupNumbers, isDup } from "@/lib/uniform-fields";
import { Chip, GroupCard, JerseyNumber, card, genderTint } from "./ui";
import TeamRowMore, { type CardToggle } from "./TeamRowMore";
import ChatPanel from "./ChatPanel";
import { BellIcon, NotifyPanel } from "./NotifyButton";
import type { AudienceInput } from "@/lib/announcements";

// What a team still needs, flashing red until it's done.
export function MustBeEntered({ what }: { what: "COACH INFO" | "COACH CELL" | "COACH EMAIL" | "ROSTER" | "PLAYER BIRTHDATES" | "PLAYER NUMBERS" | "WRONG BIRTHDATES" | `DUPLICATE NUMBERS: ${string}` }) {
  if (what.startsWith("DUPLICATE")) return <span className="block animate-pulse text-sm font-semibold text-red-600 dark:text-red-400">{what}</span>;
  // Entered, but can't be right (the year, or for the grade).
  if (what === "WRONG BIRTHDATES")
    return <span className="block animate-pulse text-sm font-semibold text-red-600 dark:text-red-400">CHECK PLAYER BIRTHDATES: SOME CAN&apos;T BE RIGHT</span>;
  return <span className="block animate-pulse text-sm font-semibold text-red-600 dark:text-red-400">{what} MUST BE ENTERED</span>;
}

// One team on a Teams page, the same for Thunder and every organization. One line: its grade/gender badge, name (and
// Alternate name; both open the team page), its buttons (`lead`: Text coaches; `roster`: the 👥 count, which opens the roster on the card; `actions`: chat,
// notify) and the
// chevron. Opened: level, grades (when more than one) and practice places (`sub`), its staff (`people`) and what it
// still needs, flashing red: a Head Coach (COACH INFO MUST BE ENTERED), their cell when named without one (COACH CELL),
// their email (COACH EMAIL) and players (ROSTER MUST BE ENTERED).
export default function TeamRow({
  href,
  name,
  altName,
  gender,
  level,
  sub,
  hasCoach,
  waitingCoach,
  needsEmail,
  players,
  people,
  lead,
  roster,
  schedule,
  chat,
  notify,
  actions,
  issue,
  page,
  registrations,
  missingBirthdates = 0,
  missingNumbers = 0,
  duplicateNumbers = [],
  wrongBirthdates = 0,
}: {
  missingBirthdates?: number; // players without a birthdate (typed-in rosters): PLAYER BIRTHDATES MUST BE ENTERED
  duplicateNumbers?: string[]; // numbers two players share: DUPLICATE NUMBERS: #12
  missingNumbers?: number; // players without a uniform number: PLAYER NUMBERS MUST BE ENTERED
  wrongBirthdates?: number; // players whose birthdate can't be right: CHECK PLAYER BIRTHDATES
  // ↗ the team's page opened right under the row (built on the server only while open); left out: ↗ goes to its page
  page?: { id: string; content: ReactNode | null };
  issue?: string | null; // a roster problem ("1 Too old"): the name turns red with a badge saying it
  registrations?: { program: string; paid: boolean; playsIn?: string | null }[]; // its current registrations, under its name
  href: string;
  name: string;
  altName: string | null;
  gender: "Boys" | "Girls" | "Coed";
  level: string;
  sub: string; // e.g. "4th–5th Grade · Action Church" ("" for one grade and no places)
  hasCoach: boolean;
  waitingCoach?: string | null; // a Head Coach named without a cell yet ("Alex Campbell")
  needsEmail?: boolean; // the Head Coach (or the one waiting) has no email
  players: number | null; // null: its roster isn't kept here (a League team from outside)
  people?: ReactNode;
  lead?: ReactNode; // first button (Text coaches)
  roster?: { count: number; list: ReactNode }; // the 👥 count; tapping it opens `list` on the card
  schedule?: { items: number; list: ReactNode }; // 📅 by it: published League games and upcoming practices, on the card
  chat?: { chatKey: string; label: string }; // its staff chat, opened on the card
  notify?: AudienceInput; // 🔔 an announcement to the team, written on the card
  actions?: ReactNode; // after the toggles
}) {
  const ring = "inline-flex size-7 shrink-0 items-center justify-center rounded-full ring-1";
  const toggles: CardToggle[] = [
    ...(roster
      ? [
          {
            key: "roster",
            label: `${name} roster, ${roster.count} ${roster.count === 1 ? "player" : "players"}`,
            icon: <span className="text-xs font-semibold tabular-nums">👥 {roster.count}</span>,
            className: `${ring} h-7 w-auto px-2.5 text-zinc-600 ring-zinc-950/15 hover:bg-zinc-100 dark:text-zinc-300 dark:ring-white/20 dark:hover:bg-white/10`,
            panel: roster.list,
            opensCard: true, // the staff show above the players
          },
        ]
      : []),
    ...(schedule
      ? [
          {
            key: "schedule",
            label: schedule.items ? "Schedule" : "Schedule: no games published or practices booked yet",
            icon: <CalendarIcon />,
            className: `${ring} ring-zinc-950/15 hover:bg-zinc-100 dark:ring-white/20 dark:hover:bg-white/10 ${
              schedule.items ? "text-thunder-blue dark:text-blue-400" : "text-zinc-300 dark:text-zinc-600"
            }`,
            panel: schedule.list,
          },
        ]
      : []),
    ...(chat
      ? [
          {
            key: "chat",
            label: chat.label,
            icon: <ChatIcon />,
            className: `${ring} text-thunder-blue ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10`,
            panel: <ChatPanel chatKey={chat.chatKey} />,
          },
        ]
      : []),
    ...(notify
      ? [
          {
            key: "notify",
            label: `Notify ${name}`,
            icon: <BellIcon className="size-4" />,
            className: `${ring} text-thunder-orange ring-thunder-orange/40 hover:bg-orange-50 dark:hover:bg-orange-500/10`,
            panel: <NotifyPanel audience={notify} to={name} />,
          },
        ]
      : []),
  ];
  // What it still needs, in a few words (the same rules as teamNeeds).
  const needs = [
    !hasCoach && !waitingCoach && "Head Coach must be entered",
    waitingCoach && "Head Coach's cell must be entered",
    (waitingCoach || needsEmail) && "Head Coach's email must be entered",
    players === 0 && "Roster must be entered",
    missingBirthdates > 0 && `${missingBirthdates} player birthdate${missingBirthdates === 1 ? "" : "s"} missing`,
    wrongBirthdates > 0 && `${wrongBirthdates} birthdate${wrongBirthdates === 1 ? "" : "s"} can't be right`,
    missingNumbers > 0 && `${missingNumbers} player number${missingNumbers === 1 ? "" : "s"} missing`,
    duplicateNumbers.length > 0 && `Duplicate numbers: ${dupLabel(duplicateNumbers)}`,
  ].filter((x): x is string => !!x);
  return (
    <li className="px-4 py-2.5">
      <TeamRowMore
        page={
          page && {
            id: page.id,
            label: `${name}: team page`,
            className: "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-zinc-600 ring-1 ring-zinc-950/15 hover:bg-zinc-100 dark:text-zinc-300 dark:ring-white/20 dark:hover:bg-white/10",
            icon: (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden className="size-4">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"
                />
              </svg>
            ),
            content: page.content,
          }
        }
        head={
          <>
            <span
              className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white ${
                gender === "Boys" ? "bg-thunder-blue" : gender === "Coed" ? "bg-emerald-600" : "bg-pink-600"
              }`}
            >
              {name.split(" ")[0]}
            </span>
            <span className="min-w-0">
              <span
                className={`block truncate font-semibold ${
                  issue || teamNeeds({ hasCoach, waitingCoach, needsEmail: !!needsEmail, players, missingBirthdates, missingNumbers, duplicateNumbers, wrongBirthdates })
                    ? "animate-pulse text-red-600 dark:text-red-400"
                    : ""
                }`}
              >
                {name}
                {altName && !inName(name, altName) && <span className="font-normal text-zinc-500"> · {altName}</span>}
              </span>
              {/* Its current registrations ("✓ Winter (26/27) · Paid"). */}
              {registrations && registrations.length > 0 && (
                <span className="block truncate text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  ✓ {registrations.map((r) => `${r.program}${r.paid ? " · Paid" : ""}`).join(", ")}
                </span>
              )}
              {/* Why its name is red, always under the name (Earl, Dec 11: with the team page open it didn't say). */}
              {needs.length > 0 && <span className="block text-xs font-semibold text-red-600 dark:text-red-400">⚠ {needs.join(" · ")}</span>}
              {/* Placed by the League in another division: where, and why. */}
              {registrations?.filter((r) => r.playsIn).map((r) => (
                <span key={r.program} className="block truncate text-xs font-medium text-violet-700 dark:text-violet-300">
                  Plays in {r.playsIn}
                </span>
              ))}
            </span>
            {/* Its level right behind its name (REC or COMP). */}
            <Chip tone={level === "COMP" ? "orange" : "zinc"}>{level}</Chip>
            {issue && <Chip tone="red">{issue}</Chip>}
          </>
        }
        lead={lead}
        toggles={toggles}
        actions={
          <>
            {actions}
            {/* The team page, last before the chevron (opened right here when `page` is given). */}
            {!page && (
            <Link
              href={href}
              aria-label={`${name}: team page`}
              title="Team page"
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-zinc-600 ring-1 ring-zinc-950/15 hover:bg-zinc-100 dark:text-zinc-300 dark:ring-white/20 dark:hover:bg-white/10"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden className="size-4">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"
                />
              </svg>
            </Link>
            )}
          </>
        }
        more={
          <>
            {/* One line: its grades and places (when shown), then its staff. */}
            <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
              {sub && <span className="mr-1 text-sm text-zinc-500 dark:text-zinc-400">{sub}</span>}
              {people}
            </div>
            {waitingCoach && (
              <span className="text-sm text-zinc-600 dark:text-zinc-300">
                Head Coach {waitingCoach} <span className="text-zinc-400">· no cell yet</span>
              </span>
            )}
          </>
        }
      />
    </li>
  );
}

// A Teams page tab's teams grouped by grade (each team under its top grade, the one on its badge), youngest first as
// listed, one card per grade with how many, each collapsed (tap to open).
// A grade card's title: red, with a ⚠ badge of how many of its teams have a problem.
// Something a team must still enter (its MUST BE ENTERED lines): its grade, gender and level cards (and Home's Teams
// card) flash red so you can drill down to it.
export function teamNeeds(t: { hasCoach: boolean; waitingCoach: unknown; needsEmail: boolean; players: number | null; missingBirthdates?: number; missingNumbers?: number; duplicateNumbers?: string[]; wrongBirthdates?: number }): boolean {
  // players null: no roster kept here; missingBirthdates: players without a birthdate (where it's asked)
  return (!t.hasCoach && !t.waitingCoach) || !!t.waitingCoach || t.needsEmail || t.players === 0 || !!t.missingBirthdates || !!t.missingNumbers || !!t.duplicateNumbers?.length || !!t.wrongBirthdates;
}

function gradeTitle(label: string, bad: number) {
  if (!bad) return label;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span>{label}</span>
      <Chip tone="red">
        ⚠ {bad} {bad === 1 ? "team" : "teams"}
      </Chip>
    </span>
  );
}

export function GradeGroups<T>({
  teams,
  grade,
  row,
  warn,
  gradeAction,
}: {
  teams: T[];
  grade: (t: T) => string; // e.g. "1st Grade"
  row: (t: T) => ReactNode;
  warn?: (t: T) => boolean; // a team with a problem (a player not eligible): its grade's title turns red with ⚠ N teams
  gradeAction?: (teams: T[]) => ReactNode; // a button on the grade card's title line (e.g. Roster players)
}) {
  const groups: { label: string; teams: T[] }[] = [];
  for (const t of teams) {
    const label = grade(t);
    let g = groups.find((x) => x.label === label);
    if (!g) groups.push((g = { label, teams: [] }));
    g.teams.push(t);
  }
  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <GroupCard
          key={g.label}
          title={gradeTitle(g.label, warn ? g.teams.filter(warn).length : 0)}
          count={g.teams.length}
          defaultOpen={false}
          alert={!!warn && g.teams.some(warn)}
          action={gradeAction?.(g.teams)}
        >
          {g.teams.map(row)}
        </GroupCard>
      ))}
    </div>
  );
}

// Every Teams page (Thunder and each organization), no tabs: a card per level that opens when tapped (REC, COMP, then
// Pre-K), each holding a card per gender (Boys, Girls; Pre-K is Coed) with its teams by grade (Register ALL Teams is its
// own card on Home, below Teams). With only one level
// (all COMP, or all REC) there's no level card: the gender cards are the page's cards. ?view=comp-girls
// opens that card. A level or gender with a team that has a problem shows ⚠ N.
export const TEAM_GROUPS = [
  { key: "rec-boys", label: "REC – Boys", level: "REC", gender: "Boys" },
  { key: "rec-girls", label: "REC – Girls", level: "REC", gender: "Girls" },
  { key: "comp-boys", label: "COMP – Boys", level: "COMP", gender: "Boys" },
  { key: "comp-girls", label: "COMP – Girls", level: "COMP", gender: "Girls" },
  { key: "prek-coed", label: "Pre-K – Coed", level: "REC", gender: "Coed" }, // Scenic City Leagues' Pre-K teams
] as const;

const LEVELS = [
  { key: "rec", title: "REC", groups: ["rec-boys", "rec-girls"] },
  { key: "comp", title: "COMP", groups: ["comp-boys", "comp-girls"] },
  { key: "prek", title: "Pre-K", groups: ["prek-coed"] },
] as const;

const Chevron = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden className="size-5 shrink-0 text-zinc-400 transition-transform [details[open]>summary_&]:rotate-180">
    <path
      fillRule="evenodd"
      d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
      clipRule="evenodd"
    />
  </svg>
);
const countPill = (n: number) => (
  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium tabular-nums text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
    {n}
  </span>
);
const warnChip = (bad: number) =>
  bad > 0 && (
    <Chip tone="red">
      ⚠ {bad} {bad === 1 ? "team" : "teams"}
    </Chip>
  );

// A Teams card's line under its title: how many REC and COMP, Boys and Girls (any at 0 left out), e.g. "REC 15 · COMP 9 · Boys 17 · Girls 7".
// `levels`: a Season's own (Spring: "Local 3 · Regional 5 · …").
export function teamMix(teams: { level: string; gender: string }[], levels: readonly string[] = ["REC", "COMP"]): string {
  const n = (f: (t: { level: string; gender: string }) => boolean) => teams.filter(f).length;
  return (
    [
      ...levels.map((l) => [l, n((t) => t.level === l)] as const),
      ["Boys", n((t) => t.gender === "Boys")] as const,
      ["Girls", n((t) => t.gender === "Girls")] as const,
    ]
  )
    .filter(([, c]) => c > 0)
    .map(([k, c]) => `${k} ${c}`)
    .join(" · ");
}

export function TeamsByLevel<T extends { level: string; gender: string }>({
  teams,
  view,
  grade,
  row,
  warn,
  gradeAction,
  levels: own,
}: {
  levels?: readonly string[]; // a Season's own levels (Earl, Dec 21: Spring's Local, Regional, National): a card each
  teams: T[];
  view: unknown; // ?view=: a group key ("comp-girls") opens that card
  grade: (t: T) => string; // e.g. "1st Grade"
  row: (t: T) => ReactNode;
  warn?: (t: T) => boolean;
  gradeAction?: (teams: T[]) => ReactNode; // a button on each grade card's title line (Roster players)
}) {
  const v = typeof view === "string" ? view : "";
  const bad = (list: T[]) => (warn ? list.filter(warn).length : 0);
  const slug = (l: string) => l.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const defs: { key: string; title: string; groups: { key: string; level: string; gender: string }[] }[] =
    own && own.join() !== "REC,COMP"
      ? own.map((l) => ({
          key: slug(l),
          title: l,
          groups: (["Boys", "Girls"] as const).map((gender) => ({ key: `${slug(l)}-${gender.toLowerCase()}`, level: l, gender })),
        }))
      : LEVELS.map((l) => ({ ...l, groups: l.groups.map((k) => TEAM_GROUPS.find((g) => g.key === k)!) }));
  const levels = defs
    .map((l) => ({
      ...l,
      groups: l.groups.map((g) => ({ ...g, teams: teams.filter((t) => t.level === g.level && t.gender === g.gender) })).filter((g) => g.teams.length),
    }))
    .filter((l) => l.groups.length);
  type Group = (typeof levels)[number]["groups"][number];
  // A gender's card (tinted: Boys blue, Girls pink): inside its level's card, or (only one level) a card of the page.
  const genderCard = (g: Group, top: boolean, alone: boolean) => (
    <details
      key={g.key}
      className={`group overflow-hidden ring-1 ${top ? "rounded-2xl shadow-sm" : "rounded-xl"} ${genderTint(g.gender)} ${bad(g.teams) ? "ring-2 ring-red-300 dark:ring-red-500/40" : ""}`}
      open={g.key === v || alone}
    >
      <summary
        className={`flex cursor-pointer list-none items-center justify-between gap-3 px-4 select-none [&::-webkit-details-marker]:hidden ${top ? "py-3" : "py-2.5"}`}
      >
        <span className={`flex flex-wrap items-center gap-2 font-semibold ${top ? "text-lg" : ""}`}>
          <span className={bad(g.teams) ? "animate-pulse text-red-600 dark:text-red-400" : ""}>{g.gender}</span>
          {warnChip(bad(g.teams))}
        </span>
        <span className="flex items-center gap-2">
          {countPill(g.teams.length)}
          <Chevron />
        </span>
      </summary>
      <div className={top ? "border-t border-zinc-950/5 p-3 dark:border-white/5" : "px-2 pb-2"}>
        <GradeGroups teams={g.teams} grade={grade} row={row} warn={warn} gradeAction={gradeAction} />
      </div>
    </details>
  );
  return (
    <div className="space-y-3">
      {levels.length === 1 && levels[0].groups.map((g) => genderCard(g, true, false))}
      {levels.length > 1 &&
        levels.map((l) => {
          const all = l.groups.flatMap((g) => g.teams);
          return (
            <details
              key={l.key}
              className={`${card} group overflow-hidden ${bad(all) ? "ring-2 ring-red-300 dark:ring-red-500/40" : ""}`}
              open={l.groups.some((g) => g.key === v)}
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 select-none [&::-webkit-details-marker]:hidden">
                <span className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                  <span className={bad(all) ? "animate-pulse text-red-600 dark:text-red-400" : ""}>{l.title}</span>
                  {warnChip(bad(all))}
                </span>
                <span className="flex items-center gap-2">
                  {countPill(all.length)}
                  <Chevron />
                </span>
              </summary>
              {/* Boys and Girls side by side when there's room (an opened one takes the whole row). */}
              <div className="@container border-t border-zinc-100 bg-zinc-50/60 p-3 dark:border-white/5 dark:bg-white/[0.02]">
                <div className="grid items-start gap-2 @4xl:grid-cols-2 @4xl:[&>details[open]]:col-span-2">
                  {l.groups.map((g) => genderCard(g, false, l.groups.length === 1))}
                </div>
              </div>
            </details>
          );
        })}
    </div>
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden className="size-4">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5"
      />
    </svg>
  );
}

export function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden className="size-4">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z"
      />
    </svg>
  );
}

// A typed-in roster on a team's row (👥): each player's uniform number and name, by last name.
// A typed-in roster on a team's card: jersey, name, and its birthdate ("Born 5/3/2014"), or "no birthdate" in red where
// birthdates are asked (`birthdate` given: null = missing; left out: not asked, e.g. CourtPlayers' rosters).
export function OrgRosterList({ players }: { players: { first: string; last: string; jersey: string | null; birthdate?: string | null; wrong?: boolean }[] }) {
  if (!players.length) return <p className="text-sm text-zinc-500">No players on the roster yet.</p>;
  const dups = dupNumbers(players.map((p) => p.jersey));
  const born = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}/${d.slice(0, 4)}`;
  return (
    <ul className="divide-y divide-zinc-100 rounded-xl bg-zinc-50 px-3 text-sm dark:divide-white/5 dark:bg-white/5">
      {players.map((p, i) => (
        <li key={i} className="flex items-center justify-between gap-2 py-1.5">
          <span className="min-w-0">
            <JerseyNumber n={p.jersey} dup={isDup(p.jersey, dups)} />
            {p.first} <span className="font-semibold">{p.last}</span>
          </span>
          <span className="shrink-0 text-xs text-zinc-500">
            {isDup(p.jersey, dups) && <span className="font-medium text-red-600 dark:text-red-400">duplicate number{p.birthdate !== undefined && " · "}</span>}
            {!p.jersey && <span className="font-medium text-red-600 dark:text-red-400">no number{p.birthdate !== undefined && " · "}</span>}
            {p.birthdate !== undefined &&
              (p.birthdate ? <span className={p.wrong ? "font-medium text-red-600 dark:text-red-400" : ""}>Born {born(p.birthdate)}{p.wrong && " · check"}</span> : <span className="font-medium text-red-600 dark:text-red-400">no birthdate</span>)}
          </span>
        </li>
      ))}
    </ul>
  );
}
