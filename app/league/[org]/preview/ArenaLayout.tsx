"use client";

// Preview D, "Arena" (Earl, Dec 7): a dark, broadcast-style page. A score ticker crawls across the top (it stops while
// touched so a team can be tapped); a scoreboard header (the League, the next Game Day, Your next game or the countdown,
// the search). Then two views: Game Day (that day's games by gym, Live, scores) and Season (results, To watch, Unbeaten,
// COMP and REC standings), the visitor's teams first in both. Game Day is the default on a Game Day, Season otherwise.
// Phones: a slim bar stays on top (the view switch and a chip per section, the one in view lit). PCs: the same as a menu
// down the left side. Any team name opens its team page at the top of the content, in place.
import type { PublicAbout } from "@/lib/public-about";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader as JobAidsPanel } from "../../../JobAidsDrop";
import { SupportLoader } from "../../../support/SupportDrop";
import LoginFlow from "../../../login/LoginFlow";
import { OrgSearchButton } from "../../../OrgSearch";
import VisibleTo, { VISIBLE, glanceVisible } from "./VisibleTo";
import type { Who } from "@/lib/visible-users";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import type { PublicDay, PublicGame, PublicLeague } from "@/lib/public-league";
import Countdown from "./Countdown";
import LeagueSearch from "./LeagueSearch";
import { TeamToolsContext, type TeamParts } from "./team-tools";
import type { StripTeam } from "./MyTeamsStrip";
import TeamLink, { onTeamPage } from "./TeamLink";
import TeamPage from "./TeamPage";
import TeamGlance from "./Glance";
import RulesLinks from "../../../RulesLinks";
import type { LeagueRules } from "@/lib/league-rules";
import type { SeasonTeam } from "@/lib/my-league-teams";
import YourNext from "./YourNext";
import {
  ROLE_NAME,
  pickRole,
  forgetRole,
  useMine,
  useViewRole,
  type ViewRole,
} from "./mine";
import type { Standing } from "@/lib/preview-standing";
import { byGrade, score, tint } from "./parts";
import OrgLogo from "../../../OrgLogo";
import LeagueSpotlight from "../../../login/[org]/LeagueSpotlight";
import { logout } from "../../../login/actions";
import { actAs } from "../../../act-as/actions";
import { Eye } from "../../../ViewAsButton";
import SetupCard from "../../../SetupCard";
import type { SetupView } from "@/lib/org-setup";

// The organization picked's Home cards (not the League; Earl, Dec 9), as the menus' buttons: its title, count and alert.
export type OrgCardItem = {
  key: string;
  title: string;
  count: ReactNode;
  alert: boolean;
  hidden?: boolean; // opened from a link, not a menu button (a Spring team's page, Dec 25)
  highlight?: boolean; // something good waiting (📝 Register Teams with events open; Dec 31): yellow, like What's New
};

// Every League team of a person's, as Coach and as Parent, with the organization it belongs to (team id → slug).
export type AllTeams = {
  coach: string[];
  parent: string[];
  home: Record<string, string>;
};
// An organization's role (org_roles) as See it as's choice.
const VIEW_OF: Record<string, ViewRole> = {
  Owner: "owner",
  Admin: "admin",
  Director: "director",
  Coach: "coach",
  Family: "parent",
};

export type SwitchOrg = {
  slug: string;
  name: string;
  logo: string | null;
  color?: string | null;
  group: string;
  owners?: { id: string; name: string }[]; // View as org (CourtCaptain staff): its Owners, each to View as
}; // group: its features ("CourtOrg + CourtSync")

type Key =
  | "mine"
  | "live"
  | "games"
  | "results"
  | "glance"
  | "power"
  | "close"
  | "clubs"
  | "watch"
  | "comp"
  | "rec"
  | "unbeaten"
  | "bSched"
  | "bStand"
  | "gSched"
  | "gStand"
  | "atGlance"
  | "teams"
  | "gameDays"
  | "officials";
type View = "me" | "day" | "season" | "boys" | "girls";

export default function ArenaLayout({
  org,
  league,
  logo,
  today,
  next,
  live,
  gameDay,
  loggedIn,
  register,
  officials,
  orgs,
  allOrgs = null,
  coachTree = null,
  officialTrees = null,
  thunderTrees = null,
  roles,
  results,
  resultsTitle,
  strip,
  firstAt,
  panels: given,
  ownerGlance,
  visible = {},
  programs = null,
  reports = null,
  facilities = null,
  financials = null,
  scheduler = null,
  members = null,
  manageTeams = null,
  news = null,
  who = null,
  viewing = null,
  orgCards: orgCardsNow = [],
  orgCardsLater = null,
  setup = null,
  teamTools = null,
  teamToolsLater = null,
  prebuilt = [],
  teamEdit = null,
  family = null,
  officiating = null,
  headerTools = null,
  search = null,
  orgCard = null,
  orgPublic = null,
  about = null,
  cameFrom = null,
  whoRoles = [],
  coachNext,
  parentNext,
  byRole,
  allTeams,
  seasonTeams = [],
  seasonGlance = null,
  events,
  eventHref,
  rules,
  orgName,
  orgLogo,
  orgColor,
  filters,
}: {
  org: string;
  league: PublicLeague;
  logo: string | null;
  today: string;
  next: PublicDay | null;
  live: boolean;
  gameDay: boolean;
  loggedIn: boolean; // bottom of the menus: Log in, else Log out
  register: boolean; // team registration open: Register a team, top right of the header
  officials: boolean; // taking applications to officiate: Become an official, under it
  orgs: SwitchOrg[]; // the person's organizations: more than one, the logo opens a list to switch
  allOrgs?: SwitchOrg[] | null; // CourtCaptain staff (Earl, Dec 31): every organization, under View as org
  coachTree?: ViewAsSeason[] | null; // CourtCaptain staff (Earl, Jan 1): the League's coaches by Season, grade, then team, under View as coach
  officialTrees?: Record<string, ViewAsGroup[]> | null; // CourtCaptain staff (Earl, Jan 1): each officials group's officials by level
  thunderTrees?: { coach: ViewAsSeason[]; parent: ViewAsSeason[] } | null; // CourtCaptain staff (Earl, Jan 1): Thunder's coaches and parents by grade, then team
  roles: ViewRole[]; // logged in: See it as (their roles here, plus Public), on the Next Game Day row
  results: PublicGame[];
  resultsTitle: string;
  strip: StripTeam[];
  firstAt: number | null;
  panels: Omit<Record<Key, ReactNode>, "atGlance">;
  visible?: Record<string, Who[]>; // 👁 Visible to (for development): who sees each card, by name (from the server)
  ownerGlance: ReactNode; // At a Glance for an Owner or Admin (built on the server)
  whoRoles?: {
    label: string;
    slug: string | null;
    items: { name: string; role: string }[];
  }[]; // the name tapped open: their organizations and roles in each (built on the server)
  standing?: Standing[]; // each organization they run, with their highest role there (Owner covers it all); See it as switches between them
  viewing?: string | null; // the organization being viewed (?as=): their role there is See it as's first button
  orgCards?: OrgCardItem[]; // the organization picked (not the League): its Home's cards as the menus' buttons (?manage=org-<key>)
  search?: { org: string; name: string } | null; // 🔍 the organization viewed (its Owners, Admins and Directors; checked on the server)
  officiating?: ReactNode; // 🦓 an official's games and availability (the Official view), built on the server
  family?: ReactNode; // 👪 a parent's players (CourtPlayers registrations; FamilyPlayers), built on the server
  headerTools?: ReactNode; // ✓ Check-in, 💬, 🔔, ?, Share, ⚙️, Officials Scheduler (AppHeader's OrgHeaderTools)
  teamEdit?: { key: string; node: ReactNode } | null; // ⚙️ the Staff or Roster card being managed (?edit=), built on the server
  teamTools?: { key: string; parts: Record<string, TeamParts | null> } | null; // the League parts of the teams on screen (?tools=)
  teamToolsLater?: Promise<{
    key: string;
    parts: Record<string, TeamParts | null>;
  } | null> | null; // their coached teams', sent after the page
  prebuilt?: string[]; // those teams' ids (never asked for in the address)
  orgCardsLater?: Promise<OrgCardItem[]> | null; // the League's own Home cards, sent after the page (Earl, Dec 21: they took seconds)
  setup?: SetupView | null; // 📋 Get set up: the viewed organization's first steps (its staff only; Earl, Dec 31)
  orgCard?: ReactNode; // the open one's body, built on the server
  cameFrom?: { slug: string; name: string } | null; // came by 🏆 League view from this organization: ← Back to it
  orgPublic?: ReactNode; // the organization picked (not the League), seen as Public: its own public information on top
  about?: PublicAbout | null; // the viewed organization's tagline, About, links and open registrations (Earl, Dec 27)
  who?: string | null; // the logged-in person's name, under the organization's name
  scheduler?: ReactNode; // 🛠 Scheduler / Game Scheduler: the app's Scheduler for this League (its Admins and Schedulers; built on the server)
  news?: ReactNode; // ✨ What's New under Log out: the releases for their roles (built on the server)
  manageTeams?: ReactNode; // 🏀 Manage Teams: the app's Teams card for the League (its Admins and Directors with Teams; built on the server)
  members?: ReactNode; // 👥 Manage Members: the app's Members card for the League (Staff, Coaches, Officials; built on the server)
  financials?: ReactNode; // 💰 Manage Financials: the app's Financials card (the League's Owners only; built on the server)
  facilities?: ReactNode; // 🏟️ Manage Facilities: the app's Facilities card (the League's facilities staff; built on the server)
  reports?: ReactNode; // 📊 Reports: the app's Reports card (Officiating Report, Game Day Report; built on the server)
  programs?: ReactNode; // 📋 Manage Programs: the app's Programs card (the League's Admins only; built on the server)
  events: { id: string; name: string; stage: string }[]; // the events (Leagues) at any stage: the menus list them, the others switch
  eventHref: string; // a League's link, its id appended
  rules: LeagueRules[]; // 📖 Rules in the menus, under the League's view
  orgName: string; // the header's title (Scenic City Basketball)
  orgLogo: string | null; // the header's logo (the event's own, `logo`, sits above Event in the menus)
  orgColor: string | null;
  coachNext: Record<string, ReactNode>;
  parentNext: Record<string, ReactNode>; // a Parent's At a Glance: each child's team's Next 10 days (built on the server)
  allTeams: AllTeams; // every League team of theirs (Coach, Parent) with its own organization: ⭐ My teams
  seasonTeams?: SeasonTeam[]; // their Thunder teams in every season (team staff; Earl, Dec 24): ⭐ My teams, by season
  seasonGlance?: ReactNode; // a coach's Season teams not in this League (Earl, Dec 24): their cards on At a Glance
  byRole: { coach: string[]; parent: string[] }; // the person's teams as a coach and as a parent (My teams opens each so) // Coach At a Glance: each coached team's Next 10 days (built on the server)
  filters: Partial<Record<View, ReactNode>>; // one filter per view, frozen on top while scrolling (Live, Boys, Girls)
}) {
  const { ids, own } = useMine();
  // ⭐ My teams in the menus: their own first, then followed; a tap opens the team's page.
  // ⭐ My teams: every team of theirs whatever See it as shows (coached and their children's, Earl Dec 8), then followed ones.
  const allOwn = new Set([
    ...own,
    ...byRole.coach,
    ...byRole.parent,
    ...allTeams.coach,
    ...allTeams.parent,
  ]);
  const myTeams = [
    ...strip.filter((t) => allOwn.has(t.id)).sort(byGrade),
    ...strip.filter((t) => ids.has(t.id) && !allOwn.has(t.id)).sort(byGrade),
  ];
  // Logged in: At a Glance first (Earl, Dec 8); else Game Day: Live, any other day: Season (also when seen as Public).
  const [picked, setView] = useState<View>(
    loggedIn && roles.length > 0 ? "me" : gameDay ? "day" : "season",
  );
  const role = useViewRole(roles);
  const staff = role === "owner" || role === "admin" || role === "director";
  // The organization being viewed (Earl, Dec 9): picked under ☰ My orgs; its link keeps the event.
  const asHref = (slug: string) =>
    `/league/${org}/preview?l=${league.id}&as=${encodeURIComponent(slug)}`;
  const glanceOn = loggedIn && roles.length > 0 && role !== "public";
  // ⭐ Follower view (Earl, Dec 21): a device that follows teams (☆) and isn't logged in (or sees it as the Public) gets an
  // At a Glance of those teams, each as the public sees it.
  const followed = strip
    .filter((t) => ids.has(t.id) && !own.has(t.id))
    .map((t) => t.id);
  const followerOn = !glanceOn && followed.length > 0;
  // A follower lands on their teams once the device's follows are read (not after they picked a view themselves).
  const pickedByHand = useRef(false);
  useEffect(() => {
    if (followerOn && !loggedIn && !pickedByHand.current) setView("me");
  }, [followerOn, loggedIn]);
  // At a Glance: an Owner's or Admin's the League's summary (from the server), a Coach's or Parent's their teams.
  const panels: Record<Key, ReactNode> = {
    ...given,
    // 🏀 Teams: below the summary only for a hosting site's Owner or Admin; the League's own staff have 🏀 Manage Teams
    // in the menus in its place (Earl, Dec 8).
    teams: glanceOn && staff && !manageTeams ? given.teams : null,
    // 🦓 Officials (Earl, Dec 21): an officials group's referees, above Teams, for its staff (the card checks who).
    officials: glanceOn && staff ? (given.officials ?? null) : null,
    gameDays: glanceOn && staff ? given.gameDays : null, // 🏟️ Game Days: an Owner's or Admin's of a hosting site, below Teams
    atGlance: !glanceOn ? (
      followerOn ? (
        <TeamGlance
          org={org}
          programId={league.id}
          teams={strip}
          today={today}
          role="follower"
          all={followed}
        />
      ) : null
    ) : staff ? (
      ownerGlance
    ) : (
      <>
        {/* 🦓 Official view (Earl, Dec 21): their games and availability first. */}
        {role === "official" && officiating}
        {/* 👪 Family view (Earl, Dec 21): a parent's own players first, each with their team (as My dashboard). */}
        {role === "parent" && family}
        {/* A Spring-only coach's teams (Earl, Dec 24), and any other coached team of theirs in another Season. */}
        {role === "coach" && seasonGlance}
        {(role !== "official" ||
          byRole.coach.length + byRole.parent.length > 0) &&
          !(role === "coach" && seasonGlance && byRole.coach.length + byRole.parent.length === 0) && (
          <TeamGlance
            org={org}
            programId={league.id}
            teams={strip}
            today={today}
            role={role === "parent" ? "parent" : "coach"}
            // Every one of their teams gets its Next 10 days (Earl, Dec 21: a coach's team in the Parent view had only Next
            // game): this role's own first, their other role's for the rest.
            next10={
              role === "parent"
                ? { ...coachNext, ...parentNext }
                : { ...parentNext, ...coachNext }
            }
            all={[...byRole.coach, ...byRole.parent]}
          />
        )}
      </>
    ),
  };
  const [team, setTeam] = useState<string | null>(null);
  // A name tapped inside a section: its team opens right under that row (`wrap`, put in after `anchor`).
  const [spot, setSpot] = useState<{
    id: string;
    anchor: Element;
    wrap: HTMLElement;
    host: HTMLElement;
  } | null>(null);
  const spotRef = useRef(spot);
  useEffect(() => {
    spotRef.current = spot;
  }, [spot]);
  const anchor = spot?.anchor;
  const wrap = spot?.wrap;
  useEffect(() => {
    if (!anchor || !wrap) return;
    // Its row gone (a filter changed): close it.
    const mo = new MutationObserver(() => {
      if (!anchor.isConnected) setSpot(null);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      wrap.remove();
    };
  }, [anchor, wrap]);
  const [here, setHere] = useState<Key | null>(null);
  // A PC (lg and up): Your next game and the search sit at the top of the left menu; on a phone, in the header.
  const wide = useSyncExternalStore(
    (fn) => {
      const m = window.matchMedia("(min-width: 1024px)");
      m.addEventListener("change", fn);
      return () => m.removeEventListener("change", fn);
    },
    () => window.matchMedia("(min-width: 1024px)").matches,
    () => false,
  );
  // Phone menu: Boys and Girls fold open to their sections (the view on screen starts open).
  const [openV, setOpenV] = useState<Set<View>>(new Set());
  const top = useRef<HTMLDivElement>(null);
  // The phone bar's height, for the Boys and Girls filters that stay on top just under it (0 on a PC, where it's hidden).
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const set = () =>
      document.documentElement.style.setProperty(
        "--arena-bar",
        `${el.offsetHeight}px`,
      );
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty("--arena-bar");
    };
  }, []);
  // Opens a Manage card (or the Scheduler) on the right in place of the view; again closes it.
  const [rolesOpen, setRolesOpen] = useState(false);
  const [viewAsOpen, setViewAsOpen] = useState(false); // CourtCaptain's View as org list, opened in place
  const [coachesOpen, setCoachesOpen] = useState(false); // CourtCaptain's View as coach list (the League's row), opened in place
  const [officialsOpen, setOfficialsOpen] = useState<string | null>(null); // the officials group whose View as official list is open
  const [thunderOpen, setThunderOpen] = useState<"coach" | "parent" | null>(null); // Thunder's View as coach or parent list
  const openManage = (k: NonNullable<typeof manage>) => {
    setMenu(false);
    setTeam(null);
    setSpot(null);
    setRulesOpen(false);
    setManage(manage === k ? null : k);
    toTop();
  };
  const toTop = () =>
    setTimeout(
      () => top.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50,
    );
  useEffect(
    () =>
      onTeamPage((id, from) => {
        const panel = from?.closest<HTMLElement>("[data-team-expand]");
        if (!from || !panel) {
          // The ticker: the team opens at the top of the content (the same team again closes it; no Close button).
          setSpot(null);
          setTeam((t) => (t === id ? null : id));
          toTop();
          return;
        }
        setTeam(null);
        const cur = spotRef.current;
        // An opponent tapped inside the open team: it opens right under its own row in the same list (Earl, Dec 8), the
        // open one closing; not in that list: it takes the open team's place.
        let moved: Element | null = null;
        if (cur && cur.wrap.contains(from)) {
          const list = cur.anchor.parentElement;
          const own = [
            ...(list?.querySelectorAll<HTMLElement>(
              `[data-team="${CSS.escape(id)}"]`,
            ) ?? []),
          ].find((x) => !cur.wrap.contains(x));
          moved = own?.closest("tr, li") ?? null;
          if (!moved || moved.parentElement !== list)
            return setSpot({ ...cur, id });
        }
        const anchor = moved ?? rowOf(from, panel, id);
        if (cur && cur.anchor === anchor && cur.id === id) return setSpot(null); // the same name again closes it
        const tr = anchor.tagName === "TR";
        const wrap = document.createElement(
          tr ? "tr" : anchor.tagName === "LI" ? "li" : "div",
        );
        let host = wrap;
        if (tr) {
          host = document.createElement("td");
          (host as HTMLTableCellElement).colSpan = 99;
          wrap.appendChild(host);
        } else {
          wrap.style.gridColumn = "1 / -1";
          wrap.style.flexBasis = "100%";
        }
        anchor.after(wrap);
        setSpot({ id, anchor, wrap, host });
        setTimeout(
          () => wrap.scrollIntoView({ behavior: "smooth", block: "nearest" }),
          80,
        );
      }),
    [],
  );

  const d = next ? new Date(`${next.date}T12:00:00Z`) : null;
  const dayName = d
    ? d.toLocaleDateString("en-US", {
        timeZone: "UTC",
        month: "short",
        day: "numeric",
      })
    : "";
  const label: Record<Key, string> = {
    mine: "⭐ My teams",
    live: "🔴 Live",
    games: next?.date === today ? "Games" : `Games · ${dayName}`,
    results: resultsTitle === "Today's scores" ? "Scores" : "Results",
    glance: "📅 League Schedule",
    power: "⚡ Power Index",
    close: "⚖️ Close games",
    clubs: "🏛️ Clubs",
    watch: "👀 To watch",
    unbeaten: "🔥 Unbeaten",
    comp: "🏆 COMP",
    rec: "📊 REC",
    bSched: "📅 Schedule",
    bStand: "📊 Standings",
    gSched: "📅 Schedule",
    gStand: "📊 Standings",
    atGlance: "At a Glance",
    teams: "🏀 Teams",
    gameDays: "🏟️ Game Days",
    officials: "🦓 Officials",
  };
  // The views: Live only on a Game Day (and the default then), else Season; Boys and Girls always.
  // Logged in (and not seeing it as Public): At a Glance first, for their role.
  const views: View[] = [
    ...(glanceOn || followerOn ? (["me"] as View[]) : []),
    ...(gameDay
      ? (["day", "season", "boys", "girls"] as View[])
      : (["season", "boys", "girls"] as View[])),
  ];
  const view: View = views.includes(picked)
    ? picked
    : gameDay
      ? "day"
      : "season";
  const viewName: Record<View, string> = {
    me: "At a Glance",
    day: "🔴 Live",
    season: league.name, // the League on screen (Winter (26/27)), not "Season"
    boys: "Boys",
    girls: "Girls",
  };
  const order: Record<View, Key[]> = {
    me: ["atGlance", "officials", "teams", "gameDays"],
    day: live ? ["live", "games", "results"] : ["games", "results"],
    season: ["glance", "watch", "power", "close", "clubs"],
    boys: ["bSched", "bStand"],
    girls: ["gSched", "gStand"],
  };
  const keys = order[view].filter(
    (k) => panels[k] !== null && panels[k] !== undefined,
  );

  useEffect(() => {
    // The section in view: the last one whose top has passed under the bar.
    const onScroll = () => {
      let cur: Key | null = null;
      for (const k of keys) {
        const el = document.getElementById(`arena-${k}`);
        if (el && el.getBoundingClientRect().top < 140) cur = k;
      }
      setHere(cur);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [keys.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const [menu, setMenu] = useState(false);
  // The League's Home cards come after the page (orgCardsLater): their buttons appear once they're read.
  const [laterCards, setLaterCards] = useState<OrgCardItem[] | null>(null);
  useEffect(() => {
    if (!orgCardsLater) return; // nothing sent after the page
    let live = true;
    // What arrives from the server only has a bare then(): wrapped first, so .catch works.
    Promise.resolve(orgCardsLater)
      .then((l) => {
        if (live) setLaterCards(l);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [orgCardsLater]);
  const orgCards = orgCardsNow.length ? orgCardsNow : (laterCards ?? []);
  const [rulesOpen, setRulesOpen] = useState(false);
  // 📋 Manage Programs / 🏟️ Manage Facilities: that app card in the content, in place of the view.
  const asked = useSearchParams().get("manage");
  const [manage, setManage] = useState<
    | null
    | "login"
    | "reports"
    | "programs"
    | "facilities"
    | "financials"
    | "manageTeams"
    | "members"
    | "scheduler"
    | "jobAids"
    | "news"
    | "support"
    | `org-${string}`
  >(() => {
    // Reloaded with a card open (?manage=): it stays open.
    const k = asked;
    return k && serverCard(k)
      ? (k as (typeof SERVER_CARDS)[number] | `org-${string}`)
      : null;
  });
  // Switched to Coach, Parent or Public: a staff card open closes (Log in and the help cards stay).
  const [seenRole, setSeenRole] = useState(role);
  if (seenRole !== role) {
    setSeenRole(role);
    if (
      !staff &&
      manage &&
      manage !== "login" &&
      manage !== "news" &&
      manage !== "support" &&
      manage !== "jobAids"
    )
      setManage(null);
  }
  const programsOpen = manage !== null;
  // The Manage cards are built on the server only when open (Earl, Dec 9: fast loading): the open one goes in the address
  // (?manage=), which asks the server for just that card; closed, it's taken out.
  const router = useRouter();
  // ☰ My orgs (Earl, Dec 9: no white Loading page): the page stays as it is while the picked organization's data comes,
  // then changes in place; any open Manage card closes and See it as starts on their first role there.
  const [switching, startSwitch] = useTransition();
  const switchOrg = (slug: string, keepRole = false, from?: string) => {
    setMenu(false);
    setManage(null);
    setTeam(null);
    setSpot(null);
    startSwitch(() => {
      if (!keepRole) forgetRole();
      router.push(
        asHref(slug) + (from ? `&from=${encodeURIComponent(from)}` : ""),
        { scroll: false },
      );
    });
  };
  // An organization (not the League) seen as Public (Earl, Dec 9): only its own information and teams; 🏆 League view
  // opens the League's public page.
  const orgOnly = !!orgPublic && role === "public";
  // An open team folds back up (Earl, Dec 9): ▲ Close at its top right.
  const closeTeam = (close: () => void) => (
    <div className="mb-2 flex justify-end">
      <button
        type="button"
        onClick={close}
        className="rounded-full bg-zinc-100 px-3 py-1.5 text-sm font-semibold text-zinc-700 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-200"
      >
        ▲ Close
      </button>
    </div>
  );
  // 🏆 League view in the menus: the public view of an organization, and anyone logged in viewing an organization other
  // than the League (Earl, Dec 9: a Thunder parent lands on Thunder, the League one tap away).
  const toLeague = orgOnly || (!!viewing && viewing !== org);
  const leagueButton = (big: boolean) => (
    <button
      type="button"
      onClick={() => switchOrg(org, true, viewing ?? undefined)}
      className={`block w-full rounded-xl bg-amber-400 px-3 text-left font-bold text-black shadow hover:bg-amber-300 ${big ? "py-2.5 text-base" : "py-2 text-sm"}`}
    >
      🏆 League view
      <span className="block text-xs font-semibold text-black/60">
        {league.name}: schedule, scores and standings
      </span>
    </button>
  );
  const [fetching, fetchCard] = useTransition();
  // 🛠 The open team's own tools (staff, not the public): its id in the address (?tools=), so the server builds them.
  // The teams on screen asking for their League parts (each team page in the Coach view; team-tools.tsx), counted (a
  // team can show twice); their ids, sorted, go in the address (?tools=) so the server builds them.
  const [wanted, setWanted] = useState<Record<string, number>>({});
  const want = useCallback((id: string) => {
    setWanted((w) => ({ ...w, [id]: (w[id] ?? 0) + 1 }));
    return () =>
      setWanted((w) => {
        const n = (w[id] ?? 0) - 1;
        const next = { ...w };
        if (n > 0) next[id] = n;
        else delete next[id];
        return next;
      });
  }, []);
  // ⚙️ A team's Staff or Roster being managed ("<id>:staff"), in the address (?edit=) so the server builds that card.
  const [edit, setEdit] = useState<string | null>(null);
  const [fetchingEdit, fetchEdit] = useTransition();
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if ((p.get("edit") ?? null) === edit) return;
    if (edit) p.set("edit", edit);
    else p.delete("edit");
    fetchEdit(() => router.replace(`?${p.toString()}`, { scroll: false }));
  }, [edit, router]);
  // Speed (Earl, Dec 21): every team's parts are kept once they came (a team scrolling out and back in, or a team
  // opened again, asks nothing); their coached teams' come with the page (teamToolsLater). Only a team not had yet goes in
  // the address (?tools=), which rebuilds the page; nothing is taken out of it (that rebuilt it too).
  const [had, setHad] = useState<Record<string, TeamParts | null>>({});
  const [hadKey, setHadKey] = useState<string | null>(null);
  if (teamTools && teamTools.key !== hadKey) {
    setHadKey(teamTools.key);
    setHad((h) => ({ ...h, ...teamTools.parts }));
  }
  useEffect(() => {
    if (!teamToolsLater) return;
    let live = true;
    Promise.resolve(teamToolsLater)
      .then((r) => {
        if (live && r) setHad((h) => ({ ...r.parts, ...h }));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [teamToolsLater]);
  const toolsFor =
    Object.keys(wanted)
      .filter((id) => !(id in had) && !prebuilt.includes(id))
      .sort((a, b) => Number(a) - Number(b))
      .slice(0, 8)
      .join(",") || null;
  const [, fetchTools] = useTransition();
  useEffect(() => {
    if (!toolsFor) return;
    const p = new URLSearchParams(window.location.search);
    if ((p.get("tools") ?? null) === toolsFor) return;
    p.set("tools", toolsFor);
    fetchTools(() => router.replace(`?${p.toString()}`, { scroll: false }));
  }, [toolsFor, router]);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const want = manage && serverCard(manage) ? manage : null;
    if ((p.get("manage") ?? null) === want) return;
    if (want) p.set("manage", want);
    else p.delete("manage");
    fetchCard(() => router.replace(`?${p.toString()}`, { scroll: false }));
  }, [manage, router]);
  // Scroll to a section (switching view first if it's in the other one); `grade`: a grade's card inside it, opened.
  const go = (k: Key, v: View = view, grade?: string) => {
    setTeam(null);
    setSpot(null);
    setMenu(false);
    setView(v);
    setTimeout(() => {
      const el = document.getElementById(grade ?? `arena-${k}`);
      if (el instanceof HTMLDetailsElement) el.open = true;
      // A grade inside a closed card (COMP or REC): open the cards around it too.
      for (
        let p = el?.parentElement?.closest("details");
        p;
        p = p.parentElement?.closest("details")
      )
        p.open = true;
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  };
  // ⭐ My teams: a tap opens the team as the person stands with it: a team they coach in Coach's At a Glance, their
  // child's in Parent's (the role switched, the team's card opened), any other (followed) its public team page on top.
  const openTeam = (id: string) => {
    setMenu(false);
    setRulesOpen(false);
    setManage(null);
    setSpot(null);
    const as: ViewRole | null =
      byRole.coach.includes(id) && roles.includes("coach")
        ? "coach"
        : byRole.parent.includes(id) && roles.includes("parent")
          ? "parent"
          : null;
    // A team of theirs in another organization (Earl, Dec 10: a Thunder coach is Coach in Thunder): that organization's
    // page, as its Coach or Parent, the team's card opened (?team=).
    const home = allTeams.home[id];
    const there: ViewRole | null = allTeams.coach.includes(id)
      ? "coach"
      : allTeams.parent.includes(id)
        ? "parent"
        : null;
    if (!as && there && home && home !== (viewing ?? org)) {
      setTeam(null);
      pickRole(there);
      startSwitch(() =>
        router.push(`${asHref(home)}&team=${encodeURIComponent(id)}`, {
          scroll: false,
        }),
      );
      return;
    }
    if (!as) {
      setTeam((t) => (t === id ? null : id)); // the same team again closes it
      toTop();
      return;
    }
    setTeam(null);
    pickRole(as);
    setView("me");
    setTimeout(() => {
      const el = document.getElementById(`glance-${id}`);
      if (el instanceof HTMLDetailsElement) el.open = true;
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };
  // Their teams in other seasons: those not already listed under the League on screen, grouped by season (in order).
  const shownIds = new Set(myTeams.map((t) => t.id));
  const otherSeasons = [
    ...seasonTeams
      .filter((t) => !t.leagueTeam || !shownIds.has(t.leagueTeam))
      .reduce((m, t) => m.set(t.season, [...(m.get(t.season) ?? []), t]), new Map<string, SeasonTeam[]>()),
  ];
  const myMenu = (
    <div>
      {/* By season (Earl, Dec 24): the League on screen's teams first, then their teams in other seasons (Spring),
          each opening its team page, so a coach sees which season's team they're looking at. */}
      <p className="mb-1 px-3 text-[11px] font-bold tracking-[0.2em] text-amber-400 uppercase">⭐ My teams</p>
      <p className="mb-0.5 truncate px-3 text-[11px] font-semibold text-white/50">{league.name}</p>
      {myTeams.length ? (
        <div className="flex flex-col gap-0.5">
          {myTeams.map((t) => {
            const as =
              byRole.coach.includes(t.id) || allTeams.coach.includes(t.id)
                ? "Coach"
                : byRole.parent.includes(t.id) || allTeams.parent.includes(t.id)
                  ? "Parent"
                  : null;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => openTeam(t.id)}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left text-sm font-semibold transition ${team === t.id ? "bg-white text-black" : "text-white/85 hover:bg-white/10"}`}
              >
                <span
                  className={`size-2 shrink-0 rounded-full ${tint(t.group).bar}`}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{t.name}</span>
                {as && (
                  <span className="shrink-0 rounded-full bg-white/10 px-1.5 text-[9px] font-bold text-white/60 uppercase">
                    {as}
                  </span>
                )}
                <span
                  className={`shrink-0 text-xs tabular-nums ${team === t.id ? "text-black/50" : "text-white/50"}`}
                >
                  {t.w}–{t.l}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="px-3 text-xs text-white/50">
          Tap ☆ on any team to keep it here.
        </p>
      )}
      {otherSeasons.map(([season, teams]) => (
        <div key={season} className="mt-2">
          <p className="mb-0.5 truncate px-3 text-[11px] font-semibold text-white/50">{season}</p>
          <div className="flex flex-col gap-0.5">
            {teams.map((t) => (
              <Link
                key={t.id}
                href={t.as === "Coach" ? `/league/${org}/preview?as=thunder&manage=org-team-${t.id}` : `/league/${org}/preview?as=thunder`}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left text-sm font-semibold text-white/85 transition hover:bg-white/10"
              >
                <span className={`size-2 shrink-0 rounded-full ${tint(t.gender).bar}`} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{t.name}</span>
                <span className="shrink-0 rounded-full bg-white/10 px-1.5 text-[9px] font-bold text-white/60 uppercase">{t.as}</span>
                <span className="shrink-0 text-xs text-white/40">No games yet</span>
              </Link>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
  const shows = (k: Key) => panels[k] !== null && panels[k] !== undefined;
  const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  // A standings item's grades, for the ☰ menu: COMP or REC (Boys and Girls), or a gender's (COMP and REC).
  const gradesOf = (k: Key) => {
    const gender = k === "bStand" ? "Boys" : k === "gStand" ? "Girls" : null;
    const lv = k === "comp" ? "COMP" : k === "rec" ? "REC" : null;
    if (!gender && !lv) return [];
    return league.groups
      .filter((g) =>
        lv
          ? g.level === lv
          : g.label.includes(gender!) || g.label.includes("Coed"),
      )
      .map((g) => ({
        id: `grade-${slug(g.label)}`,
        label: lv
          ? g.label.replace(` ${lv}`, "")
          : g.label.replace(` ${gender}`, ""),
      }));
  };
  const pickView = (v: View) => {
    pickedByHand.current = true;
    setRulesOpen(false);
    setManage(null);
    setView(v);
    setTeam(null);
    setSpot(null);
    toTop();
  };

  // 🔍 The organization's search, always open (Earl, Dec 21: a box, not a button), above ⭐ My teams: its Owners, Admins
  // and Directors find people, players (also by parents) and teams; each search checked on the server. It takes the
  // place of the League's own team and player search for them.
  const staffSearch = loggedIn && search && (
    <div className="rounded-2xl bg-white p-3 text-zinc-900 shadow-lg dark:bg-zinc-900 dark:text-white">
      <OrgSearchButton org={search.org} orgName={search.name} bare />
    </div>
  );
  const nextAndSearch = (
    <>
      <YourNext
        teams={strip}
        today={today}
        live={live}
        fallback={!live && firstAt ? <Countdown at={firstAt} /> : null}
      />
      {!staffSearch && (
        <div className="mt-4">
          <LeagueSearch org={org} programId={league.id} today={today} />
        </div>
      )}
    </>
  );
  // Coach / Admin login at the bottom of both menus (as the public League page's Log in); logged in: back to the app.
  // Log in or Log out at the bottom of both menus (logged out, back on the public League page).
  const [leaving, leave] = useTransition();
  const login = loggedIn ? (
    <button
      type="button"
      disabled={leaving}
      onClick={() =>
        leave(async () => {
          await logout();
          // Stay on this page (Earl, Dec 9): it reloads as the public sees it.
          window.location.replace(`/league/${org}/preview?l=${league.id}`);
        })
      }
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 px-3 py-2.5 text-sm font-bold text-white ring-1 ring-white/15 hover:bg-white/20 disabled:opacity-50"
    >
      {leaving ? "Logging out…" : "Log out"}
    </button>
  ) : (
    // Logged out (Earl, Dec 9): Log in right here, on a card on the right; once in, this page again, logged in.
    <button
      type="button"
      aria-pressed={manage === "login"}
      onClick={() => openManage("login")}
      className={`flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold ${manage === "login" ? "bg-white text-black" : "bg-amber-400 text-black hover:bg-amber-300"}`}
    >
      🔐 Log in
    </button>
  );
  // ✨ What's New and ❓ Support under Log out (Earl, Dec 8), logged in: each opens on a card on the right.
  const helpLinks = loggedIn && (
    <div className="space-y-2">
      {(
        [
          ["news", "✨ What's New", news],
          ["support", "❓ Support", true],
        ] as const
      ).map(
        ([k, label, on]) =>
          on && (
            <button
              key={k}
              type="button"
              aria-pressed={manage === k}
              onClick={() => openManage(k)}
              className={`flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold ring-1 ring-white/15 ${manage === k ? "bg-white text-black" : "text-white hover:bg-white/10"}`}
            >
              {label}
            </button>
          ),
      )}
      {/* The old view for this visit (Earl, Dec 21): /classic opens it and records the switch (lib/classic-view.ts). */}
      <a
        href={`/classic?org=${encodeURIComponent(viewing ?? org)}`}
        className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-white/70 ring-1 ring-white/10 hover:bg-white/10"
      >
        ↩ Classic view
      </a>
    </div>
  );
  // Owner or Admin (as seen in See it as): straight to the League's tools.
  // Staff: 📋 Manage Programs (the app's Programs card, every program past and coming, opened in the content in place of
  // the view; again closes it), then 🛠 Scheduler.
  // Only while seen as Owner, Admin or Director (Earl, Dec 9): a Coach or Parent sees none of the organization's cards.
  const adminLinks = staff && (
    <div className="space-y-2">
      {/* The organization picked (not the League; Earl, Dec 9): its Home's cards, each opening on the card on the right. */}
      {orgCards.filter((c) => !c.hidden).map((c) => (
        <button
          key={c.key}
          type="button"
          aria-pressed={manage === `org-${c.key}`}
          onClick={() => openManage(`org-${c.key}`)}
          className={`flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold ring-1 ${c.alert ? "ring-red-400/60" : "ring-white/15"} ${manage === `org-${c.key}` ? "bg-white text-black" : c.highlight ? "bg-amber-400 text-black hover:bg-amber-300" : "text-white hover:bg-white/10"}`}
        >
          <span
            className={
              c.alert && manage !== `org-${c.key}` ? "text-red-300" : ""
            }
          >
            {c.title}
          </span>
          {c.count != null && c.count !== "" && (
            <span className="font-medium opacity-60">({c.count})</span>
          )}
        </button>
      ))}
      {(
        [
          ["reports", "📊 Reports", reports],
          ["programs", "📋 Manage Programs", programs],
          ["facilities", "🏟️ Manage Facilities", facilities],
          ["financials", "💰 Manage Financials", financials],
          ["manageTeams", "🏀 Manage Teams", manageTeams],
          ["members", "👥 Manage Members", members],
          ["scheduler", "🛠 Scheduler", scheduler],
        ] as const
      ).map(
        ([k, label, node]) =>
          node && (
            <button
              key={k}
              type="button"
              aria-pressed={manage === k}
              onClick={() => openManage(k)}
              className={`flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold ring-1 ring-white/15 ${manage === k ? "bg-white text-black" : "text-white hover:bg-white/10"}`}
            >
              {label}
            </button>
          ),
      )}
    </div>
  );
  // 📖 Rules, under the League's view in both menus: its rules on a card at the top of the content, open.
  const rulesItem = (big: boolean) =>
    rules.length > 0 && (
      <button
        type="button"
        onClick={() => {
          setMenu(false);
          setTeam(null);
          setSpot(null);
          setView("season");
          setRulesOpen(true);
          toTop();
        }}
        className={
          big
            ? `block w-full rounded-xl px-3 py-2.5 text-left text-base font-semibold ${rulesOpen ? "bg-white text-black" : "text-white hover:bg-white/10"}`
            : `rounded-xl px-3 py-1.5 text-left text-sm font-semibold transition ${rulesOpen ? "bg-white text-black" : "text-white/75 hover:bg-white/10 hover:text-white"}`
        }
      >
        📖 Rules
      </button>
    );
  // Other active Leagues (more than one at a time): each opens its own view of this page.
  // Other events: those still to come or running; finished ones (previous programs) are left out (Earl, Dec 8: staff reach
  // them through 📋 Manage Programs).
  const others = events.filter(
    (e) => e.id !== league.id && e.stage !== "Final",
  );
  const stage = events.find((e) => e.id === league.id)?.stage;
  // An event's stage. `big` (the event on screen): a solid badge, In season green with a live dot.
  const chip = (x: string | undefined, big = false) =>
    x &&
    (big ? (
      <span
        className={`ml-auto flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black tracking-wide uppercase shadow ${x === "In season" ? "bg-emerald-500 text-white" : x === "Final" ? "bg-zinc-600 text-white" : "bg-sky-500 text-white"}`}
      >
        {x === "In season" && (
          <span
            className="size-1.5 animate-pulse rounded-full bg-white"
            aria-hidden
          />
        )}
        {x}
      </span>
    ) : (
      <span
        className={`ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold tracking-normal normal-case ${x === "In season" ? "bg-emerald-500/20 text-emerald-300" : x === "Final" ? "bg-white/10 text-white/50" : "bg-sky-500/20 text-sky-300"}`}
      >
        {x}
      </span>
    ));
  const otherEvents = (big: boolean) =>
    others.length > 0 && (
      <div className={big ? "mt-3" : "mt-4"}>
        <p className="mb-1 px-3 text-[10px] font-bold tracking-[0.2em] text-white/40 uppercase">
          Other events
        </p>
        {others.map((e) => (
          <a
            key={e.id}
            href={`${eventHref}${e.id}`}
            className={`flex w-full items-center gap-2 rounded-xl px-3 text-left font-bold text-white/80 hover:bg-white/10 ${big ? "py-2.5 text-base" : "py-1.5 text-sm"}`}
          >
            <span className="min-w-0 truncate">{e.name}</span>
            {chip(e.stage)}
          </a>
        ))}
      </div>
    );
  // A view in the phone menu: Boys and Girls fold open (▶) to their sections and grades; the others are a button.
  const phoneView = (v: View) => (
    <div key={v} className="mt-2">
      {v === "boys" || v === "girls" ? (
        <button
          type="button"
          aria-expanded={openV.has(v)}
          onClick={() =>
            setOpenV((o) => {
              const n = new Set(o);
              if (n.has(v)) n.delete(v);
              else n.add(v);
              return n;
            })
          }
          className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-base font-bold tracking-[0.15em] text-amber-400 uppercase hover:bg-white/10"
        >
          {viewName[v]}
          <span
            className={`text-sm transition-transform ${openV.has(v) ? "rotate-90" : ""}`}
            aria-hidden
          >
            ▶
          </span>
        </button>
      ) : v === "season" || v === "me" ? (
        <button
          type="button"
          onClick={() => {
            setMenu(false);
            pickView(v);
          }}
          className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-base font-bold tracking-[0.15em] uppercase ${view === v ? "bg-amber-400 text-black" : "text-amber-400 hover:bg-white/10"}`}
        >
          <span className="min-w-0 truncate">{viewName[v]}</span>
          {v === "season" && chip(stage, true)}
        </button>
      ) : (
        <p className="px-2 text-[11px] font-bold tracking-[0.2em] text-amber-400 uppercase">{`Live · Game Day${dayName ? ` ${dayName}` : ""}`}</p>
      )}
      {(v === "season" ||
      v === "me" ||
      ((v === "boys" || v === "girls") && !openV.has(v))
        ? []
        : order[v].filter(shows)
      ).map((k) => (
        <div key={k}>
          <button
            type="button"
            onClick={() => go(k, v)}
            className={`block w-full rounded-xl px-3 py-2.5 text-left text-base font-semibold ${view === v && here === k ? "bg-white text-black" : "text-white hover:bg-white/10"}`}
          >
            {label[k]}
          </button>
          {gradesOf(k).length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-3 pb-2">
              {gradesOf(k).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => go(k, v, g.id)}
                  className="rounded-full px-2.5 py-1 text-xs font-semibold text-white/80 ring-1 ring-white/15"
                >
                  {g.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
  // The event's logo (Winter's), just above Event in both menus.
  const eventLogo = logo && (
    // eslint-disable-next-line @next/next/no-img-element -- an uploaded image served by /program-logo
    <img
      src={logo}
      alt={league.name}
      className="mb-2 ml-3 size-16 rounded-2xl bg-white object-contain p-1 shadow"
    />
  );
  // A view in the PC menu: its name (Live red), then its sections.
  const pcView = (v: View) => (
    <div key={v}>
      <button
        type="button"
        onClick={() => pickView(v)}
        className={`mb-1 flex w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[11px] font-bold tracking-[0.2em] uppercase transition ${
          view === v
            ? v === "day"
              ? "bg-red-600 text-white"
              : "bg-amber-400 text-black"
            : "text-amber-400 hover:bg-white/10"
        }`}
      >
        <span className="min-w-0 truncate">
          {v === "day" ? (live ? "🔴 Live" : "Live") : viewName[v]}
        </span>
        {v === "season" && chip(stage, true)}
      </button>
      <div className="flex flex-col gap-0.5">
        {(v === "season" || v === "me" ? [] : order[v].filter(shows)).map(
          (k) => (
            <button
              key={k}
              type="button"
              onClick={() => go(k, v)}
              className={`rounded-xl px-3 py-1.5 text-left text-sm font-semibold transition ${view === v && here === k ? "bg-white text-black" : "text-white/75 hover:bg-white/10 hover:text-white"}`}
            >
              {label[k]}
            </button>
          ),
        )}
      </div>
    </div>
  );
  const switcher = (
    // Each as wide as its words (a long Season name, "Winter (26/27)", no longer runs into Boys); too long: "…".
    <div className="flex gap-1 rounded-full bg-white/10 p-1 text-sm font-bold">
      {views.map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          onClick={() => pickView(v)}
          title={v === "me" ? "At a Glance" : v === "day" ? "Live" : viewName[v]}
          className={`min-w-0 flex-auto truncate rounded-full px-2 py-1.5 whitespace-nowrap transition ${view === v ? (v === "day" ? "bg-red-600 text-white shadow" : "bg-amber-400 text-black shadow") : "text-white/70 hover:text-white"}`}
        >
          {v === "day"
            ? live
              ? "🔴 Live"
              : "Live"
            : v === "me"
              ? "Glance"
              : viewName[v]}
        </button>
      ))}
    </div>
  );

  return (
    <TeamToolsContext.Provider
      value={{
        want,
        parts: had,
        edit,
        setEdit,
        editNode:
          edit && teamEdit?.key === edit && !fetchingEdit
            ? teamEdit.node
            : null,
      }}
    >
      <div
        className={`text-white transition-opacity ${switching ? "opacity-70" : ""}`}
        aria-busy={switching || undefined}
      >
        {/* The whole page dark. */}
        <div className="fixed inset-0 -z-10 bg-zinc-950" aria-hidden />
        <style>
          {
            "@keyframes arena-crawl{from{transform:translateX(0)}to{transform:translateX(-50%)}}@keyframes arena-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}"
          }
        </style>

        {/* Score ticker: stops while a finger or the mouse is on it, so a team can be tapped. */}
        {results.length > 0 && (
          <div className="group/tick -mx-4 mb-4 overflow-hidden border-y border-white/10 bg-black py-2">
            <div
              className="flex w-max gap-8 pl-4 group-hover/tick:[animation-play-state:paused] group-active/tick:[animation-play-state:paused]"
              style={{
                animation: `arena-crawl ${Math.max(30, results.length * 4)}s linear infinite`,
              }}
            >
              {[...results, ...results].map((g, i) => {
                const s = score(g)!;
                return (
                  <span
                    key={i}
                    className="flex shrink-0 items-center gap-2 text-sm whitespace-nowrap"
                  >
                    <span className="rounded bg-amber-400 px-1.5 text-[10px] font-black text-black">
                      FINAL
                    </span>
                    <TeamLink
                      id={g.homeId}
                      name={g.home}
                      className={s.homeWon ? "font-bold" : "text-white/60"}
                    />
                    <span className="font-mono font-bold text-amber-300 tabular-nums">
                      {s.text}
                    </span>
                    <TeamLink
                      id={g.awayId}
                      name={g.away}
                      className={s.awayWon ? "font-bold" : "text-white/60"}
                    />
                    <span className="text-[10px] text-white/40 uppercase">
                      {g.group}
                    </span>
                    <span className="text-white/30">·</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* The old header's tools, top right above the banner (Earl, Dec 21); their panels open under this row. */}
        {/* Above the sticky view bar (z-30), so the gear's and 🔍's panels open over it (Earl, Dec 27). */}
        {headerTools && <div className="relative z-40 mb-2">{headerTools}</div>}
        {/* Scoreboard header: the League and its next Game Day; on a phone also Your next game and the search. */}
        <header className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-zinc-900 to-black p-4 ring-1 ring-white/10 sm:p-5">
          <div
            className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-amber-500/20 blur-3xl"
            aria-hidden
          />
          <div className="relative">
            <div className="flex flex-wrap items-center gap-3">
              {/* The organization's logo (the event's is in the menus, above Event; switching is under My orgs). */}
              <OrgLogo
                src={orgLogo}
                name={orgName}
                color={orgColor ?? undefined}
                className="size-16 shrink-0 rounded-2xl bg-white p-1 text-2xl sm:size-20"
              />
              <div className="min-w-0 flex-1">
                {/* The organization (the League's name is its view in the menus). */}
                <h2 className="line-clamp-2 text-xl leading-tight font-black tracking-tight break-words uppercase italic sm:truncate sm:text-4xl sm:leading-none">
                  {orgName}
                </h2>
                {/* Its tagline and links (Organization settings → Public page; Earl, Dec 27). */}
                {about?.tagline && <p className="mt-1 text-sm font-semibold text-white/80 sm:text-base">{about.tagline}</p>}
                {about && about.links.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {about.links.map((l) => (
                      <a
                        key={l.kind}
                        href={l.href}
                        target={l.kind === "email" ? undefined : "_blank"}
                        rel="noopener noreferrer nofollow"
                        className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-white ring-1 ring-white/20 hover:bg-white/20 sm:text-xs"
                      >
                        {LINK_ICON[l.kind]} {l.label}
                      </a>
                    ))}
                  </div>
                )}
                {/* Who's logged in, and See it as right beside the name (Earl, Dec 8). */}
                {(who || (loggedIn && roles.length > 1)) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {/* 👤 The name: tapped, it opens to every role they hold (Earl, Dec 8). */}
                    {who && (
                      <button
                        type="button"
                        aria-expanded={rolesOpen}
                        onClick={() => setRolesOpen(!rolesOpen)}
                        className="truncate text-left text-xs font-semibold text-white/60 hover:text-white sm:text-sm"
                      >
                        👤{" "}
                        <span className="text-white underline decoration-white/30 underline-offset-4">
                          {who}
                        </span>{" "}
                        <span
                          className={`inline-block transition ${rolesOpen ? "rotate-90" : ""}`}
                        >
                          ›
                        </span>
                      </button>
                    )}
                    {/* 🧰 Job Aids between the name and See it as (Earl, Dec 8): their how-tos, on a card on the right. */}
                    {loggedIn && (
                      <button
                        type="button"
                        aria-pressed={manage === "jobAids"}
                        onClick={() => openManage("jobAids")}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-white/15 sm:text-xs ${manage === "jobAids" ? "bg-white text-black" : "bg-white/10 text-white hover:bg-white/20"}`}
                      >
                        🧰 Job Aids
                      </button>
                    )}
                    {/* See it as (logged in only): the page as each of their roles, or as the public, sees it. */}
                    {loggedIn && roles.length > 1 && (
                      <span
                        role="radiogroup"
                        aria-label="See it as"
                        className="flex flex-wrap gap-0.5 rounded-full bg-white/10 p-0.5 ring-1 ring-white/15"
                      >
                        {roles.map((r) => (
                          <button
                            key={r}
                            type="button"
                            role="radio"
                            aria-checked={role === r}
                            onClick={() => {
                              pickRole(r);
                              // A role (not Public) picked: straight to its At a Glance.
                              if (r !== "public" && r !== role) {
                                setRulesOpen(false);
                                setManage(null);
                                setTeam(null);
                                setSpot(null);
                                setView("me");
                                toTop();
                              }
                            }}
                            className={`rounded-full px-2 py-1 text-[11px] font-bold transition sm:px-2.5 sm:text-xs ${role === r ? "bg-white text-black" : "text-white/70 hover:text-white"}`}
                          >
                            {ROLE_NAME[r]}
                          </button>
                        ))}
                      </span>
                    )}
                  </div>
                )}
                {/* Their organizations (Earl, Dec 20: here, not under a My orgs menu) and their roles in each: tap an
                  organization to see it, or a role to see it as that role; CourtCaptain opens its own page. */}
                {rolesOpen && who && (
                  <div className="mt-2 space-y-1 rounded-2xl bg-white/10 p-2 text-xs ring-1 ring-white/15">
                    {whoRoles.length ? (
                      whoRoles.map((g) => {
                        const o = g.slug
                          ? orgs.find((x) => x.slug === g.slug)
                          : null;
                        const on = !!g.slug && g.slug === (viewing ?? org);
                        const open =
                          (role?: string) => (e: React.MouseEvent) => {
                            if (!g.slug || e.metaKey || e.ctrlKey || e.shiftKey)
                              return;
                            e.preventDefault();
                            setRolesOpen(false);
                            const as = role ? VIEW_OF[role] : undefined;
                            if (as) pickRole(as);
                            switchOrg(g.slug, !!as);
                          };
                        return (
                          <div
                            key={g.label}
                            className={`flex flex-wrap items-center gap-1.5 rounded-xl px-2 py-1.5 ${on ? "bg-white/15" : ""}`}
                          >
                            <a
                              href={g.slug ? asHref(g.slug) : "/platform"}
                              onClick={open()}
                              aria-current={on ? "true" : undefined}
                              className="mr-1 flex min-w-0 items-center gap-2 font-bold text-white hover:underline"
                            >
                              {o ? (
                                <OrgLogo
                                  src={o.logo}
                                  name={o.name}
                                  color={o.color ?? undefined}
                                  className="size-5 shrink-0 rounded-full bg-white text-[9px]"
                                />
                              ) : (
                                !g.slug && (
                                  // CourtCaptain's own logo (Earl, Dec 20).
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src="/brand/courtcaptain-192.png"
                                    alt=""
                                    className="size-5 shrink-0 rounded-full bg-white object-contain p-0.5"
                                  />
                                )
                              )}
                              <span className="truncate">{g.label}</span>
                            </a>
                            {g.items.map((x) => (
                              <a
                                key={x.name}
                                href={g.slug ? asHref(g.slug) : "/platform"}
                                onClick={open(x.role)}
                                className="rounded-full bg-white/15 px-2 py-0.5 font-semibold text-white hover:bg-white/30"
                              >
                                {x.name}
                              </a>
                            ))}
                            {on && (
                              <span className="text-[9px] font-bold text-white/50 uppercase">
                                Viewing
                              </span>
                            )}
                            {/* CourtCaptain staff (Earl, Jan 1): View as coach on the League's own row: its grades, each grade's
                              teams, each team's coaches, each with 👁. */}
                            {g.slug === org && coachTree && coachTree.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setCoachesOpen((v) => !v)}
                                aria-expanded={coachesOpen}
                                className="rounded-full bg-amber-400 px-2 py-0.5 font-bold text-black hover:bg-amber-300"
                              >
                                👁 View as coach {coachesOpen ? "▴" : "▾"}
                              </button>
                            )}
                            {g.slug === org && coachTree && coachesOpen && (
                              <ViewAsTree seasons={coachTree} next={asHref(org)} none="No coach with a login" />
                            )}
                            {/* CourtCaptain staff (Earl, Jan 1): View as coach and View as parent on Thunder's row. */}
                            {g.slug === "thunder" && thunderTrees && (
                              <>
                                {(["coach", "parent"] as const).map((k) => (
                                  <button
                                    key={k}
                                    type="button"
                                    onClick={() => setThunderOpen((v) => (v === k ? null : k))}
                                    aria-expanded={thunderOpen === k}
                                    className="rounded-full bg-amber-400 px-2 py-0.5 font-bold text-black hover:bg-amber-300"
                                  >
                                    👁 View as {k} {thunderOpen === k ? "▴" : "▾"}
                                  </button>
                                ))}
                                {thunderOpen && (
                                  <ViewAsTree
                                    seasons={thunderTrees[thunderOpen]}
                                    next={asHref("thunder")}
                                    none={thunderOpen === "coach" ? "No coach with a login" : "No parent with a login"}
                                  />
                                )}
                              </>
                            )}
                            {/* CourtCaptain staff (Earl, Jan 1): View as official on an officials group's row, by level. */}
                            {g.slug && officialTrees?.[g.slug]?.length ? (
                              <button
                                type="button"
                                onClick={() => setOfficialsOpen((v) => (v === g.slug ? null : g.slug))}
                                aria-expanded={officialsOpen === g.slug}
                                className="rounded-full bg-amber-400 px-2 py-0.5 font-bold text-black hover:bg-amber-300"
                              >
                                👁 View as official {officialsOpen === g.slug ? "▴" : "▾"}
                              </button>
                            ) : null}
                            {g.slug && officialsOpen === g.slug && officialTrees?.[g.slug] && (
                              <ViewAsTree seasons={[{ label: "", groups: officialTrees[g.slug] }]} next={asHref(g.slug)} none="No officials" />
                            )}
                            {/* CourtCaptain staff (Earl, Dec 31): View as org, every organization as its Owner, listed in place. */}
                            {!g.slug && allOrgs && allOrgs.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setViewAsOpen((v) => !v)}
                                aria-expanded={viewAsOpen}
                                className="rounded-full bg-amber-400 px-2 py-0.5 font-bold text-black hover:bg-amber-300"
                              >
                                👁 View as org {viewAsOpen ? "▴" : "▾"}
                              </button>
                            )}
                            {!g.slug && allOrgs && viewAsOpen && (
                              <div className="mt-1 max-h-72 w-full space-y-0.5 overflow-y-auto rounded-xl bg-black/20 p-1">
                                {[...allOrgs]
                                  .sort((a, b) => a.name.localeCompare(b.name))
                                  .map((x) => (
                                    <div key={x.slug} className="rounded-lg">
                                    <div className="flex items-center gap-1">
                                    <a
                                      href={asHref(x.slug)}
                                      onClick={(e) => {
                                        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                                        e.preventDefault();
                                        // One Owner: View as them (Earl, Dec 31); several: pick one under it; none: as yourself.
                                        if ((x.owners?.length ?? 0) > 1) return;
                                        if (x.owners?.length === 1) {
                                          void actAs(x.owners[0].id, asHref(x.slug));
                                          return;
                                        }
                                        setRolesOpen(false);
                                        setViewAsOpen(false);
                                        pickRole("owner");
                                        switchOrg(x.slug, true);
                                      }}
                                      className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 font-semibold text-white hover:bg-white/15"
                                    >
                                      <OrgLogo
                                        src={x.logo}
                                        name={x.name}
                                        color={x.color ?? undefined}
                                        className="size-5 shrink-0 rounded-full bg-white text-[9px]"
                                      />
                                      <span className="truncate">{x.name}</span>
                                    </a>
                                    {x.owners?.length === 1 && <ViewAsOwner id={x.owners[0].id} name={x.owners[0].name} next={asHref(x.slug)} />}
                                    </div>
                                    {(x.owners?.length ?? 0) > 1 && (
                                      <div className="mb-1 ml-9 space-y-0.5">
                                        {x.owners!.map((w) => (
                                          <div key={w.id} className="flex items-center gap-1 text-white/80">
                                            <span className="truncate">{w.name}</span>
                                            <ViewAsOwner id={w.id} name={w.name} next={asHref(x.slug)} />
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    </div>
                                  ))}
                              </div>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-white/60 italic">No roles yet.</p>
                    )}
                  </div>
                )}
              </div>
              {(!loggedIn ||
                (register && !staff) ||
                (officials && !staff) ||
                (staff && scheduler)) && (
                /* A phone: a full-width row under the name (Earl, Dec 9: no big circle squeezing the name); wider: a column on the right. */
                <span className="flex w-full gap-2 sm:w-auto sm:shrink-0 sm:flex-col sm:items-stretch sm:gap-1 sm:self-start">
                  {/* Owner or Admin: 🛠 Game Scheduler where Register a team sits, opening Scheduler View (full screen) on this League. */}
                  {staff && scheduler && (
                    <Link
                      href={`/org/${org}/scheduler-view?program=${league.id}`}
                      className="grid flex-1 place-items-center rounded-full sm:flex-none bg-amber-400 px-3 py-2 text-center text-[11px] font-bold whitespace-nowrap text-black shadow hover:bg-amber-300 sm:text-xs"
                    >
                      🛠 Game Scheduler
                    </Link>
                  )}
                  {register && !staff && (
                    <Link
                      href={`/register-team/${org}`}
                      className="grid flex-1 place-items-center rounded-full sm:flex-none bg-amber-400 px-3 py-2 text-center text-[11px] font-bold whitespace-nowrap text-black shadow hover:bg-amber-300 sm:text-xs"
                    >
                      Register a team
                    </Link>
                  )}
                  {/* Logged out: Log in up here with Register a team (Earl, Dec 27); it opens on a card on the right. */}
                  {!loggedIn && (
                    <button
                      type="button"
                      aria-pressed={manage === "login"}
                      onClick={() => openManage("login")}
                      className="grid flex-1 place-items-center rounded-full sm:flex-none bg-white px-3 py-2 text-center text-[11px] font-bold whitespace-nowrap text-black shadow hover:bg-zinc-100 sm:text-xs"
                    >
                      🔐 Log in
                    </button>
                  )}
                  {officials && !staff && (
                    <Link
                      href={`/login/${org}#officials`}
                      className="grid flex-1 place-items-center rounded-full sm:flex-none bg-white/10 px-3 py-2 text-center text-[11px] font-bold whitespace-nowrap text-white ring-1 ring-white/20 hover:bg-white/20 sm:text-xs"
                    >
                      Become an official
                    </Link>
                  )}
                </span>
              )}
            </div>
            {/* Next Game Day (See it as moved up beside the name, Dec 8). */}
            {d && !orgOnly && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                {d && (
                  <p className="min-w-0 font-mono text-xs tracking-widest text-white/70 uppercase sm:text-sm">
                    {live
                      ? "● Live now"
                      : next?.date === today
                        ? "Game Day today"
                        : "Next Game Day"}{" "}
                    ·{" "}
                    <span className="text-white">
                      {d.toLocaleDateString("en-US", {
                        timeZone: "UTC",
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </p>
                )}
              </div>
            )}
          </div>
          {!wide && staffSearch && <div className="mt-4">{staffSearch}</div>}
          {!wide && !orgOnly && <div className="relative">{nextAndSearch}</div>}
        </header>

        <div className="mt-4 lg:grid lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-5">
          {/* Phone: a slim bar that stays on top: ☰ (every section of both views, each grade, the search), the view
            switch, and the section in view. */}
          <div
            ref={bar}
            className="sticky top-[var(--asbar,0px)] z-30 -mx-4 border-b border-white/10 bg-zinc-950/95 px-4 py-2 backdrop-blur lg:hidden"
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={menu ? "Close the menu" : "Menu"}
                aria-expanded={menu}
                onClick={() => {
                  if (!menu) setOpenV(new Set([view]));
                  setMenu(!menu);
                }}
                className={`grid size-10 shrink-0 place-items-center rounded-full text-xl ring-1 transition ${menu ? "bg-amber-400 text-black ring-amber-400" : "bg-white/10 ring-white/15"}`}
              >
                {menu ? "✕" : "☰"}
              </button>
              <div className="min-w-0 flex-1">
                {orgOnly ? leagueButton(false) : switcher}
              </div>
            </div>
            {!menu && here && !orgOnly && (
              <p className="mt-1 truncate pl-12 text-[11px] font-semibold tracking-wide text-white/50 uppercase">
                {label[here]}
              </p>
            )}
            {menu && (
              <nav
                aria-label="Menu"
                className="mt-2 max-h-[70vh] animate-[arena-in_200ms_ease-out] overflow-y-auto pb-2"
              >
                <div className="mt-2">{myMenu}</div>
                {toLeague && <div className="mt-3">{leagueButton(true)}</div>}
                {!orgOnly &&
                  views
                    .filter((v) => v === "me" || v === "day")
                    .map((v) => phoneView(v))}
                {!orgOnly && (
                  <div className="mt-3">
                    {eventLogo}
                    <p className="px-3 text-[10px] font-bold tracking-[0.2em] text-white/40 uppercase">
                      Event
                    </p>
                    {phoneView("season")}
                    {rulesItem(true)}
                    <div className="ml-3 border-l border-white/10 pl-2">
                      {phoneView("boys")}
                      {phoneView("girls")}
                    </div>
                  </div>
                )}
                {!orgOnly && otherEvents(true)}
                {!orgOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(false);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                      setTimeout(
                        () =>
                          (
                            document.getElementById(
                              "league-search",
                            ) as HTMLInputElement | null
                          )?.focus(),
                        350,
                      );
                    }}
                    className="mt-2 block w-full rounded-xl px-3 py-2.5 text-left text-base font-semibold text-white hover:bg-white/10"
                  >
                    🔍 Search teams and players
                  </button>
                )}
                <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
                  {adminLinks}
                  {loggedIn && login /* logged out: Log in is up by Register a team (Earl, Dec 27) */}
                  {helpLinks}
                </div>
              </nav>
            )}
          </div>

          {/* PC: a menu down the left side. */}
          <aside className="hidden lg:block">
            <nav
              aria-label="Sections"
              className="sticky top-[calc(var(--asbar,0px)+1rem)] max-h-[calc(100vh-2rem-var(--asbar,0px))] space-y-4 overflow-y-auto"
            >
              {wide && staffSearch}
              {myMenu}
              {toLeague && leagueButton(true)}
              {wide && !orgOnly && (
                <div className="rounded-3xl [&>*:first-child]:mt-0 bg-gradient-to-b from-zinc-900 to-black p-3 ring-1 ring-white/10">
                  {nextAndSearch}
                </div>
              )}
              {!orgOnly &&
                views
                  .filter((v) => v === "me" || v === "day")
                  .map((v) => pcView(v))}
              {/* The event on screen: its overview, 📖 Rules, then Boys and Girls under it. */}
              {!orgOnly && (
                <div>
                  {eventLogo}
                  <p className="mb-1 px-3 text-[10px] font-bold tracking-[0.2em] text-white/40 uppercase">
                    Event
                  </p>
                  {pcView("season")}
                  <div className="flex flex-col">{rulesItem(false)}</div>
                  <div className="mt-2 ml-3 space-y-3 border-l border-white/10 pl-2">
                    {pcView("boys")}
                    {pcView("girls")}
                  </div>
                </div>
              )}
              {!orgOnly && otherEvents(false)}
              <div className="space-y-2 border-t border-white/10 pt-4">
                {adminLinks}
                {loggedIn && login /* logged out: Log in is up by Register a team (Earl, Dec 27) */}
                {helpLinks}
              </div>
            </nav>
          </aside>

          {/* The content: the team page (when a name was tapped), then the view's sections, each on a light card. */}
          <div
            ref={top}
            className="mt-3 min-w-0 scroll-mt-28 space-y-4 lg:mt-0 lg:scroll-mt-4"
          >
            {/* The organization whose page it is, seen as Public (Earl, Dec 9): its own information on top, open; a tap on
              its title folds it away. */}
            {cameFrom && !orgOnly && (
              <button
                type="button"
                onClick={() => switchOrg(cameFrom.slug, true)}
                className="flex w-full items-center gap-3 rounded-2xl bg-amber-400 px-4 py-3 text-left text-black shadow-lg ring-2 ring-amber-300 transition hover:bg-amber-300"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-black text-lg font-black text-amber-400">
                  ←
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-base font-black">
                    Back to {cameFrom.name}
                  </span>
                  <span className="block text-xs font-semibold text-black/60">
                    Its own page: teams, gyms and programs
                  </span>
                </span>
              </button>
            )}
            {/* 📋 Get set up (Earl, Dec 31): a new organization's first steps, on top until they're done. */}
            {staff && !team && setup && <SetupCard setup={setup} />}
            {/* ⚠ Needs your attention (Earl, Dec 29: what needs handling shows on top, not only in a menu): every card of
              the organization's (or the League's) flagged red, each a button that opens it. At a Glance is already on
              top, and the open card isn't repeated. Only while seen as Owner, Admin or Director. */}
            {staff && !team && (() => {
              // Every flagged card stays a button, the open one marked (Earl, Dec 31: one button for each section that needs you).
              const due = orgCards.filter((c) => c.alert && !c.hidden && c.key !== "home");
              return due.length > 0 ? (
                <div className="rounded-2xl bg-red-50 p-3 shadow-lg ring-2 ring-red-500 dark:bg-red-950/60">
                  <p className="mb-2 px-1 text-sm font-black text-red-700 dark:text-red-200">⚠ Needs your attention</p>
                  <div className="flex flex-wrap gap-2">
                    {due.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => openManage(`org-${c.key}`)}
                        aria-current={manage === `org-${c.key}` ? "true" : undefined}
                        className={`rounded-xl px-3 py-2 text-left text-sm font-bold shadow ${
                          manage === `org-${c.key}` ? "bg-white text-red-700 ring-2 ring-red-600" : "bg-red-600 text-white hover:bg-red-500"
                        }`}
                      >
                        {c.title}
                        {c.count != null && c.count !== "" && <span className="ml-1 font-medium opacity-80">({c.count})</span>}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null;
            })()}
            {/* 📝 For your teams (Earl, Dec 31): good news waiting (events open to register), yellow like What's New, not red. */}
            {staff && !team && (() => {
              const good = orgCards.filter((c) => c.highlight && !c.alert && !c.hidden);
              return good.length > 0 ? (
                <div className="rounded-2xl bg-amber-50 p-3 shadow-lg ring-2 ring-amber-400 dark:bg-amber-950/50">
                  <p className="mb-2 px-1 text-sm font-black text-amber-900 dark:text-amber-100">📣 Open for your teams</p>
                  <div className="flex flex-wrap gap-2">
                    {good.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => openManage(`org-${c.key}`)}
                        aria-current={manage === `org-${c.key}` ? "true" : undefined}
                        className={`rounded-xl px-3 py-2 text-left text-sm font-bold text-black shadow ${
                          manage === `org-${c.key}` ? "bg-white ring-2 ring-amber-500" : "bg-amber-400 hover:bg-amber-300"
                        }`}
                      >
                        {c.title}
                        {c.count != null && c.count !== "" && <span className="ml-1 font-medium opacity-70">({c.count})</span>}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null;
            })()}
            {/* 👋 About us (Earl, Dec 27): for the public view, open for a visitor who follows no team, closed for followers. */}
            {about && (about.about || about.register.length > 0 || about.photos.length > 0) && !glanceOn && !team && !manage && (
              <AboutCard about={about} name={orgName} startOpen={followed.length === 0} />
            )}
            {/* 🏆 Live standings and ⭐ League leaders on top (Earl, Dec 20: like the public page), the person's teams
              first; one view for a phone, one for a PC (app/login/[org]/LeagueSpotlight.tsx). */}
            {/* Not in the Team View (At a Glance; Earl, Dec 21): there each team's standings and its division's leaders
                are at the bottom of its page. */}
            {!orgOnly && !team && !manage && view !== "me" && (
              <div className="rounded-3xl bg-zinc-50 p-3 text-zinc-900 shadow-xl dark:bg-zinc-900 dark:text-white">
                <LeagueSpotlight
                  org={org}
                  leagues={[{ id: league.id, org, name: league.name }]}
                  mine={[...ids]}
                />
                <LeagueSpotlight
                  org={org}
                  leagues={[{ id: league.id, org, name: league.name }]}
                  mine={[...ids]}
                  wide
                />
              </div>
            )}
            {orgOnly && !team && !manage && (
              <div className="rounded-3xl bg-zinc-50 p-4 text-zinc-900 shadow-xl dark:bg-zinc-900 dark:text-white">
                <h2 className="mb-3 px-1 text-xl font-black tracking-tight">
                  👋 {orgName}
                </h2>
                {orgPublic}
                <div className="mt-4">{leagueButton(true)}</div>
              </div>
            )}
            {team && (
              <div className="rounded-3xl bg-white p-4 text-zinc-900 shadow-2xl ring-4 ring-amber-300 dark:bg-zinc-900 dark:text-white">
                {closeTeam(() => setTeam(null))}
                <TeamPage
                  key={team}
                  org={org}
                  programId={league.id}
                  id={team}
                  today={today}
                  staffView={role === "public" ? null : staff}
                />
              </div>
            )}
            {manage && (
              <div className="animate-[arena-in_250ms_ease-out] rounded-3xl bg-zinc-50 p-4 text-zinc-900 shadow-xl dark:bg-zinc-900 dark:text-white">
                <h3 className="mb-3 px-1 text-xl font-black tracking-tight">
                  {manage.startsWith("org-")
                    ? (orgCards.find((c) => `org-${c.key}` === manage)?.title ??
                      "Not showing now")
                    : (
                        {
                          login: "🔐 Log in",
                          reports: "📊 Reports",
                          programs: "📋 Programs",
                          facilities: "🏟️ Facilities",
                          financials: "💰 Financials",
                          manageTeams: "🏀 Teams",
                          members: "👥 Members",
                          scheduler: `🛠 Scheduler · ${league.name}`,
                          jobAids: "🧰 Job Aids",
                          news: "✨ What's New",
                          support: "❓ Support",
                        } as Record<string, string>
                      )[manage]}
                </h3>
                {manage === "login" ? (
                  <div className="mx-auto max-w-sm">
                    {/* The organization whose link it is: its login, back to its page (Earl, Dec 9). */}
                    <LoginFlow
                      join={viewing ?? org}
                      next={
                        viewing && viewing !== org
                          ? asHref(viewing)
                          : `/league/${org}/preview?l=${league.id}`
                      }
                      staffOnly={orgName}
                    />
                  </div>
                ) : manage === "jobAids" ? (
                  <JobAidsPanel org={org} heading={false} />
                ) : manage === "support" ? (
                  <SupportLoader org={org} />
                ) : manage === "news" ? (
                  news
                ) : manage.startsWith("org-") ? (
                  // The organization picked's Home card: built on the server once it's in the address (on its way: Loading).
                  orgCard && !fetching ? (
                    <div className="text-zinc-900 dark:text-white">
                      {orgCard}
                    </div>
                  ) : !fetching &&
                    !orgCards.some((c) => `org-${c.key}` === manage) ? (
                    // A card that isn't there now (e.g. Game confirmations outside its 96 hours; Earl, Dec 21): never
                    // a Loading that doesn't end.
                    <p className="text-sm text-zinc-500">
                      Nothing here right now. It shows when there is something
                      to do, as on Home.
                    </p>
                  ) : (
                    <p className="text-sm text-zinc-500">Loading…</p>
                  )
                ) : (
                  (() => {
                    const card = {
                      reports,
                      programs,
                      facilities,
                      financials,
                      manageTeams,
                      members,
                      scheduler,
                    }[manage as (typeof SERVER_CARDS)[number]];
                    // true: the server hasn't built it yet (on its way).
                    return card === true || fetching ? (
                      <p className="text-sm text-zinc-500">Loading…</p>
                    ) : (
                      card
                    );
                  })()
                )}
                {loggedIn && (
                  <VisibleTo
                    next={`/league/${org}/preview?l=${league.id}`}
                    lines={
                      VISIBLE[manage] ?? [
                        "This organization's Home card: the same people see it as on its Home (each part checked on the server).",
                      ]
                    }
                    who={visible[manage] ?? (manage.startsWith("org-") ? (visible["org-*"] ?? []) : [])}
                  />
                )}
              </div>
            )}
            {!orgOnly && rulesOpen && view === "season" && (
              <div className="animate-[arena-in_250ms_ease-out] rounded-3xl bg-zinc-50 p-4 text-zinc-900 shadow-xl dark:bg-zinc-900 dark:text-white">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xl font-black tracking-tight">
                    📖 {league.name} rules
                  </h3>
                  <button
                    type="button"
                    onClick={() => setRulesOpen(false)}
                    className="rounded-full bg-zinc-100 px-3 py-1.5 text-sm font-semibold text-zinc-700 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-200"
                  >
                    Close
                  </button>
                </div>
                <RulesLinks rules={rules} startOpen />
              </div>
            )}
            {!orgOnly && !programsOpen && keys.length > 0 && filters[view]}
            {spot &&
              createPortal(
                <div
                  data-team-expand
                  className="my-2 rounded-3xl bg-white p-3 text-left text-zinc-900 shadow-2xl ring-4 ring-amber-300 sm:p-4 dark:bg-zinc-900 dark:text-white"
                >
                  {closeTeam(() => {
                    const at = spot.anchor;
                    setSpot(null);
                    at.scrollIntoView({ behavior: "smooth", block: "nearest" });
                  })}
                  <TeamPage
                    key={spot.id}
                    org={org}
                    programId={league.id}
                    id={spot.id}
                    today={today}
                    staffView={role === "public" ? null : staff}
                  />
                </div>,
                spot.host,
              )}
            {!orgOnly &&
              !programsOpen &&
              keys.map((k) => (
                <div
                  key={`${view}-${k}`}
                  id={`arena-${k}`}
                  data-team-expand
                  className="scroll-mt-28 animate-[arena-in_250ms_ease-out] rounded-3xl bg-zinc-50 p-4 text-zinc-900 shadow-xl lg:scroll-mt-4 dark:bg-zinc-900 dark:text-white"
                >
                  {panels[k]}
                  {loggedIn && (
                    <VisibleTo
                      next={`/league/${org}/preview?l=${league.id}`}
                      lines={
                        k === "atGlance"
                          ? glanceVisible(role)
                          : (VISIBLE[k] ?? [])
                      }
                      who={
                        k === "atGlance"
                          ? staff
                            ? visible[role]
                            : who
                              ? [
                                  {
                                    label: "Only this person (their own teams)",
                                    names: [{ id: null, name: who }],
                                  },
                                ]
                              : []
                          : visible[k]
                      }
                    />
                  )}
                </div>
              ))}
          </div>
        </div>
      </div>
    </TeamToolsContext.Provider>
  );
}

// The row a tapped name sits on: a table row, a card's title (then under the whole card), or the first box going out
// from the name that spans most of the section's width.
function rowOf(from: HTMLElement, panel: HTMLElement, id: string): Element {
  // A name on a card's title line (a grade's leaders): the card opens and the team opens right under its own row in the
  // card (Earl, Dec 8), else under the card.
  const sum = from.closest("summary");
  if (sum && panel.contains(sum) && sum.parentElement) {
    const card = sum.parentElement;
    if (card instanceof HTMLDetailsElement) card.open = true;
    const inside = [
      ...card.querySelectorAll<HTMLElement>(`[data-team="${CSS.escape(id)}"]`),
    ].find((x) => !sum.contains(x));
    const row = inside?.closest("tr, li");
    if (row && card.contains(row)) return row;
    return card;
  }
  const wide = panel.clientWidth * 0.8;
  // A row in a narrow column (Power Index leaders' Boys and Girls side by side on a PC): the team opens full width under
  // the whole set of columns (Earl, Dec 9), never squeezed into one column.
  const full = (row: HTMLElement) => {
    if (row.offsetWidth >= panel.clientWidth * 0.6) return row;
    let el: HTMLElement = row;
    while (
      el.parentElement &&
      el.parentElement !== panel &&
      el.offsetWidth < wide
    )
      el = el.parentElement;
    return el;
  };
  const tr = from.closest<HTMLElement>("tr");
  if (tr && panel.contains(tr)) return full(tr);
  // A list row (a team in 🏀 Teams, a game, a standings line): under the whole row, never inside its flex line.
  const li = from.closest<HTMLElement>("li");
  if (li && panel.contains(li)) return full(li);
  let el: HTMLElement = from;
  while (el.parentElement && el.parentElement !== panel) {
    if (el.offsetWidth >= wide && el !== from) break;
    el = el.parentElement;
  }
  return el;
}

// A card built on the server only while open (?manage=): the League's Manage cards and the organization picked's Home cards.
function serverCard(k: string): boolean {
  return (
    (SERVER_CARDS as readonly string[]).includes(k) || k.startsWith("org-")
  );
}

// The Manage cards built on the server, each only while open (?manage=).
const SERVER_CARDS = [
  "reports",
  "programs",
  "facilities",
  "financials",
  "manageTeams",
  "members",
  "scheduler",
] as const;

const LINK_ICON: Record<string, string> = { website: "🌐", facebook: "📘", instagram: "📷", x: "𝕏", youtube: "▶️", email: "✉️" };

// 👋 About us: the organization's own words (line breaks kept) and a button for each registration open now.
function AboutCard({ about, name, startOpen }: { about: PublicAbout; name: string; startOpen: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null); // until tapped, open when they follow no team
  const shown = open ?? startOpen;
  return (
    <section className="rounded-3xl bg-zinc-50 text-zinc-900 shadow-xl dark:bg-zinc-900 dark:text-white">
      <button type="button" aria-expanded={shown} onClick={() => setOpen(!shown)} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left">
        <span className="text-xl font-black tracking-tight">👋 About {name}</span>
        <span aria-hidden className={`text-zinc-400 transition ${shown ? "rotate-90" : ""}`}>
          ›
        </span>
      </button>
      {shown && (
        <div className="space-y-4 px-5 pb-5">
          {/* Photos: a row to swipe (step 3). */}
          {about.photos.length > 0 && (
            <div className="-mx-5 flex snap-x snap-mandatory gap-2 overflow-x-auto px-5 pb-1">
              {about.photos.map((src, i) => (
                // eslint-disable-next-line @next/next/no-img-element -- the organization's own uploaded photo
                <img
                  key={src}
                  src={src}
                  alt={`${name} photo ${i + 1}`}
                  loading={i === 0 ? "eager" : "lazy"}
                  className="aspect-[4/3] w-[80%] max-w-sm shrink-0 snap-start rounded-2xl object-cover ring-1 ring-zinc-950/10 sm:w-[45%]"
                />
              ))}
            </div>
          )}
          {about.about && <p className="text-sm leading-relaxed whitespace-pre-line text-zinc-700 dark:text-zinc-200">{about.about}</p>}
          {about.register.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold tracking-widest text-zinc-500 uppercase">Registration open</p>
              {about.register.map((r) => (
                <a
                  key={r.href}
                  href={r.href}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-amber-400 px-4 py-3 text-black shadow hover:bg-amber-300"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-black">{r.label}</span>
                    <span className="block text-xs font-semibold text-black/60">{r.detail}</span>
                  </span>
                  <span aria-hidden className="text-lg font-black">
                    →
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// 👁 View as this Owner (CourtCaptain staff's View as org; Earl, Dec 31): the app as them, view only, starting on that
// organization in the new view (actAs checks who may, and the page).
// View as coach (and later official or parent): grades (closed), each opens its teams, each team its people with 👁.
export type ViewAsGroup = { label: string; teams: { id: string; name: string; people: { id: string; name: string; role: string }[] }[] };

export type ViewAsSeason = { label: string; groups: ViewAsGroup[] }; // label "": no Season level (officials)

// Seasons first (Earl, Jan 1: Winter, then Spring, each opening on its own), then grades, then teams with their people.
function ViewAsTree({ seasons, next, none }: { seasons: ViewAsSeason[]; next: string; none: string }) {
  return (
    <div className="mt-1 max-h-96 w-full space-y-0.5 overflow-y-auto rounded-xl bg-black/20 p-1">
      {seasons.map((s) =>
        s.label ? (
          <details key={s.label} className="rounded-lg" open={seasons.length === 1}>
            <summary className="cursor-pointer rounded-lg bg-white/10 px-2 py-1.5 font-bold text-white hover:bg-white/20">
              {s.label} <span className="font-normal text-white/60">· {s.groups.reduce((n, g) => n + g.teams.length, 0)} teams</span>
            </summary>
            <div className="mt-0.5 ml-2 space-y-0.5">
              <Grades groups={s.groups} next={next} none={none} />
            </div>
          </details>
        ) : (
          <Grades key="all" groups={s.groups} next={next} none={none} />
        ),
      )}
    </div>
  );
}

function Grades({ groups, next, none }: { groups: ViewAsGroup[]; next: string; none: string }) {
  return (
    <>
      {groups.map((g) => (
        <details key={g.label} className="rounded-lg">
          <summary className="cursor-pointer rounded-lg px-2 py-1.5 font-semibold text-white hover:bg-white/15">
            {g.label}{" "}
            <span className="font-normal text-white/60">
              · {g.teams.length === 1 && !g.teams[0].name ? g.teams[0].people.length : g.teams.length}
            </span>
          </summary>
          <div className="mb-1 ml-3 space-y-1">
            {g.teams.map((t) => (
              <div key={t.id} className="rounded-lg bg-white/5 px-2 py-1">
                {t.name && <p className="truncate font-semibold text-white/90">{t.name}</p>}
                {t.people.length ? (
                  t.people.map((w) => (
                    <div key={w.id} className="flex items-center gap-1 pl-2 text-white/80">
                      <span className="min-w-0 flex-1 truncate">
                        {w.name} {w.role && <span className="text-white/50">· {w.role}</span>}
                      </span>
                      <ViewAsOwner id={w.id} name={w.name} next={next} />
                    </div>
                  ))
                ) : (
                  <p className="pl-2 text-white/50 italic">{none}</p>
                )}
              </div>
            ))}
          </div>
        </details>
      ))}
    </>
  );
}

function ViewAsOwner({ id, name, next }: { id: string; name: string; next: string }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        disabled={busy}
        aria-label={`View as ${name} (view only)`}
        title={`View as ${name} (view only)`}
        onClick={() =>
          start(async () => {
            setErr(null);
            const r = await actAs(id, next);
            if (r && !r.ok) setErr(r.message);
          })
        }
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-white ring-1 ring-white/30 hover:bg-white/20 disabled:opacity-50"
      >
        <Eye />
      </button>
      {err && <span className="text-[10px] text-red-200">{err}</span>}
    </span>
  );
}
