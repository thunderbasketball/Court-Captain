import type { Standing } from "@/lib/preview-standing";
import type { PublicAbout } from "@/lib/public-about";
import type { SeasonTeam } from "@/lib/my-league-teams";
import type { TeamParts } from "./team-tools";
import type { AllTeams, OrgCardItem } from "./ArenaLayout";
// Preview D's League page (the Arena): builds each section and hands them to ArenaLayout (A–C removed Dec 8).
import type { Who } from "@/lib/visible-users";
import type { PublicLeague } from "@/lib/public-league";
import { card } from "../../../ui";
import ArenaLayout from "./ArenaLayout";
import { JumpTo } from "./Nav";
import { MineDetails, MineOrder } from "./mine";
import MyTeamsStrip, { type StripTeam } from "./MyTeamsStrip";
import Watch from "./Watch";
import LeagueTeams from "./LeagueTeams";
import type { SwitchOrg, ViewAsGroup, ViewAsSeason } from "./ArenaLayout";
import type { ViewRole } from "./mine";
import type { LeagueRules } from "@/lib/league-rules";
import TeamLink from "./TeamLink";
import { ClubTable, Competitiveness, PowerLeaders } from "./SeasonView";
import { DaySchedule, LiveChips, LiveNow, LiveResults } from "./LiveView";
import {
  GenderFilter,
  GenderSchedule,
  GenderStandings,
  type Gender,
} from "./GenderView";
import { isLive } from "./live";
import { Standings, teamPoints, pickDays, ranked, tint } from "./parts";
import type { SetupView } from "@/lib/org-setup";

export default function GameDayView({
  org,
  league,
  today,
  nowMin,
  firstAt,
  logo,
  strip,
  clubs = {},
  loggedIn = false,
  register = false,
  officials = false,
  orgs = [],
  allOrgs = null,
  coachTree = null,
  officialTrees = null,
  thunderTrees = null,
  roles = [],
  ownerGlance = null,
  visible = {},
  hostDays = null,
  programs = null,
  reports = null,
  facilities = null,
  financials = null,
  scheduler = null,
  members = null,
  manageTeams = null,
  news = null,
  who = null,
  standing = [],
  viewing = null,
  orgCards = [],
  orgCardsLater = null,
  setup = null,
  teamTools = null,
  teamToolsLater = null,
  prebuilt = [],
  teamEdit = null,
  headerTools = null,
  family = null,
  officialsPanel = null,
  officiating = null,
  clubTeams,
  search = null,
  orgCard = null,
  orgPublic = null,
  about = null,
  cameFrom = null,
  whoRoles = [],
  coachNext = {},
  parentNext = {},
  byRole = { coach: [], parent: [] },
  allTeams,
  seasonTeams,
  seasonGlance = null,
  events = [],
  eventHref = "",
  rules = [],
  orgName = "",
  orgLogo = null,
  orgColor = null,
}: {
  org: string;
  league: PublicLeague;
  today: string;
  nowMin: number; // the time now, minutes after midnight (Eastern)
  firstAt: number | null; // the next Game Day's first game, as an instant (ms): the countdown (null: none, or a preview time)
  logo: string | null;
  strip: StripTeam[];
  clubs?: Record<string, string>; // each team's club name (D's Clubs)
  loggedIn?: boolean; // D's header: Log in, or 🏠 My home
  register?: boolean; // D's header: Register a team (registration open)
  officials?: boolean; // D's header: Become an official (taking applications)
  orgs?: SwitchOrg[]; // D's logo: the person's organizations, to switch
  allOrgs?: SwitchOrg[] | null; // CourtCaptain staff: every organization, for View as org
  coachTree?: ViewAsSeason[] | null; // CourtCaptain staff: the League's coaches by Season, for View as coach
  officialTrees?: Record<string, ViewAsGroup[]> | null; // CourtCaptain staff: each officials group's officials, for View as official
  thunderTrees?: { coach: ViewAsSeason[]; parent: ViewAsSeason[] } | null; // CourtCaptain staff: Thunder's coaches and parents
  roles?: ViewRole[]; // D's header: See it as (logged in)
  visible?: Record<string, Who[]>; // D: 👁 Visible to, who sees each card by name (from the server)
  ownerGlance?: React.ReactNode; // D's At a Glance for an Owner or Admin (from the server)
  whoRoles?: {
    label: string;
    slug: string | null;
    items: { name: string; role: string }[];
  }[]; // D: the name tapped open: the roles they hold (from the server)
  standing?: Standing[]; // D: each organization they run, with their highest role there (See it as switches between them)
  viewing?: string | null; // D: the organization being viewed (?as=)
  search?: { org: string; name: string } | null;
  teamEdit?: { key: string; node: React.ReactNode } | null;
  headerTools?: React.ReactNode;
  family?: React.ReactNode; // a parent's players
  officialsPanel?: React.ReactNode; // an officials group's referees (its staff)
  officiating?: React.ReactNode; // an official's games and availability
  clubTeams?: string[]; // another organization viewed: its own League teams (🏀 Teams lists only those) // the old header's tools, built on the server
  teamTools?: { key: string; parts: Record<string, TeamParts | null> } | null; // the League parts of the teams on screen
  teamToolsLater?: Promise<{ key: string; parts: Record<string, TeamParts | null> } | null> | null; // their coached teams' parts, sent after the page
  prebuilt?: string[]; // those teams' ids
  orgCardsLater?: Promise<OrgCardItem[]> | null; // the League's own Home cards, after the page
  setup?: SetupView | null; // 📋 Get set up (ArenaLayout)
  orgCards?: OrgCardItem[]; // D: the organization picked (not the League): its Home's cards, as the menus' buttons
  orgCard?: React.ReactNode; // D: the open one's body (built on the server)
  cameFrom?: { slug: string; name: string } | null; // came by 🏆 League view from this organization's public view
  about?: PublicAbout | null; // its tagline, About, links and open registrations (Organization settings → Public page)
  orgPublic?: React.ReactNode; // D: the organization picked (not the League), as Public: its own public information
  who?: string | null; // D: who's logged in, under the name
  news?: React.ReactNode; // D: ✨ What's New (from the server)
  manageTeams?: React.ReactNode; // D: 🏀 Manage Teams' card (from the server)
  members?: React.ReactNode; // D: 👥 Manage Members' card (from the server)
  scheduler?: React.ReactNode; // D: 🛠 Scheduler's card (from the server)
  financials?: React.ReactNode; // D: 💰 Manage Financials' card (from the server)
  facilities?: React.ReactNode; // D: 🏟️ Manage Facilities' card (from the server)
  reports?: React.ReactNode; // D: 📊 Reports' card (from the server)
  programs?: React.ReactNode; // D: 📋 Manage Programs' card (from the server)
  hostDays?: React.ReactNode; // D: 🏟️ Game Days of the hosting sites they own or run (from the server)
  events?: { id: string; name: string; stage: string }[]; // D: the active Leagues (more than one: menus switch)
  eventHref?: string; // D: a League's link, its id appended
  rules?: LeagueRules[]; // D: the League's rules (menus)
  orgName?: string; // D: the header's title
  orgLogo?: string | null; // D: the header's logo
  orgColor?: string | null;
  coachNext?: Record<string, React.ReactNode>;
  parentNext?: Record<string, React.ReactNode>; // a Parent's At a Glance: each child's team's Next 10 days
  allTeams?: AllTeams; // every League team of theirs, Coach or Parent, with its own organization (⭐ My teams)
  seasonTeams?: SeasonTeam[]; // their Thunder teams in every season (team staff): ⭐ My teams, by season
  seasonGlance?: React.ReactNode; // a coach's Season teams not in this League: their cards on At a Glance (built on the server)
  byRole?: { coach: string[]; parent: string[] }; // D: My teams opens each as Coach or Parent // D's Coach At a Glance: each coached team's Next 10 days (from the server)
}) {
  const { next, last: before } = pickDays(league.schedule, today);
  const live = !!next && next.date === today && isLive(next, nowMin);
  // Today's scores once there are any; else the last Game Day's.
  const todayDone =
    next && next.date === today && next.games.some((g) => g.final)
      ? next
      : null;
  const last = todayDone ?? before;
  const unbeaten = league.groups
    .flatMap((g) => g.teams.map((t) => ({ ...t, group: g.label })))
    .filter((t) => t.w >= 2 && t.l === 0)
    .sort((a, b) => b.w - a.w || b.pi - a.pi)
    .slice(0, 12);
  const results = last ? last.games.filter((g) => g.final) : [];
  const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const mine = (
    <>
      <MyTeamsStrip
        teams={strip}
        today={today}
        nowMin={next?.date === today ? nowMin : null}
      />
    </>
  );
  const unbeatenNode = (
    <>
      {/* 🔥 Unbeaten: the teams with every game won (2 or more), most wins first. */}
      {unbeaten.length > 0 && (
        <section>
          <Heading
            emoji="🔥"
            title="Unbeaten"
            note={`${unbeaten.length} teams`}
          />
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2">
            {unbeaten.map((t) => (
              <span
                key={t.id}
                className={`flex shrink-0 items-center gap-2 rounded-full py-1 pr-3 pl-1 text-sm ring-1 ${tint(t.group).chip}`}
              >
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-black text-zinc-900 tabular-nums shadow-sm">
                  {t.w}–0
                </span>
                <TeamLink
                  id={t.id}
                  name={t.name}
                  className="font-semibold whitespace-nowrap"
                />
              </span>
            ))}
          </div>
        </section>
      )}
    </>
  );
  // Standings, REC and COMP each on its own (Earl, Dec 7): a card per grade, its leader showing; the table inside.
  const points = teamPoints(league.schedule); // points for and against, for the standings
  const standingsFor = (level: "COMP" | "REC") => {
    // Coed grades (1st Coed) on top, then the rest in order (Earl, Dec 8).
    const all = league.groups.filter((g) => g.level === level);
    const groups = [
      ...all.filter((g) => g.label.includes("Coed")),
      ...all.filter((g) => !g.label.includes("Coed")),
    ];
    if (!groups.length) return null;
    const short = (label: string) =>
      label.replace(new RegExp(` ${level}$`), "");
    return (
      <section id={`standings-${level.toLowerCase()}`} className="scroll-mt-16">
        <div
          className={`mb-3 flex items-center justify-between gap-2 rounded-2xl px-4 py-3 text-white shadow-md ${level === "COMP" ? "bg-gradient-to-r from-amber-500 to-orange-600" : "bg-gradient-to-r from-teal-600 to-cyan-700"}`}
        >
          <span>
            <span className="block text-[11px] font-bold tracking-[0.25em] uppercase opacity-80">
              Standings
            </span>
            <span className="text-2xl leading-none font-black tracking-tight uppercase italic">
              {level === "COMP" ? "🏆 Competitive" : "🏀 Recreational"}
            </span>
          </span>
          <span className="text-right text-xs font-semibold opacity-90">
            {groups.length} grades
            <br />
            {groups.reduce((n, g) => n + g.teams.length, 0)} teams
          </span>
        </div>
        <JumpTo
          rows={["Coed", "Boys", "Girls"]
            .map((gender) => ({
              label: gender,
              items: groups
                .filter((g) => g.label.includes(gender))
                .map((g) => ({
                  id: `grade-${slug(g.label)}`,
                  label: short(g.label).replace(` ${gender}`, ""),
                  tint: tint(g.label).chip,
                })),
            }))
            .filter((r) => r.items.length)}
        />
        <MineOrder
          className="grid gap-2"
          items={groups.map((g) => {
            const top = ranked(g.teams)[0];
            const t = tint(g.label);
            return {
              key: g.label,
              ids: g.teams.map((x) => x.id),
              node: (
                <MineDetails
                  id={`grade-${slug(g.label)}`}
                  ids={g.teams.map((x) => x.id)}
                  className={`${card} group scroll-mt-16 overflow-hidden`}
                >
                  <summary
                    className={`block cursor-pointer list-none px-4 py-3 [&::-webkit-details-marker]:hidden ${t.soft}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-sm font-bold ring-1 ${t.chip}`}
                      >
                        {short(g.label)}
                      </span>
                      <span className="text-xs text-zinc-500">
                        {g.teams.length} teams{" "}
                        <span className="inline-block transition group-open:rotate-90">
                          ›
                        </span>
                      </span>
                    </span>
                    {top && (top.w > 0 || top.l > 0) && (
                      <span className="mt-2 flex items-center justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate">
                          👑{" "}
                          <TeamLink
                            id={top.id}
                            name={top.name}
                            className="font-semibold"
                          />
                        </span>
                        <span className="shrink-0 font-bold tabular-nums">
                          {top.w}–{top.l}
                        </span>
                      </span>
                    )}
                  </summary>
                  <div className="px-4 pb-3">
                    <Standings group={g} follow={org} points={points} />
                  </div>
                </MineDetails>
              ),
            };
          })}
        />
      </section>
    );
  };
  // Boys and Girls (Earl, Dec 7): each its Schedule, Results and Standings, with grade and level chips (GenderView.tsx).
  const days = league.schedule ?? [];
  const sched = (gender: Gender) => (
    <GenderSchedule
      gender={gender}
      days={days}
      groups={league.groups}
      today={today}
    />
  );
  const stand = (gender: Gender) => (
    <GenderStandings
      gender={gender}
      groups={league.groups}
      org={org}
      points={points}
    />
  );
  const compNode = standingsFor("COMP");
  const recNode = standingsFor("REC");
  return (
    <ArenaLayout
      league={league}
      logo={logo}
      today={today}
      next={next}
      live={live}
      results={results}
      resultsTitle={todayDone ? "Today's scores" : "Latest results"}
      loggedIn={loggedIn}
      register={register}
      officials={officials}
      orgs={orgs}
      allOrgs={allOrgs}
      coachTree={coachTree}
      officialTrees={officialTrees}
      thunderTrees={thunderTrees}
      roles={roles}
      ownerGlance={ownerGlance}
      visible={visible}
      programs={programs}
      reports={reports}
      facilities={facilities}
      financials={financials}
      scheduler={scheduler}
      members={members}
      manageTeams={manageTeams}
      news={news}
      who={who}
      standing={standing}
      viewing={viewing}
      orgCards={orgCards}
      orgCardsLater={orgCardsLater}
      setup={setup}
      teamTools={teamTools}
      teamToolsLater={teamToolsLater}
      prebuilt={prebuilt}
      teamEdit={teamEdit}
      headerTools={headerTools}
      family={family}
      officiating={officiating}
      search={search}
      orgCard={orgCard}
      orgPublic={orgPublic}
      about={about}
      cameFrom={cameFrom}
      whoRoles={whoRoles}
      coachNext={coachNext}
      parentNext={parentNext}
      byRole={byRole}
      allTeams={allTeams ?? { ...byRole, home: {} }}
      seasonTeams={seasonTeams}
      seasonGlance={seasonGlance}
      events={events}
      eventHref={eventHref}
      rules={rules}
      orgName={orgName}
      orgLogo={orgLogo}
      orgColor={orgColor}
      gameDay={live || next?.date === today || !!todayDone}
      strip={strip}
      firstAt={firstAt}
      org={org}
      filters={{
        day: <LiveChips />,
        boys: <GenderFilter gender="Boys" groups={league.groups} />,
        girls: <GenderFilter gender="Girls" groups={league.groups} />,
      }}
      panels={{
        mine,
        live:
          live && next ? (
            <LiveNow day={next} groups={league.groups} nowMin={nowMin} />
          ) : null,
        watch: next ? (
          <Watch day={next} groups={league.groups} today={today} />
        ) : null,
        unbeaten: unbeaten.length ? unbeatenNode : null,
        games: next ? (
          <DaySchedule
            day={next}
            groups={league.groups}
            nowMin={nowMin}
            today={today}
          />
        ) : null,
        glance: (
          <GenderSchedule
            gender="All"
            days={days}
            groups={league.groups}
            today={today}
          />
        ),
        power: <PowerLeaders groups={league.groups} />,
        close: <Competitiveness days={days} groups={league.groups} />,
        clubs: <ClubTable days={days} groups={league.groups} names={clubs} />,
        results: results.length ? (
          <LiveResults
            days={days}
            groups={league.groups}
            today={today}
            title={todayDone ? "Today's scores" : "Results"}
          />
        ) : null,
        comp: compNode,
        rec: recNode,
        // Another organization viewed (Earl, Dec 21: Thunder's Owner saw the League's 152 teams): only its own.
        // An organization with no League teams (an officials group): no 🏀 Teams card (Earl, Dec 21).
        teams: clubTeams && clubTeams.length === 0 ? null : (
          <LeagueTeams
            groups={
              clubTeams
                ? league.groups.map((g) => ({ ...g, teams: g.teams.filter((t) => clubTeams.includes(t.id)) }))
                : league.groups
            }
            clubs={clubs}
          />
        ),
        gameDays: hostDays,
        officials: officialsPanel,
        bSched: sched("Boys"),
        bStand: stand("Boys"),
        gSched: sched("Girls"),
        gStand: stand("Girls"),
      }}
    />
  );
}

function Heading({
  emoji,
  title,
  note,
}: {
  emoji: string;
  title: string;
  note?: string;
}) {
  return (
    <h3 className="mb-2 flex items-baseline gap-2 px-1">
      <span aria-hidden>{emoji}</span>
      <span className="text-lg font-extrabold tracking-tight">{title}</span>
      {note && <span className="text-sm text-zinc-500">{note}</span>}
    </h3>
  );
}
