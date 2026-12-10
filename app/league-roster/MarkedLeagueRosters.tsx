import { Suspense } from "react";
import type { LeagueRoster } from "@/lib/roster-snapshot";
import { DoubleChip } from "../TeamDoubles";
import LeagueRosterCards from "./LeagueRosterCards";

// A team page's League rosters, each player on two rosters against the rules marked INELIGIBLE. `org` and `id`: the team's
// page (as app/TeamDoubles.tsx); `teamId`: its League team.
export default function MarkedLeagueRosters({ rosters, teamId, who, org, id }: { rosters: LeagueRoster[]; teamId: string; who: boolean; org: string; id: string }) {
  const marks = Object.fromEntries(
    rosters.flatMap((r) =>
      r.players
        .filter((p) => !p.removedBy)
        .map((p) => [
          p.id,
          <Suspense key={p.id} fallback={null}>
            <DoubleChip org={org} id={id} name={`${p.first} ${p.last}`} />
          </Suspense>,
        ]),
    ),
  );
  return <LeagueRosterCards rosters={rosters} teamId={teamId} who={who} marks={marks} />;
}
