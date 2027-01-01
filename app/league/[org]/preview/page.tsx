import { isTeamPart, type TeamOnly, type TeamPart } from "@/lib/team-parts";
import { publicAbout } from "@/lib/public-about";
import { Suspense, type ReactNode } from "react";
import { OrgHeaderTools } from "../../../AppHeader";
import AppPopups from "../../../AppPopups";
import FamilyPlayers from "../../../family/FamilyPlayers";
import { familyOf } from "@/lib/families";
import {
  LeagueTeamView,
  leagueTeamParts,
} from "../../../org/scenic-city/teams/[id]/view";
import { ThunderTeamView } from "../../../org/thunder/teams/[id]/view";
import { OrgTeamView } from "../../../org/[slug]/teams/[id]/view";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth/server";
import { AREAS, isOrgAdmin, isOrgOwner, orgHasArea } from "@/lib/org-admin";
import { mayPreview } from "./access";
import OfficialsCard from "@/app/officials/OfficialsCard";
import GroupWeeksCard from "@/app/officiating/GroupWeeksCard";
import MySeasonCard from "@/app/officiating/MySeasonCard";
import MyFamilyCard from "@/app/family/MyFamilyCard";
import { hasFamilyPlayers } from "@/lib/family-players";
import OfficialConflicts from "@/app/officiating/OfficialConflicts";
import { CollapseCard } from "@/app/ui";
import MyOfficiatingCard from "@/app/officiating/MyOfficiatingCard";
import MyAvailabilityCard from "@/app/officiating/MyAvailabilityCard";
import { stopActing } from "../../../act-as/actions";
import { listOrgs, orgInfo } from "@/lib/org-registry";
import { isPlatformAdmin } from "@/lib/platform";
import { featureGroup, groupByFeatures } from "@/lib/org-groups";
import { currentContexts } from "@/lib/contexts-server";
import { recruitingOn } from "@/lib/officials";
import { publicLeague, publicLeagues } from "@/lib/public-league";
import { easternDate, localParts, zonedTime } from "@/lib/time";
import GameDayView from "./GameDayView";
import OwnerGlance from "./OwnerGlance";
import OrgPublic from "./OrgPublic";
import { coachNext, seasonGlance } from "./CoachNext";
import GameDaysCard from "../../../GameDaysCard";
import ProgramsCard from "../../../ProgramsCard";
import {
  LeagueMembers,
  homeCardList,
  homeRoles,
  reportParts,
} from "../../../OrgHome";
import { isOrgSlug } from "@/lib/orgs";
import SubCard from "../../../SubCard";
import { ScenicTeamsContent } from "../../../org/scenic-city/teams/content";
import WhatsNew from "../../../support/WhatsNew";
import { supportFor } from "@/lib/support-audience";
import { newsFor } from "@/lib/whats-new-seen";
import { managesOfficials, schedulesOfficials } from "@/lib/officials";
import { SchedulerContent } from "../../../org/scenic-city/scheduler/content";
import FinancialsCard from "../../../FinancialsCard";
import CourtSyncCard, { anyCourtSync } from "../../../hosting/CourtSyncCard";
import { OrgFacilitiesContent } from "../../../org/[slug]/facilities/content";
import { seesHostDocuments } from "@/lib/host-documents";
import { gymsWithoutOfficials, officiatingRequests } from "@/lib/officiating";
import { scoreGames } from "@/lib/scores";
import { staffStanding, type Standing } from "@/lib/preview-standing";
import { forViewer, orgCardVisibility, previewVisibility, rolesHeld, type Who } from "@/lib/visible-users";
import { programRules, type LeagueRules } from "@/lib/league-rules";
import { pickDays, teamCards } from "./parts";
import type { ViewAsGroup, ViewAsSeason } from "./ArenaLayout";
import { COACHES_SQL } from "@/lib/coach-checkin";
import { gradeRange } from "@/lib/scenic-teams";
import type { StripTeam } from "./MyTeamsStrip";
import { RoleMineProvider, type ViewRole } from "./mine";
import {
  myLeagueTeamsByRole,
  mySeasonTeams,
  orgLeagueTeams,
  teamOrgs,
} from "@/lib/my-league-teams";
import { hasFeature } from "@/lib/features";
import { openPrograms } from "@/lib/team-signup";
import { setupView } from "@/lib/org-setup";

// Each League team's club name (its organization's, else its partner's), for preview D's Clubs.
async function clubNames(programId: string): Promise<Record<string, string>> {
  const r = await db.query<{ id: string; club: string | null }>(
    `select t.id::text, coalesce(og.name, p.name) as club
       from scenic_registrations r
       join scenic_teams t on t.id = r.team_id
       left join partners p on p.id = t.partner_id
       left join organizations og on og.slug = p.org_slug
      where r.program_id = $1 and r.removed_by is null`,
    [programId],
  );
  return Object.fromEntries(
    r.rows.filter((x) => x.club).map((x) => [x.id, x.club!]),
  );
}

export const metadata: Metadata = {
  title: "League page preview",
  robots: { index: false, follow: false },
};

// League page preview D (Earl, Dec 7; A–C removed Dec 8): how the public League page could look, on the real data. Only
// Scenic City's Owners and Admins (and CourtCaptain staff) see it, checked here on the server; the public page
// (/league/scenic-city) is unchanged. ?l= picks an event; ?v= is ignored (old links still open).
export default function PreviewPage({
  params,
  searchParams,
}: PageProps<"/league/[org]/preview">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 lg:max-w-5xl">
      <Suspense
        fallback={<p className="text-center text-zinc-500">Loading…</p>}
      >
        <Preview params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Preview({
  params,
  searchParams,
}: {
  params: PageProps<"/league/[org]/preview">["params"];
  searchParams: PageProps<"/league/[org]/preview">["searchParams"];
}) {
  const { org: asked } = await params;
  // Any other organization's address (Earl, Dec 9: one view for every organization): the League's page as that
  // organization (?as=; its teams play in the League), keeping the event picked.
  if (asked !== "scenic-city") {
    if (!isOrgSlug(asked) || !(await orgInfo(db, asked))) notFound();
    const l = (await searchParams).l;
    redirect(
      `/league/scenic-city/preview?as=${encodeURIComponent(asked)}${typeof l === "string" ? `&l=${encodeURIComponent(l)}` : ""}`,
    );
  }
  const org = asked;
  const user = await currentUser();
  // Logged out (Earl, Dec 9): the preview as the public sees it. Logged in: Scenic City's Owners and Admins and
  // CourtCaptain staff only (anyone else: Not found).
  // Logged in but not someone the preview is for (Earl, Dec 9: an organization's link shows its public view to anyone
  // else): the public view, as if logged out.
  const may = user ? await mayPreview(user, org) : false;
  const o = await orgInfo(db, org);
  if (!o) notFound();
  const sp = await searchParams;
  const now = new Date();
  // Preview only: ?at=2026-12-12T10:30 shows the page as at that Eastern time (to see Live Game Day before Saturday).
  const at =
    typeof sp.at === "string"
      ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(sp.at)
      : null;
  const today = at ? at[1] : easternDate(now);
  const nowMin = at
    ? Number(at[2]) * 60 + Number(at[3])
    : localParts(now).hour * 60 + localParts(now).minute;
  const leagues = await publicLeagues(db, now);
  // Events: every League whose registration opened and that ended no more than 30 days ago (each at its own stage). D
  // shows the one picked (?l=), else the first not ended; the menus list the others.
  const active = leagues.filter((l) => l.endsOn >= today);
  const current = leagues.find((l) => l.id === sp.l) ?? active[0] ?? leagues[0];
  const league = current ? await publicLeague(db, now, current.id) : null;
  // Came from an organization's public view by 🏆 League view (?from=): ← Back to it at the top (Earl, Dec 9).
  const fromOrg =
    typeof sp.from === "string" && isOrgSlug(sp.from) && sp.from !== org
      ? await orgInfo(db, sp.from)
      : null;
  const cameFrom = fromOrg ? { slug: fromOrg.slug, name: fromOrg.name } : null;
  if (!user || !may) {
    // The organization whose link it is (?as=, any organization): its logo and name head the public view.
    const pub =
      (typeof sp.as === "string" && isOrgSlug(sp.as) && sp.as !== org
        ? await orgInfo(db, sp.as)
        : null) ?? o;
    return !league ? (
      <p className="text-sm text-zinc-500">No League right now.</p>
    ) : (
      <RoleMineProvider
        org={org}
        roles={["public"]}
        byRole={{ coach: [], parent: [] }}
        club={
          pub.slug !== org
            ? await orgLeagueTeams(db, pub.slug, league.id)
            : undefined
        }
      >
        <GameDayView
          org={org}
          league={league}
          today={today}
          nowMin={nowMin}
          firstAt={publicFirstAt(league, today, !!at)}
          logo={league.logo}
          strip={stripTeams(league, today)}
          clubs={await clubNames(league.id)}
          // The League's own buttons (Earl, Dec 9): not on another organization's public view.
          register={pub.slug === org && (await registerOpen(org))}
          officials={
            pub.slug === org && (await recruitingOn(db, org)).length > 0
          }
          events={leagues.map((l) => ({
            id: l.id,
            name: l.name,
            stage: stageOf(l, today),
          }))}
          eventHref={`/league/${org}/preview?l=`}
          rules={await leagueRules(league.id, league.name)}
          viewing={pub.slug}
          orgPublic={pub.slug !== org ? <OrgPublicCard org={pub.slug} /> : null}
          about={await publicAbout(db, pub.slug, new Date())}
          cameFrom={pub.slug === org ? cameFrom : null}
          orgName={pub.name}
          orgLogo={pub.logo}
          orgColor={pub.color ?? null}
        />
      </RoleMineProvider>
    );
  }
  // D: ?as= is the organization picked under ☰ My orgs (one they hold a role in; checked here); See it as lists the
  // roles they hold in it (Owner, Admin or Director: only the highest; Coach, Parent), plus Public.
  // Their League teams (as a coach or parent) and those teams' organizations: in My orgs, and where they land.
  const leagueRoles = await myLeagueTeamsByRole(
    db,
    user.coachId,
    org,
    now,
    true,
  );
  const [homeOf, seasonTeams] = await Promise.all([
    teamOrgs(db, [...leagueRoles.coach, ...leagueRoles.parent]),
    mySeasonTeams(db, user.coachId, now),
  ]);
  // Their Thunder teams in a Season count too (Earl, Dec 24: a Spring-only coach lands on Thunder, as its Coach).
  const ofTeams = [...new Set([...Object.values(homeOf), ...(seasonTeams.length ? ["thunder"] : [])])].sort();
  const [orgs, officials, platformStaff] = await Promise.all([
    myOrgs(user, ofTeams),
    officiatingOf(user.coachId),
    user.actingBy ? false : isPlatformAdmin(db, user.coachId),
  ]);
  // CourtCaptain staff (Earl, Dec 31): View as org lists every organization, each opened as its Owner (staff hold Owner
  // everywhere; checked again where it's opened).
  const allOrgs = platformStaff ? await viewAsOrgs() : null;
  // CourtCaptain staff (Earl, Jan 1): View as coach on the League's row, every coach by grade, then team.
  const coachTree = platformStaff && league ? await viewAsCoaches(org) : null;
  // View as official (Earl, Jan 1): on each officials group's row, its officials by level.
  const officialTrees = platformStaff ? await viewAsOfficials() : null;
  // View as coach and View as parent on Thunder's row (Earl, Jan 1): its teams by grade, each team's staff or parents.
  const thunderTrees = platformStaff ? await viewAsThunder() : null;
  const view = await viewRoles(
    user.coachId,
    org,
    o.name,
    now,
    !!user.actingBy,
    typeof sp.as === "string" ? sp.as : null,
    allOrgs ? [...orgs, ...allOrgs.filter((a) => !orgs.some((o) => o.slug === a.slug))] : orgs,
    leagueRoles,
    ofTeams,
    officials,
    seasonTeams.some((t) => t.as === "Coach"),
  );
  // A coach's Season teams that aren't this League's teams of theirs (Earl, Dec 24): their own cards on At a Glance.
  const seasonCoach = seasonTeams.filter((t) => t.as === "Coach" && !(t.leagueTeam && view.byRole.coach.includes(t.leagueTeam)));
  const atLeague = view.viewing.slug === org;
  // Another organization picked (Earl, Dec 9): its logo and name head the page.
  const shown = (!atLeague && (await orgInfo(db, view.viewing.slug))) || o;
  const staffAt: Standing | null = view.viewing.role
    ? { ...view.viewing, role: view.viewing.role }
    : null;
  const rules = league ? await leagueRules(league.id, league.name) : [];
  // The countdown's target: the next Game Day's first game (none with a preview time).
  const nextDay = league ? pickDays(league.schedule, today).next : null;
  const first = nextDay?.games
    .map((g) => g.starts)
    .filter((t): t is string => !!t)
    .sort()[0];
  const firstAt =
    !at && nextDay && first
      ? zonedTime(
          +nextDay.date.slice(0, 4),
          +nextDay.date.slice(5, 7),
          +nextDay.date.slice(8, 10),
          +first.slice(0, 2),
          +first.slice(3, 5),
        ).getTime()
      : null;

  // The Manage cards (Earl, Dec 9: slow after log in): each button's check runs every time, all at once, but a card is
  // built only when it's open (?manage=<card>; true: its button shows, the card isn't built).
  const open = typeof sp.manage === "string" ? sp.manage : null;
  const teampage = typeof sp.teampage === "string" && /^\d{1,12}(,\d{1,12}){0,19}$/.test(sp.teampage) ? sp.teampage : undefined;
  // Members' open inner cards (?sub=staff,officials): card keys only.
  const sub = typeof sp.sub === "string" && /^[a-z-]{1,30}(,[a-z-]{1,30}){0,9}$/.test(sp.sub) ? sp.sub : undefined;
  // A Thunder team opened from ⭐ My teams (?manage=org-team-<id>; Earl, Dec 25: slow): its page starts now, beside
  // everything else, instead of after the organization's cards are all worked out. Its page checks who may see it.
  const teamOpen = !atLeague && view.viewing.slug === "thunder" && open ? /^org-team-(\d{1,12})$/.exec(open)?.[1] : undefined;
  const teamViewP = teamOpen
    ? ThunderTeamView({ id: teamOpen, embedded: true }).catch((e) => {
        console.error("Team page failed:", e);
        return null;
      })
    : null;
  // The organization's Home cards start now too (they waited for the Manage cards before; Earl, Dec 21: speed).
  const leagueOpen = atLeague && !!open?.startsWith("org-");
  const orgHomeP = !atLeague
    ? orgHomeCards(user, view.viewing.slug, open, undefined, teampage, sub)
    : leagueOpen
      ? orgHomeCards(user, "scenic-city", open, LEAGUE_HOME_CARDS, teampage, sub)
      : Promise.resolve(null);
  // Speed (Earl, Dec 21): the page's other reads start now, all at once, alongside the Manage cards below (they ran one
  // after another inside the page before).
  const extrasP = league
    ? Promise.all([
        !atLeague ? orgLeagueTeams(db, view.viewing.slug, league.id) : Promise.resolve(undefined),
        clubNames(league.id),
        atLeague ? registerOpen(org) : Promise.resolve(false),
        atLeague ? recruitingOn(db, org).then((r) => r.length > 0) : Promise.resolve(false),
        teamPartsFor(sp.tools),
        db
          .query<{ ok: boolean }>("select acts_as($1, $2, 'Director') as ok", [user.coachId, view.viewing.slug])
          .then((r) => !!r.rows[0]?.ok),
        // The League's cards, plus (another organization picked) its Home cards' people by name (Earl, Dec 24).
        Promise.all([
          previewVisibility(db, org, league.id),
          atLeague ? Promise.resolve<Record<string, Who[]>>({}) : orgCardVisibility(db, view.viewing.slug, (k) => AREAS.find((a) => a.key === k)?.name ?? k),
        ]).then(([a, b]) => ({ ...a, ...b })),
        whoRoles(user.coachId),
        coachNext(user, view.byRole.coach, view.byRole.parent),
        view.viewing.slug === "thunder" && view.roles.includes("coach") ? seasonGlance(user, seasonCoach) : Promise.resolve(null),
      ])
    : null;
  // A hosting site picked (?as=): only its 🏟️ Game Days; the League's Manage cards are the League's own.
  const [
    hostDays,
    reports,
    programs,
    facilities,
    financials,
    scheduler,
    manageTeams,
    members,
    news,
  ] = league
    ? await Promise.all([
        hostDaysNode(user, staffAt),
        atLeague ? reportsNode(user, open === "reports") : null,
        atLeague ? programsNode(user, open === "programs") : null,
        atLeague ? facilitiesNode(user, open === "facilities") : null,
        atLeague ? financialsNode(user, open === "financials") : null,
        atLeague ? schedulerNode(user, league.id, open === "scheduler") : null,
        atLeague ? teamsNode(user, open === "manageTeams") : null,
        atLeague ? membersNode(user, league.id, open === "members") : null,
        newsNode(user),
      ])
    : [];
  // Another organization picked (Earl, Dec 9): its own Home's cards in the menus (each built only while open,
  // ?manage=org-<card>) and its At a Glance as this page's.
  // The League itself (Earl, Dec 21): its Home's game-week cards the preview has no tool of its own for (Game
  // confirmations, gym notes, check-in, games to officiate, scoresheets, scores, officials), as the same buttons.
  // Sent after the page unless one of them is open (Dec 21: reading them took seconds).
  // Another organization viewed (Earl, Dec 21: speed): its Home (At a Glance, the menu's cards, the open one) streams in
  // just after the page instead of holding it up.
  const streamOrg = !atLeague;
  const orgHomeSafe = orgHomeP.catch((e) => {
    console.error("Organization Home cards failed:", e);
    return null;
  });
  const orgHome = streamOrg ? null : await orgHomeP;
  const orgCardsLater = streamOrg
    ? orgHomeSafe.then((h) => h?.list ?? [])
    : atLeague && !leagueOpen
      ? orgHomeCards(user, "scenic-city", null, LEAGUE_HOME_CARDS)
          .then((h) => h?.list ?? [])
          .catch((e) => {
            console.error("League Home cards failed:", e);
            return [];
          })
      : null;
  const extras = extrasP ? await extrasP : null;
  // 📋 Get set up (Earl, Dec 31): the viewed organization's first steps; its staff only (checked in lib/org-setup).
  const setup =
    user && view.viewing.slug !== "scenic-city" && isOrgSlug(view.viewing.slug)
      ? await setupView(db, user, view.viewing.slug).catch((e) => {
          console.error("Get set up failed:", e);
          return null;
        })
      : null;
  const side = {
    hostDays: atLeague ? hostDays : null,
    reports,
    programs,
    facilities,
    financials,
    scheduler,
    manageTeams,
    members,
    news,
  };

  return (
    // --asbar: room for the sticky Viewing as bar, so the page's own sticky bars sit under it.
    <div
      style={
        user.actingBy
          ? ({ "--asbar": "3.25rem" } as React.CSSProperties)
          : undefined
      }
    >
      {/* Logged in: the same pop-ups as the old pages (app/AppPopups.tsx; Earl, Dec 21): confirm this week's games, rate
          the officiating, technicals, games to accept, announcements, rules, and a coach's Game Day check-in. */}
      {user && <AppPopups user={user} />}
      {/* Viewing as someone (👁 on a team's Staff card): who, and Stop, back to this page as yourself. */}
      {user.actingBy && (
        <form
          action={stopActing}
          className="sticky top-2 z-50 mb-4 flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-thunder-orange px-4 py-2 text-sm font-medium text-white shadow-lg"
        >
          <input
            type="hidden"
            name="next"
            value={`/league/${org}/preview${current ? `?l=${current.id}` : ""}`}
          />
          <span className="min-w-0 truncate">
            {/* Who is looking, and who they see it as (Earl, Dec 31). */}
            👁 <strong>{user.actingBy.name}</strong> viewing as{" "}
            <strong>
              {user.firstName} {user.lastName}
            </strong>{" "}
            · view only
          </span>
          <button
            type="submit"
            className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-bold text-thunder-orange"
          >
            Stop
          </button>
        </form>
      )}
      {!league ? (
        <p className="text-sm text-zinc-500">No League right now.</p>
      ) : (
        <RoleMineProvider
          org={org}
          roles={view.roles}
          byRole={view.byRole}
          // Another organization picked: its teams first and lit (Earl, Dec 9: the standard view).
          club={extras?.[0]}
          noFollows={!!user.actingBy}
        >
          <GameDayView
            org={org}
            league={league}
            today={today}
            nowMin={nowMin}
            firstAt={firstAt}
            logo={league.logo}
            strip={stripTeams(league, today)}
            clubs={extras?.[1] ?? {}}
            clubTeams={extras?.[0]}
            loggedIn
            // Register a team and Become an official are the League's own (Earl, Dec 9): only while it's the one viewed.
            register={!!extras?.[2]}
            officials={!!extras?.[3]}
            orgs={orgs}
            allOrgs={allOrgs}
            coachTree={coachTree}
            officialTrees={officialTrees}
            thunderTrees={thunderTrees}
            roles={view.roles}
            standing={view.standing}
            viewing={view.viewing.slug}
            orgCards={orgHome?.list ?? []}
            orgCardsLater={orgCardsLater}
            setup={setup}
            teamTools={extras?.[4] ?? null}
            // Their own coached teams' parts, built with the page and sent after it (Earl, Dec 21: speed; no reload of the
            // whole page to ask for them).
            teamToolsLater={
              user && view.leagueRoles.coach.length
                ? teamPartsFor([...new Set(view.leagueRoles.coach)].slice(0, 8).sort((a, b) => Number(a) - Number(b)).join(","))
                : null
            }
            prebuilt={user ? [...new Set(view.leagueRoles.coach)].slice(0, 8) : []}
            family={
              // 👪 A parent's players (Earl, Dec 21: the Family view), from their CourtPlayers registrations.
              user && view.roles.includes("parent") ? (
                <Suspense fallback={null}>
                  <FamilyCards coachId={user.coachId} />
                  {isOrgSlug(view.viewing.slug) && (await hasFeature(db, view.viewing.slug, "player-registration")) && (
                    <div className="mb-4">
                      <MyFamilyCard user={user} org={view.viewing.slug} />
                    </div>
                  )}
                </Suspense>
              ) : null
            }
            officialsPanel={
              // 🦓 An officials group's referees, above Teams, for those who manage them (Earl, Dec 21).
              user &&
              !atLeague &&
              isOrgSlug(view.viewing.slug) &&
              ((await managesOfficials(db, user, view.viewing.slug)) || (await schedulesOfficials(db, user, view.viewing.slug))) ? (
                <Suspense fallback={null}>
                  <OfficialsPanel user={user} org={view.viewing.slug} />
                </Suspense>
              ) : null
            }
            officiating={
              // 🦓 An official's games and availability (Earl, Dec 21: the Official view).
              user && view.roles.includes("official") ? (
                <OfficialCards
                  user={user}
                  org={view.viewing.slug}
                  level={refLevel(view.viewing.slug, officials) ?? ""}
                />
              ) : null
            }
            headerTools={
              // The old header's tools (Earl, Dec 21): check-in, chat, bell, Support, Share, the gear, Officials Scheduler.
              user ? (
                <Suspense fallback={null}>
                  <OrgHeaderTools user={user} org={view.viewing.slug} dark />
                </Suspense>
              ) : null
            }
            teamEdit={
              // ⚙️ A team's Staff or Roster card from its own page (?edit=<id>:staff|roster); its page checks who may.
              typeof sp.edit === "string" &&
              /^\d{1,12}:[a-z]{1,12}$/.test(sp.edit) && isTeamPart(sp.edit.split(":")[1])
                ? {
                    key: sp.edit,
                    node: (
                      <Suspense
                        fallback={
                          <p className="p-2 text-sm text-zinc-500">Loading…</p>
                        }
                      >
                        <TeamManage
                          id={sp.edit.split(":")[0]}
                          part={sp.edit.split(":")[1] as TeamPart}
                        />
                      </Suspense>
                    ),
                  }
                : null
            }
            search={extras?.[5] ? { org: view.viewing.slug, name: view.viewing.name } : null}
            orgPublic={
              !atLeague ? <OrgPublicCard org={view.viewing.slug} /> : null
            }
            about={await publicAbout(db, view.viewing.slug, new Date())}
            cameFrom={atLeague ? cameFrom : null}
            orgCard={
              teamViewP ? (
                <Suspense fallback={<p className="text-sm text-zinc-500">Loading the team…</p>}>
                  <Shown p={teamViewP} />
                </Suspense>
              ) : streamOrg
                ? open?.startsWith("org-") && (
                    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
                      <FromOrgHome home={orgHomeSafe} pick="body" />
                    </Suspense>
                  )
                : (orgHome?.body ?? null)
            }
            ownerGlance={
              !atLeague ? (
                <section className="space-y-3">
                  <h3 className="px-1 text-xl font-black tracking-tight">
                    👋 At a Glance{" "}
                    <span className="text-sm font-medium text-zinc-500">
                      · {view.viewing.name}
                    </span>
                  </h3>
                  <Suspense fallback={<p className="px-1 text-sm text-zinc-500">Loading…</p>}>
                    <FromOrgHome home={orgHomeSafe} pick="glance" />
                  </Suspense>
                </section>
              ) : (
                staffAt && (
                  <Suspense
                    fallback={<p className="text-sm text-zinc-500">Loading…</p>}
                  >
                    <OwnerGlance user={user} org={org} viewing={staffAt} />
                  </Suspense>
                )
              )
            }
            hostDays={side.hostDays}
            reports={side.reports}
            programs={side.programs}
            facilities={side.facilities}
            financials={side.financials}
            scheduler={side.scheduler}
            manageTeams={side.manageTeams}
            members={side.members}
            news={side.news}
            visible={Object.fromEntries(
              Object.entries(extras?.[6] ?? {}).map(
                ([k, w]) => [k, forViewer(w, user.coachId, !!user.actingBy)],
              ),
            )}
            who={`${user.firstName} ${user.lastName}`}
            whoRoles={extras?.[7] ?? []}
            coachNext={extras?.[8].coach ?? {}}
            seasonGlance={extras?.[9] ?? null}
            parentNext={extras?.[8].parent ?? {}}
            byRole={view.byRole}
            allTeams={{ ...view.leagueRoles, home: homeOf }}
            seasonTeams={seasonTeams}
            events={leagues.map((l) => ({
              id: l.id,
              name: l.name,
              stage: stageOf(l, today),
            }))}
            eventHref={`/league/${org}/preview?l=`}
            rules={rules}
            orgName={shown.name}
            orgLogo={shown.logo}
            orgColor={shown.color ?? null}
          />
        </RoleMineProvider>
      )}
    </div>
  );
}

// Register a team (D's header): only while Scenic City takes team registrations for some League (lib/team-signup).
async function registerOpen(org: string): Promise<boolean> {
  if (
    org !== "scenic-city" ||
    !(await hasFeature(db, org, "team-registration"))
  )
    return false;
  return (await openPrograms(db, new Date())).length > 0;
}

// See it as (Earl, Dec 9): the organization being viewed (?as=, one they hold a role in; else the League) and the roles
// they hold in it: Owner, Admin or Director (only the highest: Owner covers it all), Coach and Parent of that
// organization's own teams in a League (the League itself: only its solo teams; Dec 10), then Public. CourtCaptain staff (as themselves)
// are the League's Admin when they hold nothing there.
async function viewRoles(
  coachId: string,
  org: "scenic-city",
  orgName: string,
  now: Date,
  acting: boolean,
  asked: string | null,
  orgs: { slug: string; name: string }[],
  leagueRoles: { coach: string[]; parent: string[] },
  ofTeams: string[],
  officials: Officiating[],
  seasonCoach = false, // staff on a Thunder team in a Season (Spring): Coach in Thunder even with no League team
): Promise<{
  roles: ViewRole[];
  byRole: { coach: string[]; parent: string[] };
  leagueRoles: { coach: string[]; parent: string[] };
  standing: Standing[];
  viewing: { slug: string; name: string; role: Standing["role"] | null };
}> {
  const standing = await staffStanding(db, coachId, org);
  // CourtCaptain staff as themselves (Earl, Dec 10: they hold Owner in every organization, to support the app; isOrgOwner
  // counts them): the League's Owner (Admin for anyone else isOrgAdmin passes).
  if (!acting && !standing.some((x) => x.slug === org)) {
    if (await isOrgOwner(db, coachId, org))
      standing.unshift({ slug: org, name: orgName, role: "owner" });
    else if (await isOrgAdmin(db, coachId, org))
      standing.unshift({ slug: org, name: orgName, role: "admin" });
  }
  const known =
    asked && asked !== org
      ? (standing.find((x) => x.slug === asked) ??
        orgs.find((x) => x.slug === asked))
      : null;
  // Nothing asked (Earl, Dec 9: your own organization first, the League one tap away): the first organization they run
  // (the League first when they run it), else their teams' organization (a Thunder parent: Thunder), else the League.
  const slug = known
    ? known.slug
    : !asked
      ? (standing[0]?.slug ??
        ofTeams.find((x) => x !== org) ??
        officials[0]?.org ??
        org)
      : org;
  const viewing = {
    slug,
    name:
      slug === org
        ? orgName
        : ((
            standing.find((x) => x.slug === slug) ??
            orgs.find((x) => x.slug === slug)
          )?.name ?? slug),
    role: standing.find((x) => x.slug === slug)?.role ?? null,
  };
  // Another organization they hold nothing in, viewed by CourtCaptain staff as themselves: its Owner there too.
  if (
    !viewing.role &&
    !acting &&
    isOrgSlug(slug) &&
    (await isOrgOwner(db, coachId, slug))
  )
    viewing.role = "owner";
  // Coach and Parent of this organization's own teams only (Earl, Dec 10: a Thunder coach is a Coach in Thunder, not in
  // the League; the League's own: only its solo teams). ⭐ My teams still lists all of theirs (leagueRoles).
  const byRole = await myLeagueTeamsByRole(db, coachId, slug, now, false);
  const roles: ViewRole[] = viewing.role ? [viewing.role] : [];
  if (byRole.coach.length || (slug === "thunder" && seasonCoach)) roles.push("coach");
  // An official of this officials group (Earl, Dec 21: Official view): their games and availability, as on its Home.
  if (refLevel(slug, officials)) roles.push("official");
  // A parent with registered players (Earl, Dec 21: every CourtPlayers parent, not only a League team's): Thunder keeps
  // the player registrations, so a Thunder family is Parent there even when no child's team plays in a League.
  if (
    byRole.parent.length ||
    (slug === "thunder" && ((await familyOf(coachId))?.children.length ?? 0) > 0) ||
    // A family account (Earl, Dec 21: 👪 My family): players on their account here, or a Thunder Family login.
    (isOrgSlug(slug) && (await hasFamilyPlayers(db, coachId, slug))) ||
    (slug === "thunder" &&
      !!(await db.query<{ f: boolean }>("select has_role($1, 'thunder', 'Family') as f", [coachId])).rows[0]?.f)
  )
    roles.push("parent");
  roles.push("public");
  return { roles, byRole, leagueRoles, standing, viewing };
}

// An organization's own public information (the new site's public view of its page; Earl, Dec 9), streamed in after
// the page shows.
function OrgPublicCard({ org }: { org: string }) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <OrgPublic org={org} />
    </Suspense>
  );
}

// The organization picked in See it as, not the League (Earl, Dec 9: one view for every organization): its Home's cards,
// the same ones and the same rules as its Home (`homeCardList`), as the menus' buttons (title, count, alert); only the
// open one's body (?manage=org-<card>) is sent. Its At a Glance (Home's first card) heads this page's. What's New and
// Support stay under Log out. Null when they have no Home there.
// ⚙️ Manage a League team's Staff or Roster in the new site (Earl, Dec 21): that card from the team's own page where
// it's kept (Thunder's, its organization's, or the League's own), each with its own checks of who may see and change it.
async function TeamManage({
  id,
  part,
}: {
  id: string;
  part: TeamOnly;
}) {
  const r = await db.query<{
    thunder: string | null;
    orgTeam: string | null;
    org: string | null;
  }>(
    `select st.thunder_team_id::text as thunder, st.org_team_id::text as "orgTeam", ot.org
       from scenic_teams st left join org_teams ot on ot.id = st.org_team_id where st.id = $1`,
    [id],
  );
  const t = r.rows[0];
  if (!t) return <p className="p-2 text-sm text-zinc-500">Not found.</p>;
  if (t.thunder) return <ThunderTeamView id={t.thunder} embedded only={part} />;
  if (t.orgTeam && t.org)
    return <OrgTeamView slug={t.org} id={t.orgTeam} embedded only={part} />;
  return <LeagueTeamView id={id} embedded only={part} />;
}

// The League parts of the teams on screen in the Coach view (Earl, Dec 21; app/league/[org]/preview/team-tools.tsx):
// ?tools=<id>,<id> (at most 8); each built only for whoever may open that team's page (else null).
async function teamPartsFor(tools: string | string[] | undefined) {
  if (typeof tools !== "string" || !/^\d{1,12}(,\d{1,12}){0,7}$/.test(tools))
    return null;
  const ids = tools.split(",");
  const parts = await Promise.all(
    ids.map((id) =>
      leagueTeamParts(id).catch((e) => {
        console.error("Team parts failed:", e);
        return null;
      }),
    ),
  );
  return {
    key: tools,
    // With each, its tools row: only the buttons its own team page has (Earl, Dec 21), streamed in.
    parts: Object.fromEntries(
      ids.map((id, i) => [
        id,
        parts[i] && {
          ...parts[i],
          tools: (
            <Suspense fallback={null}>
              <TeamManage id={id} part="tools" />
            </Suspense>
          ),
        },
      ]),
    ),
  };
}

// The League's own Home cards shown in its preview (the rest have the preview's own tools: Reports, Programs, …):
// with these, nothing on Scenic City's Home is missing from its preview.
const LEAGUE_HOME_CARDS = new Set([
  "confirmations",
  "gym-notes",
  "checkin",
  "games",
  "scoresheets",
  "scores",
  "officials-today",
  "roster-changes",
  // Dec 21: the rest of Home's cards (each only when Home shows it); Game Days, Support and What's New have the
  // preview's own.
  "my-officiating",
  "availability",
  "owner-removal",
  "other-league-games",
  "invoices",
  "registrations",
  "schedule",
  "uniforms",
  "tournaments",
  "discounts",
  "centers",
  "playbook",
]);

async function orgHomeCards(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  slug: string,
  open: string | null,
  only?: Set<string>, // just these cards (the League's preview)
  teampage?: string, // Teams card rows opened with ↗ (`?teampage=`; Earl, Dec 21: it shared `team` with the preview's own)
  sub?: string, // the open cards inside Members (`?sub=staff,officials`; Earl, Dec 21: without it they asked forever)
) {
  if (!isOrgSlug(slug)) return null;
  const roles = await homeRoles(user.coachId, slug);
  if (!roles.length) return null;
  const { cards: all } = await homeCardList(user, slug, roles, { ...(teampage ? { teampage } : {}), ...(sub ? { sub } : {}) }, !!only, true, !only && !open?.startsWith("org-"));
  const cards = only ? all.filter((c) => only.has(c.key)) : all;
  // A Thunder team that isn't in this League (a Spring team; Earl, Dec 25: it opened the old page): its whole page, opened
  // from ⭐ My teams or the Coach view (?manage=org-team-<id>). Its page checks who may see it.
  const thunderTeam = slug === "thunder" && open ? /^org-team-(\d{1,12})$/.exec(open)?.[1] : undefined;
  if (thunderTeam) {
    const t = (await db.query<{ name: string; season: string | null }>(
      "select t.name, p.name as season from teams t left join player_programs p on p.id = t.program_id where t.id = $1",
      [thunderTeam],
    )).rows[0];
    if (t)
      cards.push({
        key: `team-${thunderTeam}`,
        title: `${t.name}${t.season ? ` · ${t.season}` : ""}`,
        hidden: true,
        body: <ThunderTeamView id={thunderTeam} embedded />,
      } as (typeof cards)[number]);
  }
  const skip = new Set(["home", "news", "support"]);
  return {
    list: cards
      .filter((c) => !skip.has(c.key))
      .map((c) => ({
        key: c.key,
        title: c.title,
        count: c.count ?? null,
        alert: !!c.alert,
        ...("tint" in c && c.tint === "yellow" ? { highlight: true } : {}),
        ...("hidden" in c && c.hidden ? { hidden: true } : {}),
      })),
    glance: cards.find((c) => c.key === "home")?.body ?? null,
    // The card's title-row buttons (+ Add, 🔍, ⚙; Earl, Dec 25: the + was missing here) go at its top right, above its body.
    body: open?.startsWith("org-")
      ? ((c) =>
          c ? (
            <div className="space-y-2">
              {/* Its action, or the spot a card's own buttons go into (CardSlot: Programs' + New program, Teams' tools;
                  Earl, Dec 26: Scenic City's + was missing). Empty: hidden. */}
              {c.action ? (
                <div className="flex justify-end">{c.action}</div>
              ) : (
                <div id={`card-slot-${c.key}`} className="flex items-center justify-end gap-2 empty:hidden" />
              )}
              {c.body}
            </div>
          ) : null)(cards.find((c) => `org-${c.key}` === open))
      : null,
  };
}

// 🏟️ Game Days (D's At a Glance, below 🏀 Teams; Earl, Dec 8: like the app's): the app's Game Days card (with each
// day's officials and pay). The League's Owners and Admins: the League's own (every game, every gym); else one per site
// hosting this League's games where this person (the one viewed, with View as) is an Owner or Admin. Null when none.
// Since Dec 9: the organization picked in See it as (a hosting site: its own; the League: its Owners and Admins only).
async function hostDaysNode(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  viewing: Standing | null,
) {
  const now = new Date();
  const league = await isOrgAdmin(db, user.coachId, "scenic-city");
  const orgs = !viewing
    ? []
    : viewing.slug !== "scenic-city"
      ? [viewing.slug]
      : viewing.role !== "director" && league
        ? ["scenic-city"]
        : [];
  if (!orgs.length) return null;
  const names = new Map((await listOrgs(db)).map((o) => [o.slug, o.name]));
  // Each card streams in (the page shows first).
  const cards = orgs.map((o) => ({
    o,
    body: (
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <HostGameDays user={user} org={o} now={now} />
      </Suspense>
    ),
  }));
  return (
    <div className="space-y-3">
      {cards.map(({ o, body }) => (
        <details
          key={o}
          className="group/h overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 font-bold">
              🏟️ Game Days{" "}
              {orgs.length > 1 || o !== "scenic-city" ? (
                <span className="font-normal text-zinc-500">
                  · {names.get(o) ?? o}
                </span>
              ) : null}
            </span>
            <span className="text-xl text-zinc-400 transition group-open/h:rotate-90">
              ›
            </span>
          </summary>
          <div className="border-t border-zinc-100 p-3 text-zinc-900 dark:border-white/5 dark:text-white">
            {body}
          </div>
        </details>
      ))}
    </div>
  );
}

// A site's Game Days card (its scores read here), streamed in under At a Glance.
async function HostGameDays({
  user,
  org,
  now,
}: {
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>;
  org: string;
  now: Date;
}) {
  return (
    <GameDaysCard
      org={org}
      now={now}
      scores={await scoreGames(db, user, org, now)}
      viewOnly={!!user.actingBy}
    />
  );
}

// 📋 Manage Programs (D's menus): the app's Programs card, for the League's Owners and Admins (as the app's Home: its
// Scheduler parts for its Schedulers); null for anyone else, so the button doesn't show.
async function programsNode(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  build: boolean,
) {
  if (!(await isOrgAdmin(db, user.coachId, "scenic-city"))) return null;
  if (!build) return true;
  return (
    <ProgramsCard
      org="scenic-city"
      user={user}
      scheduler={await orgHasArea(
        db,
        user.coachId,
        "scenic-city",
        "scheduling",
      )}
    />
  );
}

// 🏟️ Manage Facilities (D's menus, below 📋 Manage Programs): the app's Facilities card for the League, built as its Home
// builds it (its own gyms when it hosts, then everything CourtSync: game days, courts, hosting organizations, officials
// groups, documents), each part for who may see it; null when none, so the button doesn't show.
async function facilitiesNode(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  build: boolean,
) {
  const org = "scenic-city";
  const [facilitiesArea, hosting, partners] = await Promise.all([
    orgHasArea(db, user.coachId, org, "facilities"),
    hasFeature(db, org, "hosting-available"),
    hasFeature(db, org, "hosting-partners"),
  ]);
  const host = hosting && facilitiesArea;
  const league = partners && facilitiesArea;
  const [documents, noOfficials, officiating] = await Promise.all([
    seesHostDocuments(db, user, org),
    league ? gymsWithoutOfficials(db, org) : 0,
    partners ? officiatingRequests({ pool: db }, user, org) : null,
  ]);
  const parts = {
    host,
    documents: !!documents,
    league,
    noOfficials,
    officiating,
    officiatingWait:
      officiating?.filter((r) => r.status === "pending").length ?? 0,
    officialsGroup: false,
    gamesWait: 0,
  };
  if (!host && !anyCourtSync(parts)) return null;
  if (!build) return true;
  return (
    <div className="space-y-2">
      {host && (
        <OrgFacilitiesContent
          params={Promise.resolve({ slug: org })}
          embedded
        />
      )}
      <CourtSyncCard org={org} user={user} parts={parts} />
    </div>
  );
}

// ✨ What's New (D's menus, under Log out): the releases for their roles here, as the app's Support shows them; opening
// it marks them seen (not while viewing as someone).
async function newsNode(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
) {
  const news = await newsFor(
    { pool: db, now: () => new Date() },
    user.coachId,
    (await supportFor(user, "scenic-city")).list,
  );
  if (!news.releases.length) return null;
  return (
    <WhatsNew
      releases={news.releases}
      fresh={news.fresh}
      seen={!user.actingBy}
    />
  );
}

// 🏀 Manage Teams (D's menus, above 👥 Manage Members): the app's Teams card for the League (its events' teams), for
// its Admins and Directors with Teams (the card checks again); null for anyone else.
async function teamsNode(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  build: boolean,
) {
  if (!(await orgHasArea(db, user.coachId, "scenic-city", "teams")))
    return null;
  if (!build) return true;
  return <ScenicTeamsContent embedded />;
}

// 👤 The name tapped open (D's header; Earl, Dec 20): their organizations (in place of 🏢 My orgs) and the roles they hold
// in each; each role opens that organization's view as that role (CourtCaptain: its own page).
async function whoRoles(coachId: string) {
  return rolesHeld(db, coachId);
}

// 📊 Reports (D's menus, above 📋 Manage Programs): the app's Reports card for the League (🦓 Officiating Report, 📋 Game
// Day Report), each part for who may see it (as on its Home); null when none.
async function reportsNode(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  build: boolean,
) {
  // The button: whoever may see a report here (the League's Admins and Directors with Programs; CourtCaptain staff).
  if (!(await orgHasArea(db, user.coachId, "scenic-city", "programs")))
    return null;
  if (!build) return true;
  const parts = await reportParts(user, "scenic-city", new Date());
  if (!parts.length)
    return <p className="text-sm text-zinc-500">No reports right now.</p>;
  return (
    <div className="space-y-2">
      {parts.map((x) => (
        <SubCard key={x.key} title={x.title} count={x.count} warn={x.warn}>
          {x.body}
        </SubCard>
      ))}
    </div>
  );
}

// 👥 Manage Members (D's menus, below 💰 Manage Financials): the app's Members card for the League, built as its Home
// builds it: Staff (Admins, with people asking to join), Coaches (Teams or Programs), its Officials; null when none.
async function membersNode(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  programId: string,
  build: boolean,
) {
  const org = "scenic-city";
  const [admin, coaches, officials, officialsOn] = await Promise.all([
    isOrgAdmin(db, user.coachId, org),
    orgHasArea(db, user.coachId, org, "teams", "programs"),
    managesOfficials(db, user, org),
    hasFeature(db, org, "officials"),
  ]);
  const refs = officials && officialsOn;
  if (!admin && !coaches && !refs) return null;
  if (!build) return true;
  const asking = admin
    ? (
        await db.query<{ n: number }>(
          "select count(*)::int as n from access_requests where org = $1",
          [org],
        )
      ).rows[0].n
    : 0;
  return (
    <LeagueMembers
      user={user}
      org={org}
      admin={admin}
      asking={asking}
      coaches={coaches}
      officials={refs}
      viewAsNext={`/league/${org}/preview?l=${programId}`}
    />
  );
}

// 🛠 Scheduler (D's menus, and 🛠 Game Scheduler in the header for Owners and Admins): the app's Scheduler for this
// League, embedded (its Admins and Schedulers; Admins and Owners view only unless also Schedulers; it checks again).
async function schedulerNode(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  programId: string,
  build: boolean,
) {
  if (!(await orgHasArea(db, user.coachId, "scenic-city", "scheduling")))
    return null;
  if (!build) return true;
  return <SchedulerContent embedded programId={programId} />;
}

// 💰 Manage Financials (D's menus, below 🏟️ Manage Facilities): the app's Financials card, for the League's Owners only
// (FinancialsCard checks again); null for anyone else, so the button doesn't show.
async function financialsNode(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  build: boolean,
) {
  if (!(await isOrgOwner(db, user.coachId, "scenic-city"))) return null;
  if (!build) return true;
  return <FinancialsCard user={user} org="scenic-city" />;
}

// The countdown's target for the logged-out view: the next Game Day's first game (none with a preview time).
function publicFirstAt(
  league: NonNullable<Awaited<ReturnType<typeof publicLeague>>>,
  today: string,
  previewTime: boolean,
): number | null {
  const day = pickDays(league.schedule, today).next;
  const first = day?.games
    .map((g) => g.starts)
    .filter((t): t is string => !!t)
    .sort()[0];
  if (previewTime || !day || !first) return null;
  return zonedTime(
    +day.date.slice(0, 4),
    +day.date.slice(5, 7),
    +day.date.slice(8, 10),
    +first.slice(0, 2),
    +first.slice(3, 5),
  ).getTime();
}

// Where an event stands, for D's menus (several can run at once, each at its own stage).
function stageOf(
  l: {
    startsOn: string;
    endsOn: string;
    published: boolean;
    registering: boolean;
  },
  today: string,
): string {
  if (l.endsOn < today) return "Final";
  if (l.startsOn > today) {
    const d = new Date(`${l.startsOn}T12:00:00Z`).toLocaleDateString("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
    });
    return l.registering ? `Registering · starts ${d}` : `Starts ${d}`;
  }
  return l.published ? "In season" : "Schedule coming";
}

// The League's rules (📖 Rules under its name in D's header), when it has them.
async function leagueRules(id: string, name: string): Promise<LeagueRules[]> {
  const href = (await programRules(db, [id])).get(id);
  return href ? [{ id, name, href }] : [];
}

// The organizations the person has a role in (as the app header's logo menu), for D's logo and 🏢 My orgs: more than one, a tap on it
// lists them (/switch checks the role again on the server).
async function myOrgs(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  ofTeams: string[] = [],
) {
  const [orgs, { contexts }, features] = await Promise.all([
    listOrgs(db),
    currentContexts(user),
    db.query<{ org: string; features: string[] }>(
      "select org, array_agg(feature) as features from org_features group by org",
    ),
  ]);
  const featuresOf = new Map(features.rows.map((r) => [r.org, r.features]));
  const mine = orgs
    .filter(
      (o) =>
        contexts.some((c) => c.org === o.slug) ||
        (o.slug === "thunder" && user.hasThunderRole) ||
        ofTeams.includes(o.slug), // their League teams' organizations (a coach's or parent's)
    )
    .map((o) => ({
      slug: o.slug,
      name: o.name,
      logo: o.logo,
      color: o.color,
      group: featureGroup(featuresOf.get(o.slug) ?? []),
    }));
  // Grouped by their CourtCaptain features (as the app's logo menu), groups with more features first.
  return groupByFeatures(mine).flatMap((g) => g.orgs);
}

// My teams' cards: each team's record, next game and last result (the strip shows only those this phone follows).
function stripTeams(
  league: Parameters<typeof teamCards>[0],
  today: string,
): StripTeam[] {
  return teamCards(league).map((t) => {
    const n = t.games.find((g) => g.day >= today && !g.result);
    const l = [...t.games].reverse().find((g) => g.result);
    return {
      id: t.id,
      name: t.name,
      group: t.group,
      w: t.w,
      l: t.l,
      next: n
        ? {
            day: n.day,
            starts: n.starts,
            gym: n.gym,
            map: n.map,
            note: n.note,
            opponent: n.opponent,
            home: n.home,
          }
        : null,
      last: l
        ? { day: l.day, opponent: l.opponent, home: l.home, result: l.result! }
        : null,
    };
  });
}

// 👪 The Family view's players (Earl, Dec 21): each of a parent's registered players as on My dashboard (their team,
// number and size, Next 10 days with ✓ / ✗, schedule, staff, roster, Parents chat); FamilyPlayers checks the email.
// Spring players (tryout sign-ups, Earl Dec 24) show too, even for a family with no TeamSnap registration.
async function FamilyCards({ coachId }: { coachId: string }) {
  const fam = await familyOf(coachId);
  return (
    <FamilyPlayers
      coachId={coachId}
      players={(fam?.children ?? []).map(({ name, gender, grade, team }) => ({ name, gender, grade, team }))}
      heading={`👪 Your players${fam ? ` · ${fam.name}` : ""}`}
    />
  );
}

// A part of the organization's Home, once it's read (streamed in after the page; Earl, Dec 21: speed): its At a Glance,
// or the open card's body.
// What a promise started early gives, once it's ready (inside a Suspense).
async function Shown({ p }: { p: Promise<ReactNode> }) {
  return <>{await p}</>;
}

async function FromOrgHome({
  home,
  pick,
}: {
  home: Promise<Awaited<ReturnType<typeof orgHomeCards>>>;
  pick: "glance" | "body";
}) {
  const h = await home;
  const node = h?.[pick];
  if (node) return <>{node}</>;
  return pick === "glance" ? (
    <p className="px-1 text-sm text-zinc-500">Its cards are in the menu: tap ☰.</p>
  ) : (
    <p className="text-sm text-zinc-500">Nothing here right now. It shows when there is something to do, as on Home.</p>
  );
}

// The officials groups a person referees for, with their level (Earl, Dec 21: Official view; as the old Home's
// "Official:<level>" role).
type Officiating = { org: string; level: string };
async function officiatingOf(coachId: string): Promise<Officiating[]> {
  const r = await db.query<Officiating>(
    "select org, level from org_officials where coach_id = $1 and level is not null order by org",
    [coachId],
  );
  return r.rows;
}
const refLevel = (slug: string, officials: Officiating[]) =>
  officials.find((x) => x.org === slug)?.level ?? null;

// 🦓 Official view (Earl, Dec 21): an official's own games (✓ / ✗, gym, partner) and their availability, as on the
// officials group's old Home; their own only (each card checks).
function OfficialCards({
  user,
  org,
  level,
}: {
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>;
  org: string;
  level: string;
}) {
  return (
    <section className="mb-6 space-y-3">
      <h3 className="px-1 text-xl font-black text-white">🦓 My officiating · {level}</h3>
      <CollapseCard title={`My Games · ${level}`} open>
        <div className="p-4 pt-0">
          <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
            <MyOfficiatingCard user={user} conflicts={false} />
          </Suspense>
        </div>
      </CollapseCard>
      {/* 📊 Their games this season and how the Head Coaches rated them, by weekend (Earl, Dec 21). */}
      <CollapseCard title="📊 My season">
        <div className="p-4 pt-0">
          <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
            <MySeasonCard user={user} />
          </Suspense>
        </div>
      </CollapseCard>
      {/* 🚫 Its own card (Earl, Dec 21): the teams they shouldn't officiate, marked by the official. */}
      <CollapseCard title="🚫 My team conflicts">
        <div className="p-4 pt-0">
          <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
            <OfficialConflicts user={user} bare />
          </Suspense>
        </div>
      </CollapseCard>
      <CollapseCard title="Availability">
        <div className="p-4 pt-0">
          <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
            <MyAvailabilityCard user={user} org={org} />
          </Suspense>
        </div>
      </CollapseCard>
    </section>
  );
}

// 🦓 Officials on an officials group's At a Glance (Earl, Dec 21: above Teams): its referees by level, as Members →
// Officials; only for its Admins and Directors of Officials (managesOfficials; the card checks again).
async function OfficialsPanel({
  user,
  org,
}: {
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>;
  org: string;
}) {
  if (!isOrgSlug(org)) return null;
  const [manages, schedules] = await Promise.all([managesOfficials(db, user, org), schedulesOfficials(db, user, org)]);
  if (!manages && !schedules) return null;
  return (
    <div className="space-y-3">
      {manages && (
        <CollapseCard title="🦓 Officials">
          <div className="p-4 pt-0">
            <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
              <OfficialsCard org={org} user={user} inCard />
            </Suspense>
          </div>
        </CollapseCard>
      )}
      {/* 📅 Games (Earl, Dec 21): the group's season by week → day → gym → games, past weeks greyed. */}
      <CollapseCard title="📅 Games">
        <div className="p-4 pt-0">
          <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
            <GroupWeeksCard user={user} org={org} />
          </Suspense>
        </div>
      </CollapseCard>
    </div>
  );
}

// View as org (CourtCaptain staff only; Earl, Dec 31): every organization with its Owners (not CourtCaptain staff, who
// hold Owner everywhere), each a 👁 to View as them.
// View as coach (CourtCaptain staff): the teams registered in this League's organization's events not over yet (League
// and Tournaments), by Season (Winter, then Spring: the Season each event starts in), then gender and grade, then team,
// each with its coaches who have an active login (Head Coach first). setActingAs checks again who may be viewed.
async function viewAsCoaches(org: string): Promise<ViewAsSeason[]> {
  const [teams, coaches] = await Promise.all([
    db.query<{ id: string; name: string; gender: string; low: number | null; high: number | null; season: string; start: string }>(
      `select distinct on (s.id, st.id) st.id::text, st.name, st.gender, st.grade_low as low, st.grade as high,
              s.name as season, coalesce(s.starts_on, '1900-01-01')::text as start
         from scenic_registrations r
         join scenic_programs p on p.id = r.program_id
         join scenic_teams st on st.id = r.team_id
         join player_programs s on s.id = season_at(p.starts_on)
        where r.removed_at is null and (p.org = $1 or ($1 = 'scenic-city' and p.org is null))
          and (p.ends_on is null or p.ends_on >= (now() at time zone 'America/New_York')::date)`,
      [org],
    ),
    db.query<{ team: string; id: string; name: string; role: string }>(
      `with k as (${COACHES_SQL})
       select k.team::text as team, u.coach_id as id, trim(u.first_name || ' ' || u.last_name) as name, k.role
         from k join users u on u.coach_id = k.coach and u.active
        order by (k.role = 'HeadCoach') desc, lower(u.last_name), lower(u.first_name)`,
    ),
  ]);
  const rows = [...teams.rows].sort(
    (a, b) =>
      a.start.localeCompare(b.start) ||
      Number(b.gender === "Girls") - Number(a.gender === "Girls") ||
      (a.high ?? 99) - (b.high ?? 99) ||
      (a.low ?? 99) - (b.low ?? 99) ||
      a.name.localeCompare(b.name),
  );
  const once = <T extends { id: string }>(xs: T[]) => xs.filter((x, i) => xs.findIndex((y) => y.id === x.id) === i);
  return bySeason(
    rows.map((t) => ({ ...t, season: t.season })),
    (team) => once(coaches.rows.filter((x) => x.team === team)).map((x) => ({ id: x.id, name: x.name, role: x.role === "HeadCoach" ? "Head Coach" : "Assistant" })),
  );
}

// Teams (in order) into Seasons, then "Girls 4th" style grades, then teams with their people.
function bySeason(
  teams: { id: string; name: string; gender: string; low: number | null; high: number | null; season: string }[],
  people: (team: string) => ViewAsGroup["teams"][number]["people"],
): ViewAsSeason[] {
  const out: ViewAsSeason[] = [];
  for (const t of teams) {
    let s = out.find((x) => x.label === t.season);
    if (!s) out.push((s = { label: t.season, groups: [] }));
    const label = `${t.gender} ${t.low == null || t.high == null ? "" : gradeRange(t.low, t.high)}`.trim();
    let g = s.groups.find((x) => x.label === label);
    if (!g) s.groups.push((g = { label, teams: [] }));
    g.teams.push({ id: t.id, name: t.name, people: people(t.id) });
  }
  return out;
}

// View as official (CourtCaptain staff): each officials group's active officials, by level (Certified first), then name.
const OFFICIAL_LEVELS = ["Certified", "Experienced", "Student", "Recruit"];
async function viewAsOfficials(): Promise<Record<string, ViewAsGroup[]>> {
  const r = await db.query<{ org: string; level: string | null; id: string; name: string }>(
    `select o.org, o.level, u.coach_id as id, trim(u.first_name || ' ' || u.last_name) as name
       from org_officials o join users u on u.coach_id = o.coach_id and u.active
      where o.inactive_at is null
      order by lower(u.last_name), lower(u.first_name)`,
  );
  const out: Record<string, ViewAsGroup[]> = {};
  for (const x of r.rows) {
    const level = x.level ?? "No level";
    const groups = (out[x.org] ??= []);
    let g = groups.find((y) => y.label === level);
    if (!g) groups.push((g = { label: level, teams: [{ id: level, name: "", people: [] }] }));
    g.teams[0].people.push({ id: x.id, name: x.name, role: "" });
  }
  const rank = (l: string) => (OFFICIAL_LEVELS.includes(l) ? OFFICIAL_LEVELS.indexOf(l) : 99);
  for (const k of Object.keys(out)) out[k].sort((a, b) => rank(a.label) - rank(b.label));
  return out;
}

// View as coach / parent on Thunder (CourtCaptain staff): its teams in Seasons not over yet, by Season, gender and grade, each
// with its Head Coach, Assistants and Manager (coach), or each player's parents with a login (parent: their cell is on
// the registration). setActingAs checks again who may be viewed.
async function viewAsThunder(): Promise<{ coach: ViewAsSeason[]; parent: ViewAsSeason[] }> {
  const [teams, staff, parents] = await Promise.all([
    db.query<{ id: string; name: string; gender: string; low: number; high: number; season: string }>(
      `select t.id::text, t.name, t.gender, (select min(x) from unnest(t.grades) x) as low, (select max(x) from unnest(t.grades) x) as high,
              p.name as season
         from teams t join player_programs p on p.id = t.program_id
        where p.org = 'thunder' and (p.ends_on is null or p.ends_on >= current_date)
        order by p.starts_on nulls first, (t.gender = 'Girls') desc, t.grade_sort, lower(t.name)`,
    ),
    db.query<{ team: string; id: string; name: string; role: string }>(
      `select s.team_id::text as team, u.coach_id as id, trim(u.first_name || ' ' || u.last_name) as name, s.role
         from team_staff s join users u on u.coach_id = s.coach_id and u.active
        where s.role in ('HeadCoach', 'AsstCoach', 'Manager')
        order by s.role = 'HeadCoach' desc, s.role = 'AsstCoach' desc, lower(u.last_name), lower(u.first_name)`,
    ),
    db.query<{ team: string; id: string; name: string; player: string }>(
      `select distinct p.team_id::text as team, u.coach_id as id, trim(u.first_name || ' ' || u.last_name) as name,
              trim(p.first_name || ' ' || p.last_name) as player, lower(p.last_name) as pl, lower(p.first_name) as pf, lower(u.last_name) as ul
         from team_players p
         join teams t on t.id = p.team_id
         join season_players g on g.registrant_id = p.registrant_id and g.program_id = t.program_id
         join users u on u.active and u.cell is not null and u.cell in (g.parent1_cell, g.parent2_cell)
        order by pl, pf, ul`,
    ),
  ]);
  const ROLE: Record<string, string> = { HeadCoach: "Head Coach", AsstCoach: "Assistant", Manager: "Manager" };
  const tree = (people: (team: string) => ViewAsGroup["teams"][number]["people"]) => bySeason(teams.rows, people);
  const once = <T extends { id: string }>(xs: T[]) => xs.filter((x, i) => xs.findIndex((y) => y.id === x.id) === i);
  return {
    coach: tree((team) => once(staff.rows.filter((x) => x.team === team)).map((x) => ({ id: x.id, name: x.name, role: ROLE[x.role] ?? x.role }))),
    parent: tree((team) => once(parents.rows.filter((x) => x.team === team)).map((x) => ({ id: x.id, name: x.name, role: `${x.player}'s parent` }))),
  };
}

async function viewAsOrgs() {
  const [orgs, owners] = await Promise.all([
    listOrgs(db),
    db.query<{ org: string; id: string; name: string }>(
      `select r.org, u.coach_id as id, trim(u.first_name || ' ' || u.last_name) as name
         from org_roles r join users u on u.coach_id = r.coach_id
        where r.role = 'Owner' and not exists (select 1 from platform_admins p where p.coach_id = r.coach_id)
        order by lower(u.last_name), lower(u.first_name)`,
    ),
  ]);
  return orgs.map((o) => ({
    slug: o.slug,
    name: o.name,
    logo: o.logo,
    color: o.color,
    group: "",
    owners: owners.rows.filter((w) => w.org === o.slug).map(({ id, name }) => ({ id, name })),
  }));
}
