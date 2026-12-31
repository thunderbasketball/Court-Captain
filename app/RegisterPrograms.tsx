import type { ReactNode } from "react";
import type { OrgProgram } from "@/lib/org-leagues";
import { LastRegisterAll, RegisterAllButton } from "./leagues/LeagueButtons";
import SubCard from "./SubCard";
import { easternDate } from "@/lib/time";

const day = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// Inside Home's Register Teams card (Thunder and every organization): a card for each organization offering
// registrations (Scenic City Basketball for now), holding its events whose registration hasn't closed: open ones with
// how many of this organization's teams are in each and Register ALL unregistered (ALL Season), with the last Register
// ALL and its Undo; future ones greyed out with the day registration opens. (Past events: later.)
export default function RegisterPrograms({
  org,
  progs,
  preselect,
  createSeason,
}: {
  org: string;
  progs: { league: string; leagueName: string; programs: OrgProgram[] };
  preselect?: string; // One team: the team picked on the form, checked at first
  createSeason?: (seasonId: string, season: string) => ReactNode; // + Create teams on each Season's card (its staff)
}) {
  // A card per Season (Earl, Dec 31): + Create teams on top, then its events, each with Register teams. A Season they
  // have no teams in says so, with a note to make them first; its events show greyed, nothing to register. An event
  // all their teams are already in isn't listed.
  const seasons: { id: string | null; name: string; events: OrgProgram[] }[] = [];
  for (const p of progs.programs) {
    const name = p.season ?? "Other";
    const s = seasons.find((x) => x.name === name);
    if (s) s.events.push(p);
    else seasons.push({ id: p.seasonId, name, events: [p] });
  }
  const open = progs.programs.filter((p) => p.status === "open" && p.unregistered > 0).length;
  return (
    <SubCard title={progs.leagueName} count={open ? `${open} open` : undefined} open>
      <div className="space-y-2">
        {seasons.map((s) => {
          const teams = Math.max(0, ...s.events.map((p) => p.registered + p.unregistered));
          const toDo = s.events.filter((p) => p.unregistered > 0);
          const first = s.name.split(" ")[0];
          return (
            <SubCard
              key={s.name}
              title={s.name}
              count={teams ? (toDo.length ? `${toDo.length} to register` : "all registered") : `no ${first} teams yet`}
              open={teams > 0 && toDo.some((p) => p.status === "open")}
            >
              {teams === 0 && (
                <p className="mx-4 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-100 dark:ring-amber-800">
                  To register for these, first create your {s.name} teams, or advance your current teams to {s.name}.
                </p>
              )}
              {s.id && createSeason?.(s.id, s.name)}
              {teams > 0 && toDo.length === 0 ? (
                <p className="px-4 py-3 text-sm text-zinc-500">Your teams are registered in every {s.name} event.</p>
              ) : (
                <ul className="divide-y divide-zinc-100 px-4 dark:divide-white/5">
                  {(teams ? toDo : s.events).map((p) => (
                    <ProgramLine key={p.id} p={p} org={org} preselect={preselect} dim={teams === 0} />
                  ))}
                </ul>
              )}
            </SubCard>
          );
        })}
      </div>
    </SubCard>
  );
}

// One event: its name and kind, dates, fee, and how many of their teams are in it with Register ALL (or the day it opens).
// `dim`: a Season they have no teams in yet (shown; nothing to register).
// Register teams (Earl, Dec 31: not Register ALL): pick the teams to register, none checked at first.
function ProgramLine({
  p,
  org,
  preselect,
  dim = false,
}: {
  p: OrgProgram;
  org: string;
  preselect?: string;
  dim?: boolean;
}) {
  const later = p.status !== "open";
  return (
    <li className={`flex items-center justify-between gap-3 py-2 ${later || dim ? "opacity-50" : ""}`}>
      <div className="min-w-0 text-sm">
        <p className="font-semibold">
          {p.name} <span className="font-normal text-zinc-500">· {p.kind}</span>
        </p>
        <p className="text-xs text-zinc-500">
          {day(p.startsOn)}–{day(p.endsOn)}
          {p.feeCents !== null && ` · $${(p.feeCents / 100).toFixed(0)}`}
          {later
            ? ` · opens ${day(p.regOpens)}`
            : dim
              ? ` · registration until ${day(p.regCloses)}`
              : ` · ${p.registered}/${p.registered + p.unregistered} registered · until ${day(p.regCloses)}`}
        </p>
        {/* Undo only before the program starts (Earl, Dec 27). */}
        {p.lastBatch && <LastRegisterAll batch={p.lastBatch} program={p.name} canUndo={!later && p.startsOn > easternDate(new Date())} />}
      </div>
      {!later && !dim && p.unregistered > 0 && (
        <RegisterAllButton org={org} programId={p.id} program={p.name} count={p.unregistered} compact pick preselect={preselect} />
      )}
    </li>
  );
}
