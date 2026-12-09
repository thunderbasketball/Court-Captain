// Coach At a Glance (D; Earl, Dec 8): each League team the person coaches gets its team page's "Next 10 days" (games,
// scrimmages, practices), as its own organization keeps them: a Thunder team its booked and own-gym practices too, another
// organization's team its own-gym practices, a solo team only its League games. Built on the server only for the teams
// the server found they coach (lib/my-league-teams); attendance stays on the team's page in the app.
import type { ReactNode } from "react";
import { db } from "@/lib/db";
import type { SessionUser } from "@/lib/auth/service";
import { isOrgSlug } from "@/lib/orgs";
import { seesWho } from "@/lib/org-admin";
import { teamGymChoices, upcomingForTeam } from "@/lib/practice/schedule";
import { easternDate } from "@/lib/time";
import { scheduledGames } from "@/lib/scenic-games";
import { teamScrimmages } from "@/lib/scrimmages";
import { canChangeOwnPractices, ownPracticeLocations, ownPracticesOn, upcomingOwnPractices } from "@/lib/team-practices";
import { BookPracticesButton, BookPracticesPanel } from "../../../BookPractices";
import HowPracticesWork from "../../../HowPracticesWork";
import SubCard from "../../../SubCard";
import TeamPractices from "../../../TeamPractices";
import NextSevenDays from "../../../NextSevenDays";

export async function coachNext(
  user: SessionUser,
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
      const book = ref && isOrgSlug(ref.org) ? await practicesCard(user, ref, r.thunder, practices, own, deps) : null;
      out[r.id] = (
        <>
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
        {book && <div className="mt-3">{book}</div>}
        </>
      );
    }),
  );
  return out;
}

// The coach's Practices card (Earl, Dec 9: book practices from the new site), the same as on the team's page: its coming
// practices, 📅 Book practices (its gyms' open times; Own gym) and remove. Who may book, add or remove is checked on the
// server here and again by each action; a Team Parent sees the practices only. None when its organization has no practices.
async function practicesCard(
  user: SessionUser,
  ref: { org: string; teamId: string },
  thunderId: string | null,
  booked: Awaited<ReturnType<typeof upcomingForTeam>>,
  own: Awaited<ReturnType<typeof upcomingOwnPractices>>,
  deps: { pool: typeof db; now: () => Date },
): Promise<ReactNode> {
  if (!(await ownPracticesOn(db, ref.org))) return null;
  const [canOwn, choices, who] = await Promise.all([
    canChangeOwnPractices(db, user, ref),
    thunderId ? teamGymChoices(deps, user, thunderId) : null,
    seesWho(db, user, ref.org as Parameters<typeof seesWho>[2]),
  ]);
  const canBook = !!choices?.canBookRole || canOwn;
  const locations = canOwn ? await ownPracticeLocations(deps, ref) : [];
  const today = easternDate(deps.now());
  return (
    <SubCard
      title="📅 Practices"
      count={booked.length + own.length}
      action={canBook ? <BookPracticesButton teamId={ref.teamId} /> : undefined}
    >
      <div className="px-4 pb-3">
        <HowPracticesWork gyms={!!thunderId} own={canOwn} />
      </div>
      {canBook && (
        <BookPracticesPanel
          org={ref.org}
          teamId={ref.teamId}
          choices={choices}
          own={canOwn ? { locations, today } : null}
          scheduleHref={null}
        />
      )}
      <TeamPractices
        org={ref.org}
        teamId={ref.teamId}
        booked={booked}
        own={own}
        canChange={canOwn}
        canCancel={!!choices?.canBookRole}
        locations={locations}
        today={today}
        who={who}
        empty={canBook ? "No practices yet. Tap the calendar to book one." : "No practices yet."}
        addHere={false}
      />
    </SubCard>
  );
}
