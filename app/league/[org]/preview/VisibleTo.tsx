"use client";

import type { Who } from "@/lib/visible-users";
import { ViewAsButton } from "../../../ViewAsButton";

// For development: at the bottom of every card the preview shows, 👁 Visible to opens to say who sees the card and how
// (which role, and what the server checks). Only words: the server decides what each person gets.
// `next`: where 👁 View as lands (this page as that person sees it). The server sends an id only where View as is theirs to use.
export default function VisibleTo({
  lines,
  who = [],
  next,
}: {
  lines: string[];
  who?: Who[];
  next?: string;
}) {
  if (!lines.length && !who.length) return null;
  return (
    <details className="group/vis mt-3 rounded-xl border border-dashed border-amber-400 bg-amber-50 text-xs text-amber-900 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-200">
      <summary className="cursor-pointer list-none px-3 py-1.5 font-semibold [&::-webkit-details-marker]:hidden">
        👁 Visible to{" "}
        <span className="inline-block transition group-open/vis:rotate-90">
          ›
        </span>
      </summary>
      <ul className="list-disc space-y-1 px-3 pb-2 pl-7">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {who.length > 0 && (
        <div className="space-y-1.5 border-t border-dashed border-amber-300 px-3 py-2 dark:border-amber-500/40">
          <p className="font-bold">The people who see it now</p>
          {who.map((w) => (
            <div key={w.label}>
              <p className="font-semibold">
                {w.label} · {w.names.length}
              </p>
              <p className="flex flex-wrap gap-1">
                {w.names.length ? (
                  w.names.map((n, i) => (
                    <span
                      key={`${n.name}-${i}`}
                      className="inline-flex items-center gap-1 rounded-full bg-white py-0.5 pr-0.5 pl-2 ring-1 ring-amber-300 dark:bg-white/10 dark:ring-amber-500/40"
                    >
                      {n.name}
                      {n.id ? (
                        <ViewAsButton
                          coachId={n.id}
                          name={n.name}
                          next={next}
                        />
                      ) : (
                        <span className="pr-1.5" />
                      )}
                    </span>
                  ))
                ) : (
                  <span className="italic opacity-70">nobody</span>
                )}
              </p>
            </div>
          ))}
        </div>
      )}
    </details>
  );
}

const EVERYONE = [
  "Everyone, logged in or not (the League's public page): no check.",
];

// Who sees each section of the preview, and how.
export const VISIBLE: Record<string, string[]> = {
  "org-fee-payments": [
    "Thunder's Owners: every Spring team fee payment, and Refund… (the card fees and 10% admin fee are kept).",
    "Admins and Directors with Rosters (the Teams area): the same lists; Cash, Check and Waive on a payment due. No Refund.",
    "Shown while any payment is due or made. Each part is checked again on the server.",
  ],
  mine: [
    "Everyone: the teams this browser follows (★), or a logged-in person's own teams (coach or parent).",
    "Viewing as someone: only their teams, never this browser's follows.",
  ],
  live: EVERYONE,
  games: EVERYONE,
  results: EVERYONE,
  glance: EVERYONE,
  power: EVERYONE,
  close: EVERYONE,
  clubs: EVERYONE,
  watch: EVERYONE,
  comp: EVERYONE,
  rec: EVERYONE,
  unbeaten: EVERYONE,
  bSched: EVERYONE,
  bStand: EVERYONE,
  gSched: EVERYONE,
  gStand: EVERYONE,
  teams: [
    "Scenic City's Owners and Admins, with See it as on Owner or Admin.",
    "The server sends it only to them (the preview page itself is for Scenic City Admins and CourtCaptain Admins for now).",
  ],
  gameDays: [
    "Scenic City's Owners and Admins (every League game), with See it as on Owner or Admin.",
    "A hosting site's Owners and Admins: their own gyms' Game Days in their own organization's app (their Admin in See it as opens it ↗).",
    "Officials' pay inside: the same people. Correct scores: hidden while viewing as someone.",
  ],
  reports: [
    "🦓 Officiating Report: Earl only while its data is checked (checked on the server).",
    "📋 Game Day Report: the League's Owners, Admins and Directors with Programs, from the latest Game Day's first tip-off for 7 days; not while viewing as someone.",
  ],
  programs: [
    "Scenic City's Owners and Admins (checked on the server), with See it as on Owner or Admin.",
    "Its Scheduler parts: only those with the Scheduling area.",
  ],
  facilities: [
    "Scenic City staff with the Facilities area (checked on the server), with See it as on Owner or Admin.",
    "Inside: its own gyms when it hosts; CourtSync parts (hosting organizations, officials groups, documents) each for who may see them.",
  ],
  scheduler: [
    "Scenic City's Owners and Admins and Directors with Scheduling (checked on the server, and again by the Scheduler).",
    "Changes: Schedulers only (others see it view only); never while viewing as someone.",
    "The header's 🛠 Game Scheduler (opens Scheduler View): with See it as on Owner or Admin.",
  ],
  jobAids: [
    "Anyone logged in: the Job Aids for their own roles in this organization (read on the server for the person logged in, or the one viewed).",
    "All roles: every role they hold; Owners and Admins: every role's.",
  ],
  manageTeams: [
    "Scenic City's Owners and Admins and Directors with Teams (checked on the server), with See it as on Owner or Admin.",
    "Every team registered in its events, with their warnings.",
  ],
  members: [
    "Scenic City's Owners and Admins: Staff (with people asking to join), Coaches, Officials (checked on the server), with See it as on Owner or Admin.",
    "Directors with Teams or Programs: Coaches (👁 View as each coach: Owners and Admins only); those who manage officials: Officials.",
  ],
  news: [
    "Anyone logged in: the releases for their own roles here (read on the server).",
    "Opening it marks them seen, not while viewing as someone.",
  ],
  support: [
    "Anyone logged in: questions, how to and chats for their roles here (read on the server when opened); those who answer also see the inbox.",
  ],
  financials: [
    "Scenic City's Owners only: checked on the server, and again when the numbers are read.",
    "Admins and everyone else never get it.",
  ],
};

export function glanceVisible(role: string): string[] {
  if (role === "owner")
    return [
      "Owners: the League summary (past due, metrics, schedule analysis).",
      "Checked on the server: an Owner of Scenic City (See it as on Owner).",
    ];
  if (role === "admin")
    return [
      "Admins: the League summary (metrics, schedule analysis; past due is for Owners only).",
      "A hosting site's Owner or Admin: their organization picked in See it as shows its own 🏟️ Game Days instead.",
    ];
  if (role === "director")
    return [
      "Directors of the League (not its Owner or Admin): the schedule analysis with Scheduling; the menu's Manage cards of their areas.",
      "Checked on the server: each card's area (Owner covers Admin and Director, so only the highest role shows).",
    ];
  if (role === "parent")
    return [
      "Parents: their children's teams.",
      "A parent is known by a verified email whose cell matches their child's registration (checked on the server).",
    ];
  return [
    "Coaches: the teams they're on staff of (head coach, assistant, team manager), with Next 10 days.",
    "Their teams are read from the team's staff on the server.",
  ];
}

export const TEAM_VISIBLE = [
  "Everyone: the team's record, schedule, results, roster names and staff names.",
  "Staff phone and email: the League's Owners and Admins, the team's coaches and its parents (checked on the server).",
  "View as: the League's Owners and Admins (not while viewing as someone).",
  "Player info (full name, grade, birthdate): the League's Owners and Admins and the team's coaches.",
  "Parents' contacts: the team's coaches and Thunder's Owners and Admins; parents' View as for Thunder's Owners and Admins.",
];
