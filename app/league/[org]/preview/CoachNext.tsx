// Coach At a Glance (D; Earl, Dec 8): each League team the person coaches gets its team page's "Next 10 days" (games,
// scrimmages, practices), as its own organization keeps them: a Thunder team its booked and own-gym practices too, another
// organization's team its own-gym practices, a solo team only its League games. Built on the server only for the teams
// the server found they coach (lib/my-league-teams), with RSVPs and attendance on each item (Dec 21).
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { seasonWord } from "@/lib/contexts";
import { db } from "@/lib/db";
import type { SessionUser } from "@/lib/auth/service";
import { isOrgSlug } from "@/lib/orgs";
import { seesWho } from "@/lib/org-admin";
import { canBookTeamPractices, upcomingForTeam } from "@/lib/practice/schedule";
import { myPlayers, rsvpsFor, takesAttendance } from "@/lib/event-attendance";
import { easternDate } from "@/lib/time";
import { scheduledGames } from "@/lib/scenic-games";
import { teamScrimmages } from "@/lib/scrimmages";
import { canChangeOwnPractices, ownPracticeLocations, ownPracticesOn, upcomingOwnPractices } from "@/lib/team-practices";
import { BookPracticesButton, BookPracticesPanel } from "../../../BookPractices";
import HowPracticesWork from "../../../HowPracticesWork";
import SubCard from "../../../SubCard";
import TeamPractices from "../../../TeamPractices";
import NextSevenDays from "../../../NextSevenDays";

// Parents (Earl, Dec 9: step 3 of the new site) get the same Next 10 days for their children's teams, without the Practices
// card (a Team Parent books from the team's page in the app).
export async function coachNext(
  user: SessionUser,
  coachIds: string[],
  parentIds: string[] = [],
): Promise<{ coach: Record<string, ReactNode>; parent: Record<string, ReactNode> }> {
  const scenicIds = [...new Set([...coachIds, ...parentIds])];
  if (!scenicIds.length) return { coach: {}, parent: {} };
  const now = new Date();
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
  // Speed (Earl, Dec 25: pages took 20–40 s): each team's Next 10 days streams in on its own, after the page shows.
  const gamesP = scheduledGames(db, scenicIds);
  gamesP.catch(() => {});
  const out: { coach: Record<string, ReactNode>; parent: Record<string, ReactNode> } = { coach: {}, parent: {} };
  for (const r of rows) {
    const coach = coachIds.includes(r.id);
    if (coach)
      out.coach[r.id] = (
        <Suspense fallback={<Loading />}>
          <TeamNext user={user} r={r} gamesP={gamesP} now={now} book />
        </Suspense>
      );
    if (parentIds.includes(r.id))
      out.parent[r.id] = (
        <Suspense fallback={<Loading />}>
          <TeamNext user={user} r={r} gamesP={gamesP} now={now} book={false} />
        </Suspense>
      );
  }
  return out;
}

const Loading = () => <p className="px-1 py-2 text-sm text-zinc-500">Loading the next 10 days…</p>;

// One team's Next 10 days (and, for its coach, its Practices card).
async function TeamNext({
  user,
  r,
  gamesP,
  now,
  book: withBook,
}: {
  user: SessionUser;
  r: { id: string; thunder: string | null; orgTeam: string | null; org: string | null };
  gamesP: ReturnType<typeof scheduledGames>;
  now: Date;
  book: boolean;
}) {
  const deps = { pool: db, now: () => now };
  const ref = r.thunder
    ? { org: "thunder", teamId: r.thunder }
    : r.orgTeam && r.org
      ? { org: r.org, teamId: r.orgTeam }
      : null;
  const [practices, own, scrims, games, [staffTakes, mine]] = await Promise.all([
    r.thunder ? upcomingForTeam(deps, r.thunder) : [],
    ref ? upcomingOwnPractices(deps, ref, 12) : [],
    ref ? teamScrimmages(deps, ref.org, [ref.teamId]).then((x) => x[ref.teamId] ?? []) : [],
    gamesP,
    // RSVPs and attendance on each item (Earl, Dec 21): its staff take attendance, a parent answers for their players;
    // the same rules as the team's page (checked on the server).
    ref ? Promise.all([takesAttendance(db, user, ref), myPlayers(db, user, ref)]) : Promise.resolve([false, []] as const),
  ]);
  const published = (games[r.id] ?? []).filter((g) => g.published);
  const [rsvps, book] = await Promise.all([
    ref
      ? rsvpsFor(
          db,
          ref,
          [
            ...practices.map((p) => ({ kind: "slot" as const, id: p.id })),
            ...own.map((p) => ({ kind: "own" as const, id: p.id })),
            ...published.map((g) => ({ kind: "game" as const, id: g.id })),
            ...scrims.map((x) => ({ kind: "scrimmage" as const, id: x.id })),
          ],
          mine.map((p) => p.player),
        )
      : {},
    withBook && ref && isOrgSlug(ref.org) ? practicesCard(user, ref, r.thunder, practices, own, deps) : null,
  ]);
  return (
    <>
      <NextSevenDays
        games={published}
        practices={practices}
        own={own}
        scrims={scrims}
        now={now}
        team={ref ?? { org: "scenic-city", teamId: r.id }}
        staff={staffTakes}
        mine={[...mine]}
        rsvps={rsvps}
      />
      {book && <div className="mt-3">{book}</div>}
    </>
  );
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
  const [canOwn, bookRole, who] = await Promise.all([
    canChangeOwnPractices(db, user, ref),
    thunderId ? canBookTeamPractices(db, user, thunderId) : false,
    seesWho(db, user, ref.org as Parameters<typeof seesWho>[2]),
  ]);
  const canBook = bookRole || canOwn;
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
          gyms={bookRole}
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
        canCancel={bookRole}
        locations={locations}
        today={today}
        who={who}
        empty={canBook ? "No practices yet. Tap the calendar to book one." : "No practices yet."}
        addHere={false}
      />
    </SubCard>
  );
}

// A coach's Season teams not in this League (Earl, Dec 24: a Spring-only coach gets the Coach view): each Thunder team's
// card on At a Glance, named by its Season, with its Next 10 days (booked and own-gym practices, scrimmages; RSVPs and
// attendance) and the Practices card, as a League team's, and a link to its team page. Built on the server only for the
// teams the server found they're staff on (mySeasonTeams).
export async function seasonGlance(user: SessionUser, teams: { id: string; name: string; gender: string; season: string }[]): Promise<ReactNode> {
  if (!teams.length) return null;
  const now = new Date();
  const cards = teams.map((t) => (
    <SubCard key={t.id} title={`${t.name} · ${seasonWord(t.season)}`} count={t.gender} open>
      <div className="space-y-3 px-4 pb-4">
        <Suspense fallback={<Loading />}>
          <SeasonTeamNext user={user} id={t.id} now={now} />
        </Suspense>
        <Link href={`/league/scenic-city/preview?as=thunder&manage=org-team-${t.id}`} className="inline-block text-sm font-semibold text-thunder-blue hover:underline dark:text-blue-400">
          Open the team page: roster, offers, uniforms →
        </Link>
      </div>
    </SubCard>
  ));
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-zinc-500">Your teams in other seasons</h2>
      {cards}
    </section>
  );
}

// A Season team's Next 10 days and Practices card, streamed in after the page shows.
async function SeasonTeamNext({ user, id, now }: { user: SessionUser; id: string; now: Date }) {
  const deps = { pool: db, now: () => now };
  const ref = { org: "thunder", teamId: id };
  const [practices, own, scrims, staffTakes, mine] = await Promise.all([
    upcomingForTeam(deps, id),
    upcomingOwnPractices(deps, ref, 12),
    teamScrimmages(deps, "thunder", [id]).then((x) => x[id] ?? []),
    takesAttendance(db, user, ref),
    myPlayers(db, user, ref),
  ]);
  const [rsvps, book] = await Promise.all([
    rsvpsFor(
      db,
      ref,
      [
        ...practices.map((p) => ({ kind: "slot" as const, id: p.id })),
        ...own.map((p) => ({ kind: "own" as const, id: p.id })),
        ...scrims.map((x) => ({ kind: "scrimmage" as const, id: x.id })),
      ],
      mine.map((p) => p.player),
    ),
    practicesCard(user, ref, id, practices, own, deps),
  ]);
  return (
    <>
      <NextSevenDays games={[]} practices={practices} own={own} scrims={scrims} now={now} team={ref} staff={staffTakes} mine={mine} rsvps={rsvps} />
      {book}
    </>
  );
}
