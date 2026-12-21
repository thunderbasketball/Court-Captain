"use client";

import type { TeamPart } from "@/lib/team-parts";
import { createContext, useContext, useEffect, type ReactNode } from "react";

// The League parts of a team in the new site's Coach view (Earl, Dec 21: its cards already show the schedule, roster
// and staff): MUST BE ENTERED, Current Registrations (dates, a 2nd game, invoices, schedule requests, sit-outs) and
// League rosters, each in its place on the team's page. Every team page on screen (not as the Public) asks for its
// team's; the page (ArenaLayout) puts them all in the address (?tools=<id>,<id>) and the server builds them, only for
// whoever may open that team's page (lib/scenic-team-page), else nothing.
export type TeamParts = {
  musts: ReactNode | null;
  registrations: { title: string; count: number; node: ReactNode } | null;
  leagueRosters: { count: number; node: ReactNode } | null;
  rosterChanges: ReactNode | null; // roster changes waiting for the League's approval
  tools?: ReactNode; // its tools row's buttons (only those its team page has), built on the server
};
export type TeamToolsState = {
  want: (id: string) => () => void; // ask for a team's parts; the return stops asking
  parts: Record<string, TeamParts | null> | null; // what the server built (null: on their way)
  // ⚙️ Manage a team's Staff or Roster (Earl, Dec 21): "<id>:staff" or "<id>:roster" open (one at a time), its card
  // (the team's own page's, built on the server once open; null: on its way).
  edit: string | null;
  setEdit: (k: string | null) => void;
  editNode: ReactNode | null;
};
export const TeamToolsContext = createContext<TeamToolsState | null>(null);

// A team's parts: undefined while on their way (or not asked), null when this person gets none.
export function useTeamParts(
  id: string,
  on: boolean,
): TeamParts | null | undefined {
  const s = useContext(TeamToolsContext);
  const want = s?.want;
  useEffect(() => {
    if (!on || !want) return;
    return want(id);
  }, [id, on, want]);
  if (!on || !s?.parts || !(id in s.parts)) return undefined;
  return s.parts[id];
}

// ⚙️ on a team's Staff or Roster title (top right): opens that card from the team's own page in place, to manage it.
// Only for its staff (`on`: the team's League parts came back, so the server let them open its page).
export function ManageGear({
  id,
  part,
  on,
}: {
  id: string;
  part: TeamPart;
  on: boolean;
}) {
  const s = useContext(TeamToolsContext);
  if (!s || !on) return null;
  const k = `${id}:${part}`;
  const open = s.edit === k;
  return (
    <button
      type="button"
      aria-label={`Manage ${part === "staff" ? "staff" : "roster"}`}
      title={`Manage ${part === "staff" ? "staff" : "roster"}`}
      aria-pressed={open}
      onClick={() => s.setEdit(open ? null : k)}
      className={`grid size-8 place-items-center rounded-full text-base ring-1 ring-zinc-950/10 transition dark:ring-white/15 ${open ? "bg-zinc-900 text-white dark:bg-white dark:text-black" : "bg-white hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800"}`}
    >
      ⚙️
    </button>
  );
}

// The open ⚙️ card for this team's part, if it is the one open (else null).
export function ManagePanel({ id, part }: { id: string; part: TeamPart }) {
  const s = useContext(TeamToolsContext);
  if (!s || s.edit !== `${id}:${part}`) return null;
  return (
    <div className="mb-3 rounded-2xl bg-white p-2 ring-2 ring-amber-300 dark:bg-zinc-950">
      {s.editNode ?? <p className="p-2 text-sm text-zinc-500">Loading…</p>}
    </div>
  );
}

// A card that opens in place (closed at first), its count on the title line.
export function PartCard({
  title,
  count,
  open = false,
  children,
}: {
  title: string;
  count?: number;
  open?: boolean; // open at first
  children: ReactNode;
}) {
  return (
    <details
      open={open}
      className="group rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="text-base font-black tracking-tight">
          {title}
          {count != null && (
            <span className="ml-1.5 text-sm font-medium text-zinc-500">
              {count}
            </span>
          )}
        </span>
        <span
          aria-hidden
          className="shrink-0 text-zinc-400 transition group-open:rotate-90"
        >
          ›
        </span>
      </summary>
      <div className="border-t border-zinc-100 px-3 py-3 dark:border-white/5">
        {children}
      </div>
    </details>
  );
}

// 🧰 A team's tools (Earl, Dec 21: the rest of the old team page), for its staff: each button opens that part of the
// team's own page right under the row (as ⚙️ does; RSVPs and attendance are on Next 10 days' items), tapped again to close. What isn't set up for the team says so.
const TOOLS: { part: TeamPart; label: string }[] = [
  { part: "practices", label: "🏀 Practices" },
  { part: "uniforms", label: "👕 Uniforms" },
  { part: "playbook", label: "📘 Playbook" },
  { part: "logo", label: "🖼️ Logo" },
  { part: "register", label: "📝 Register" },
  { part: "team", label: "✏️ Edit team" },
];
// The row for one team (its staff): its buttons come from the server with its parts (`tools`: only those its team page
// has; Earl, Dec 21), the open one's card under them.
const ToolsId = createContext<{ id: string; withNext: boolean } | null>(null);
// `withNext` (a team opened outside a Coach's At a Glance; Earl, Dec 21): its Next 10 days, with RSVPs and attendance,
// above the buttons, in place of Next game.
export function TeamToolsRow({
  id,
  on,
  withNext = false,
}: {
  id: string;
  on: boolean;
  withNext?: boolean;
}) {
  const s = useContext(TeamToolsContext);
  const row = s?.parts?.[id]?.tools;
  if (!s || !on || !row) return null;
  const openPart = TOOLS.find((t) => s.edit === `${id}:${t.part}`)?.part;
  return (
    <ToolsId.Provider value={{ id, withNext }}>
      <section className="space-y-2 empty:hidden">
        {row}
        {openPart && <ManagePanel id={id} part={openPart} />}
      </section>
    </ToolsId.Provider>
  );
}

// The buttons (drawn by the team's page on the server with `only="tools"`): `has`, the parts this team has.
export function TeamToolsButtons({
  has,
  next,
}: {
  has: readonly TeamPart[];
  next: ReactNode;
}) {
  const s = useContext(TeamToolsContext);
  const scope = useContext(ToolsId);
  if (!s || !scope) return null;
  const { id } = scope;
  const list = TOOLS.filter((t) => has.includes(t.part));
  return (
    <>
      {scope.withNext && next && <div className="text-sm">{next}</div>}
      {list.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {list.map((t) => {
            const k = `${id}:${t.part}`;
            const open = s.edit === k;
            return (
              <button
                key={t.part}
                type="button"
                aria-pressed={open}
                onClick={() => s.setEdit(open ? null : k)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition ${open ? "bg-zinc-900 text-white ring-zinc-900 dark:bg-white dark:text-black" : "bg-white text-zinc-800 ring-zinc-950/10 hover:bg-zinc-100 dark:bg-zinc-900 dark:text-white dark:ring-white/15 dark:hover:bg-zinc-800"}`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
