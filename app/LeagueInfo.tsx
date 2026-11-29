"use client";

// "🏆 League standings & schedule" on a team page: the whole League (every division, REC and COMP, each grade's standings
// and schedule, its gyms), opened right here (tap again to close), the same public view as the organization's page.
import { useState, useTransition } from "react";
import type { TeamLeague } from "@/lib/league-rules";
import { loadPublicProgram } from "./league/actions";
import LeagueGyms from "./LeagueGyms";
import { ProgramDivisions } from "./PublicProgramViews";
import SubCard from "./SubCard";

type Loaded = Awaited<ReturnType<typeof loadPublicProgram>>;
const pill =
  "inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:bg-zinc-900 dark:text-blue-400";

export default function LeagueInfo({ leagues }: { leagues: TeamLeague[] | undefined }) {
  const [open, setOpen] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const [busy, start] = useTransition();
  if (!leagues?.length) return null;
  const tap = (l: TeamLeague) => {
    if (open === l.id) return setOpen(null);
    setOpen(l.id);
    if (!loaded[l.id])
      start(async () => {
        const r = await loadPublicProgram(l.org, l.id);
        setLoaded((m) => ({ ...m, [l.id]: r }));
      });
  };
  const shown = leagues.find((l) => l.id === open);
  const data = shown ? loaded[shown.id] : undefined;
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {leagues.map((l) => (
          <button key={l.id} type="button" aria-expanded={open === l.id} onClick={() => tap(l)} className={pill}>
            🏆 {leagues.length > 1 ? l.name : "League"} standings &amp; schedule <span aria-hidden>{open === l.id ? "▴" : "▾"}</span>
          </button>
        ))}
      </div>
      {shown && (
        <div className="mt-2">
          {!data ? (
            <p className="text-sm text-zinc-500">{busy ? "Loading the League…" : ""}</p>
          ) : !data.ok ? (
            <p className="text-sm text-zinc-500">{data.message}</p>
          ) : (
            <div className="space-y-2">
              <ProgramDivisions org={shown.org} program={shown.id} groups={data.groups} schedule={data.schedule} today={data.today} soon={data.soon} follow={false} />
              {data.gyms && (
                <SubCard title="Gyms" count={data.gyms.length || undefined}>
                  <LeagueGyms gyms={data.gyms} />
                </SubCard>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
