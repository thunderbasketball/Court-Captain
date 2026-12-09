// Coach At a Glance (D; Earl, Dec 8): each League team the person coaches gets its team page's "Next 10 days" (games,
// scrimmages, practices), as its own organization keeps them: a Thunder team its booked and own-gym practices too, another
// organization's team its own-gym practices, a solo team only its League games. Built on the server only for the teams
// the server found they coach (lib/my-league-teams); attendance stays on the team's page in the app.
import type { ReactNode } from "react";
import { db } from "@/lib/db";
import { upcomingForTeam } from "@/lib/practice/schedule";
import { scheduledGames } from "@/lib/scenic-games";
import { teamScrimmages } from "@/lib/scrimmages";
import { upcomingOwnPractices } from "@/lib/team-practices";
import NextSevenDays from "../../../NextSevenDays";

export async function coachNext(
  scenicIds: string[],
): Promise<Record<string, ReactNode>> {
  if (!scenicIds.length) return {};
  const now = new Date();
  const deps = { pool: db, now: () => now };
  const { rows } = await db.query<{
    id: string;
    thunder: string | null;
    orgTeam: string | null;
    org: string | null;
  }>(
    `select t.id::text, t.thunder_team_id::text as thunder, t.org_team_id::text as "orgTeam", ot.org
       from scenic_teams t left join org_teams ot on ot.id = t.org_team_id
      where t.id = any($1::bigint[])`,
    [scenicIds],
  );
  const games = await scheduledGames(db, scenicIds);
  const out: Record<string, ReactNode> = {};
  await Promise.all(
    rows.map(async (r) => {
      const ref = r.thunder
        ? { org: "thunder", teamId: r.thunder }
        : r.orgTeam && r.org
          ? { org: r.org, teamId: r.orgTeam }
          : null;
      const [practices, own, scrims] = await Promise.all([
        r.thunder ? upcomingForTeam(deps, r.thunder) : [],
        ref ? upcomingOwnPractices(deps, ref, 12) : [],
        ref
          ? teamScrimmages(deps, ref.org, [ref.teamId]).then(
              (x) => x[ref.teamId] ?? [],
            )
          : [],
      ]);
      out[r.id] = (
        <NextSevenDays
          games={(games[r.id] ?? []).filter((g) => g.published)}
          practices={practices}
          own={own}
          scrims={scrims}
          now={now}
          team={ref ?? { org: "scenic-city", teamId: r.id }}
          staff={false}
          mine={[]}
          rsvps={{}}
        />
      );
    }),
  );
  return out;
}
