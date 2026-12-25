import type { TeamOnly } from "@/lib/team-parts";
import { TeamToolsButtons } from "./league/[org]/preview/team-tools";
import TeamStandings from "./TeamStandings";
import TeamFollowers from "./TeamFollowers";
import type { RosterDiff } from "@/lib/roster-variance";
import { TeamRosterWarning } from "./RosterDiffs";
import { inName } from "@/lib/team-names";
import TeamLogoEditor, { TeamLogoPanel, TeamLogoPlus } from "./TeamLogoEditor";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import TeamDoubles, { DoubleChip, IneligibleChip } from "./TeamDoubles";
import SupportCards from "./support/SupportCards";
import { formatCell } from "@/lib/phone";
import { dupLabel } from "@/lib/duplicate-numbers";
import { dupNumbers, isDup } from "@/lib/uniform-fields";
import { MustBeEntered } from "./TeamRow";
import { ViewAsButton } from "./ViewAsButton";
import { ResetLoginButton } from "./ResetLoginButton";
import { CardPanel, ChatIcon, EmailPanelIcon, PanelIcon, TextIcon } from "./CardIcons";
import { EmailButtons } from "./Contacts";
import ChatPanel from "./ChatPanel";
import { Chip, CollapseCard, EmailLink, JerseyNumber, PersonRow, PhoneLink, card } from "./ui";
import RosterPlayerRow from "./org/thunder/teams/RosterPlayerRow";
import { VerifiedCheck } from "./Contacts";
import RulesLinks from "./RulesLinks";
import type { TeamLeague } from "@/lib/league-rules";
import LeagueInfo from "./LeagueInfo";

const roleTone = { HeadCoach: "green", AsstCoach: "amber", Manager: "blue", TeamParent: "zinc" } as const;
const roleNames: Record<string, string> = { HeadCoach: "Head Coach", AsstCoach: "Assistant Coach", Manager: "Manager", TeamParent: "Team Parent" };

export type TeamStaffRow = {
  coachId: string;
  first: string;
  last: string;
  role: string;
  cell: string | null;
  email: string | null;
  addedBy: string | null;
  verified?: boolean; // email verified: a green ✓ by the name
};
export type TeamRosterRow = {
  key: string;
  number?: string | null; // uniform number, in a black box
  first: string;
  last: string;
  chips?: ReactNode; // after the name (e.g. not eligible)
  right?: ReactNode; // grade, age…
  more: ReactNode; // opened by a tap: parents, who added them, Remove
};

// Every organization's team page (SPEC.md section 14), one layout for all: the team's card, Next 10 days, then cards
// that open when tapped, in one order: Staff · Roster · Games · its League programs · Uniforms · Practices · Playbook. Each card
// shows only when the organization has that feature and the person has the role for it; the buttons on their title
// lines are the same everywhere (💬 Text, 🗨️ Chat, ✉️ Email, add). Each address reads its team's data and passes it in.
export default function TeamPage(p: {
  embedded?: boolean; // inside its row on the Teams list: no page frame
  org: string; // the organization the page is in
  back: string | null; // ← Teams (for those who manage the teams)
  team: {
    id: string;
    name: string;
    altName: string | null;
    gender: string;
    grades: string; // "4th–5th Grade"
    level: string;
    practiceLocations: string[];
    createdBy: string | null; // shown to Owners and Admins
  };
  musts: Parameters<typeof MustBeEntered>[0]["what"][]; // MUST BE ENTERED: COACH INFO, COACH CELL, COACH EMAIL, ROSTER
  edit?: ReactNode; // the team card's tools (Edit, Alternate name)
  next7: ReactNode;
  opened: string; // ?tab=staff|roster|games|programs|uniforms|practices opens that card
  only?: TeamOnly; // just that part, open (the new site's ⚙️ Manage and team tools; nothing else of the page)
  staff: {
    list: TeamStaffRow[];
    waiting: { first: string; last: string; tool?: ReactNode } | null; // a Head Coach named without a cell yet
    chatKey: string | null; // the team's staff chat
    add?: ReactNode; // the Add staff icon (title line)
    addPanel?: ReactNode; // its form, opened at the top of the card
    remove: (s: TeamStaffRow) => ReactNode;
    headEmail: (s: TeamStaffRow) => ReactNode; // a Head Coach without an email: add it
    edit?: (s: TeamStaffRow) => ReactNode; // Owners and Admins: a staff member's name, cell and email
    viewAs: boolean; // Owners and Admins: 👁 and the person's dashboard
    reset?: { org: string; ids: string[] }; // 🔑 Reset login: the staff the viewer may reset (lib/login-reset), in that organization
    me: string;
  };
  roster: {
    rows: TeamRosterRow[];
    alert: boolean;
    badge?: ReactNode;
    cells: string[]; // 💬 Text parents (or players)
    emails: string[];
    chatKey: string | null; // the parents' chat
    add?: ReactNode;
    note?: ReactNode;
    empty: string;
    after?: ReactNode; // Available players
  };
  leagueRosters?: { count: number; body: ReactNode } | null; // locked at its 1st game in a League (none yet: no card)
  rosterDiffs?: RosterDiff[]; // where its roster differs from its League roster (warned on the Roster card)
  games: ReactNode; // the Games card's inside
  leagues?: TeamLeague[]; // the Leagues it plays in: 📖 League rules and 🏆 League standings & schedule, opened in place
  gamesCount: number;
  programs?: { title: string; count: number; body: ReactNode } | null; // Current Registrations (under Register Team)
  cart?: { count: number; body: ReactNode } | null; // this person's cart for its organization (nothing in it: no card)
  register?: { title: string; count: number; body: ReactNode } | null; // Register Team: programs it can still enter (under its name)
  uniforms?: { count: number; alert: boolean; body: ReactNode } | null;
  springEvents?: { count: number; body: ReactNode } | null; // CourtCredit: a Spring team's 🏆 Spring Events (Dec 25)
  practices?: { count: number; action?: ReactNode; body: ReactNode } | null;
  playbook?: { count: number; action?: ReactNode; body: ReactNode } | null; // CourtPlaybook: its coaches' plays
  footer?: ReactNode; // Delete team (in the team's card, under Edit team)
  // Its own logo (shown in place of its first word), and who may change it (lib/team-logos).
  logo?: { url: string | null; kind: "thunder" | "org" | "league"; id: string; canSet: boolean };
}) {
  // Numbers two players share (wherever the roster is kept): warned on the team's card, the Roster card and each player.
  const dups = dupNumbers(p.roster.rows.map((r) => r.number));
  const t = p.team;
  // On the team but not on its locked League roster: ineligible until the League accepts them.
  const playerKey = (first: string, last: string) => `${first.trim()}|${last.trim()}`.toLowerCase();
  const unlocked = new Set((p.rosterDiffs ?? []).flatMap((d) => d.current.filter((x) => x.differs).map((x) => playerKey(x.first, x.last))));
  const unlockedNames = p.roster.rows.filter((r) => unlocked.has(playerKey(r.first, r.last))).map((r) => `${r.first} ${r.last}`);
  const hasHead = p.staff.list.some((s) => s.role === "HeadCoach");
  const rosterAlert = p.roster.alert || dups.length > 0 || !!p.rosterDiffs?.some((d) => d.rows.some((x) => x.change !== null && (x.change !== "details" || x.birthdate)));
  const staffEmails = [...new Set(p.staff.list.flatMap((s) => (s.email ? [s.email.toLowerCase()] : [])))];
  // The new site's tools row (Earl, Dec 21: what isn't there for this team doesn't show): its buttons, only those it has.
  if (p.only === "tools")
    return (
      <TeamToolsButtons
        next={p.next7 ?? null}
        has={[
          ...(p.practices ? (["practices"] as const) : []),
          ...(p.uniforms ? (["uniforms"] as const) : []),
          ...(p.playbook ? (["playbook"] as const) : []),
          ...(p.logo?.canSet ? (["logo"] as const) : []),
          ...(p.register || p.cart ? (["register"] as const) : []),
          ...(p.edit || p.footer ? (["team"] as const) : []),
        ]}
      />
    );
  // The new site's team tools (Earl, Dec 21): one part on its own, open. Not there for this team: a short note.
  if (p.only && p.only !== "staff" && p.only !== "roster") {
    const none = (what: string) => <p className="p-3 text-sm text-zinc-500">{what}</p>;
    const part =
      p.only === "next"
        ? (p.next7 ?? none("Nothing in the next 10 days."))
        : p.only === "uniforms"
          ? p.uniforms
            ? (
                <CollapseCard title="Uniforms" count={p.uniforms.count} open alert={p.uniforms.alert}>
                  {p.uniforms.body}
                </CollapseCard>
              )
            : none("Uniforms aren't set up for this team.")
          : p.only === "practices"
            ? p.practices
              ? (
                  <CollapseCard title="Practices" count={p.practices.count} open action={p.practices.action}>
                    {p.practices.body}
                  </CollapseCard>
                )
              : none("Practices aren't set up for this team.")
            : p.only === "playbook"
              ? p.playbook
                ? (
                    <CollapseCard title="Playbook" count={p.playbook.count} open action={p.playbook.action}>
                      {p.playbook.body}
                    </CollapseCard>
                  )
                : none("The Playbook isn't set up for this team.")
              : p.only === "team"
                ? p.edit || p.footer
                  ? (
                      <section className={`${card} p-4`}>
                        {p.edit}
                        {p.footer && <div className="mt-2">{p.footer}</div>}
                      </section>
                    )
                  : none("Only its organization's Directors edit or delete this team.")
              : p.only === "register"
                ? p.register || p.cart
                  ? (
                      <>
                        {p.register && (
                          <CollapseCard title={p.register.title} count={p.register.count} open>
                            {p.register.body}
                          </CollapseCard>
                        )}
                        {p.cart && (
                          <CollapseCard title="Cart" count={p.cart.count} open tint={p.cart.count ? "yellow" : undefined}>
                            <div className="px-4 pb-4">{p.cart.body}</div>
                          </CollapseCard>
                        )}
                      </>
                    )
                  : none("No League is open for this team to register now.")
              : p.logo?.canSet
                ? (
                    <section className={`${card} p-4`}>
                      <TeamLogoEditor kind={p.logo.kind} id={p.logo.id} logo={p.logo.url} bare />
                    </section>
                  )
                : none("Only the team's Head Coach, Team Manager or its organization's Directors set its logo.");
    return <div className="space-y-3">{part}</div>;
  }
  // Just its Staff or its Roster card, open (the new site's ⚙️ on a team's Staff and Roster; Earl, Dec 21).
  if (p.only === "staff")
    return (
      <CollapseCard
        inner
        title="Staff"
        count={p.staff.list.length}
        open
        alert={!hasHead}
        actionPad="pr-56"
        action={
          <span className="flex items-center gap-1.5">
            <TextIcon cells={p.staff.list.flatMap((s) => (s.cell ? [s.cell] : []))} label="Text staff" />
            {p.staff.chatKey && (
              <PanelIcon id={`chat-team-${t.id}`} label={`${t.name} team chat`}>
                <ChatIcon />
              </PanelIcon>
            )}
            <EmailPanelIcon id={`email-staff-${t.id}`} emails={staffEmails} label="Email staff" />
            {p.staff.add}
          </span>
        }
      >
        {p.staff.addPanel}
        {/* ✉️ Email staff: the email app, or 📋 Copy emails to paste into web mail. */}
        <CardPanel id={`email-staff-${t.id}`}>
          <div className="pt-3">
            <EmailButtons emails={staffEmails} label="Email staff" pickHint="" />
          </div>
        </CardPanel>
        {p.staff.chatKey && (
          <CardPanel id={`chat-team-${t.id}`}>
            <ChatPanel chatKey={p.staff.chatKey} />
          </CardPanel>
        )}
        {!p.staff.list.length && !p.staff.waiting && <p className="px-4 pb-4 text-sm text-zinc-500">No staff yet.</p>}
        {p.staff.waiting && (
          <div className="flex items-center justify-between gap-3 border-t border-zinc-100 px-4 py-3 dark:border-white/5">
            <span className="min-w-0 text-sm">
              <span className="block font-medium">
                {p.staff.waiting.first} {p.staff.waiting.last}
              </span>
              <span className="block text-xs text-zinc-500">Head Coach · no cell or email yet</span>
            </span>
            {p.staff.waiting.tool}
          </div>
        )}
        <ul className="divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-white/5 dark:border-white/5">
          {p.staff.list.map((s) => (
            <PersonRow
              key={`${s.coachId}-${s.role}`}
              first={s.first}
              last={s.last}
              avatarTone={roleTone[s.role as keyof typeof roleTone] ?? "zinc"}
              href={p.staff.viewAs && /^\d+$/.test(s.coachId) ? (s.coachId === p.staff.me ? "/me" : `/me/${s.coachId}`) : undefined}
              collapsed
              chips={
                <>
                  {s.verified && <VerifiedCheck />}
                  <Chip tone={roleTone[s.role as keyof typeof roleTone] ?? "zinc"}>{roleNames[s.role] ?? s.role}</Chip>
                  {p.staff.viewAs && s.coachId !== p.staff.me && /^\d+$/.test(s.coachId) && <ViewAsButton coachId={s.coachId} name={`${s.first} ${s.last}`} />}
                </>
              }
            >
              {s.cell && (
                <p>
                  <PhoneLink cell={s.cell} label={formatCell(s.cell)} />
                </p>
              )}
              {s.email ? (
                <p className="truncate">
                  <EmailLink email={s.email} />
                </p>
              ) : (
                s.role === "HeadCoach" && (
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold text-red-600 dark:text-red-400">No email yet</p>
                    {p.staff.headEmail(s)}
                  </div>
                )
              )}
              {p.staff.edit?.(s)}
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs">{s.addedBy && `Added by ${s.addedBy}`}</p>
                <span className="flex flex-wrap items-center justify-end gap-2">
                  {p.staff.reset?.ids.includes(s.coachId) && <ResetLoginButton org={p.staff.reset.org} coachId={s.coachId} name={`${s.first} ${s.last}`} />}
                  {p.staff.remove(s)}
                </span>
              </div>
            </PersonRow>
          ))}
        </ul>
      </CollapseCard>
    );
  if (p.only === "roster")
    return (
      <CollapseCard
        inner
        title="Roster"
        count={p.roster.rows.length}
        open
        alert={rosterAlert}
        badge={p.roster.badge}
        actionPad="pr-56"
        action={
          <span className="flex items-center gap-1.5">
            <TextIcon cells={p.roster.cells} label="Text parents" />
            {p.roster.chatKey && (
              <PanelIcon id={`chat-parents-${t.id}`} label={`${t.name} parents chat`}>
                <ChatIcon />
              </PanelIcon>
            )}
            <EmailPanelIcon id={`email-parents-${t.id}`} emails={p.roster.emails} label="Email parents" />
            {p.roster.add}
          </span>
        }
      >
        <CardPanel id={`email-parents-${t.id}`}>
          <div className="pt-3">
            <EmailButtons emails={[...new Set(p.roster.emails.map((e) => e.toLowerCase()))]} label="Email parents" pickHint="" />
          </div>
        </CardPanel>
        {p.roster.chatKey && (
          <CardPanel id={`chat-parents-${t.id}`}>
            <ChatPanel chatKey={p.roster.chatKey} />
          </CardPanel>
        )}
        {dups.length > 0 && (
          <p className="mx-4 mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30">
            Two players have {dupLabel(dups)}. Each player on the team needs their own number.
          </p>
        )}
        {p.rosterDiffs && <TeamRosterWarning diffs={p.rosterDiffs} />}
        <Suspense fallback={null}>
          <TeamDoubles org={p.org} id={t.id} className="mx-4 mb-3" />
        </Suspense>
        {p.roster.note}
        {!p.roster.rows.length && <p className="px-4 pb-4 text-sm text-zinc-500">{p.roster.empty}</p>}
        <ul className="divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-white/5 dark:border-white/5">
          {p.roster.rows.map((r) => (
            <RosterPlayerRow
              key={r.key}
              className="px-4 py-2.5"
              line={
                <>
                  <span className="flex min-w-0 flex-wrap items-center gap-1">
                    <span className="truncate font-medium">
                      <JerseyNumber n={r.number} dup={isDup(r.number, dups)} />
                      {isDup(r.number, dups) && <span className="mr-1.5 text-xs font-semibold text-red-600 dark:text-red-400">duplicate</span>}
                      {r.first} <span className="font-semibold">{r.last}</span>
                    </span>
                    {r.chips}
                    {unlocked.has(playerKey(r.first, r.last)) && <IneligibleChip why="not on locked roster" />}
                    <Suspense fallback={null}>
                      <DoubleChip org={p.org} id={t.id} name={`${r.first} ${r.last}`} />
                    </Suspense>
                  </span>
                  <span className="shrink-0 text-right text-xs text-zinc-400">{r.right}</span>
                </>
              }
              more={r.more}
            />
          ))}
        </ul>
        {p.roster.after}
      </CollapseCard>
    );
  return (
    // A phone: one column. A wide screen: the team, its registrations and Next 10 days on the left; Staff, Roster, Games
    // and the rest on the right.
    // (By the room it has, not the screen: opened inside a narrow list it stays one column.)
    <main className={p.embedded ? "@container rounded-2xl bg-zinc-50 p-3 dark:bg-white/5" : "@container mx-auto w-full max-w-xl flex-1 px-4 py-6 lg:max-w-6xl"}>
      <div className="space-y-4 @4xl:grid @4xl:grid-cols-2 @4xl:items-start @4xl:gap-4 @4xl:space-y-0">
      <div className="space-y-4">
      {p.back && (
        <Link href={p.back} className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-white">
          ← Teams
        </Link>
      )}
      <section className={`${card} p-5`}>
        <div className="flex items-start gap-3">
          {/* Its logo square, with a + on its corner for those who may set the logo (Earl, Dec 13). */}
          <span className="relative shrink-0">
          {p.logo?.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- the team's own logo
            <img src={p.logo.url} alt="" className="size-12 shrink-0 rounded-xl bg-white object-contain ring-1 ring-zinc-950/10" />
          ) : (
            <span
              className={`flex size-12 shrink-0 items-center justify-center rounded-xl text-base font-bold text-white ${
                t.gender === "Boys" ? "bg-thunder-blue" : t.gender === "Coed" ? "bg-emerald-600" : "bg-pink-600"
              }`}
            >
              {t.name.split(" ")[0]}
            </span>
          )}
          {p.logo?.canSet && <TeamLogoPlus id={`logo-${t.id}`} has={!!p.logo.url} />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">
                {t.name}
                {t.altName && !inName(t.name, t.altName) && <span className="font-normal text-zinc-500"> · {t.altName}</span>}
              </h1>
              <Chip tone={t.level === "COMP" ? "orange" : "zinc"}>{t.level}</Chip>
            </div>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              {t.gender} · {t.grades}
            </p>
            {/* Its follower number (devices of its staff, families and followers), when it plays in a League. */}
            <Suspense fallback={null}>
              <TeamFollowers leagueTeamIds={(p.leagues ?? []).flatMap((l) => (l.teamId ? [l.teamId] : []))} />
            </Suspense>
            {t.practiceLocations.length > 0 && <p className="text-sm text-zinc-500 dark:text-zinc-400">Practices: {t.practiceLocations.join(", ")}</p>}
            {t.createdBy && <p className="mt-1 text-xs text-zinc-400">Created by {t.createdBy}</p>}
            {[...p.musts, ...(dups.length ? [`DUPLICATE NUMBERS: ${dupLabel(dups)}` as const] : [])].map((m) => (
              <MustBeEntered key={m} what={m} />
            ))}
            {unlockedNames.length > 0 && (
              <p className="mt-2 rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30">
                <span className="font-semibold">⚠ INELIGIBLE: NOT ON THE LOCKED LEAGUE ROSTER</span>
                <span className="block">{unlockedNames.join(", ")}</span>
                <span className="block text-xs">Ineligible until the League verifies the roster justification.</span>
              </p>
            )}
            <Suspense fallback={null}>
              <TeamDoubles org={p.org} id={t.id} />
            </Suspense>
          </div>
        </div>
        {p.logo?.canSet && <TeamLogoPanel panel={`logo-${t.id}`} kind={p.logo.kind} id={p.logo.id} logo={p.logo.url} />}
        {p.edit}
        {/* Delete team sits with Edit team, in the team's own card. */}
        {p.footer && <div className="mt-2">{p.footer}</div>}
      </section>

      {/* Next game and Next 10 days right under the team's card (Earl, Dec 13: easier to follow). */}
      {p.next7}

      {p.register && (
        <CollapseCard
          title={p.register.title}
          open={p.opened === "register"}
          badge={
            p.register.count > 0 && (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                {p.register.count} open
              </span>
            )
          }
        >
          {p.register.body}
        </CollapseCard>
      )}

      {p.cart && (
        <CollapseCard title="Cart" count={p.cart.count} open={p.opened === "cart"} tint={p.cart.count ? "yellow" : undefined}>
          <div className="px-4 pb-4">{p.cart.body}</div>
        </CollapseCard>
      )}


      </div>

      <div className="space-y-4">
      {/* 🏆 Spring Events (CourtCredit, Earl Dec 25): its selected events, players' availability and Select Events. */}
      {p.springEvents && (
        <CollapseCard title="🏆 Spring Events" count={p.springEvents.count} open>
          {p.springEvents.body}
        </CollapseCard>
      )}
      {/* Current League (Earl, Dec 13): its League roster, its grade's standings and its games, in one card. */}
      <CollapseCard
        title={p.leagues?.length === 1 ? `Current League · ${p.leagues[0].name}` : "Current League"}
        open // starts open (Earl, Dec 13), Standings open inside it
      >
        {/* Its registrations (Earl, Dec 13: on Current League, no card of their own): each program, paid, its
            division and level, its games and its Schedule requests. */}
        {p.programs && p.programs.count > 0 && p.programs.body}
        <div className="space-y-2 px-3 pb-3">
          {/* 📖 League rules and the whole League (every grade's standings and schedule), opened in place. */}
          <LeagueLinks leagues={p.leagues} className="px-1" />
          <TeamStandings leagues={p.leagues} open />
          <CollapseCard inner title="Games" count={p.gamesCount} open={p.opened === "games"}>
            <div className="px-4 pb-4">
              {p.games}
            </div>
          </CollapseCard>
          {/* League roster last (Earl, Dec 13). */}
          {p.leagueRosters && p.leagueRosters.count > 0 && (
            <CollapseCard inner title="League roster" count={p.leagueRosters.count} open={p.opened === "league-roster"}>
              {p.leagueRosters.body}
            </CollapseCard>
          )}
        </div>
      </CollapseCard>

      {/* Staff, Roster, Uniforms, Practices and Playbook in one card (Earl, Dec 13), each still its own card inside;
          its title names what's in it. */}
      <CollapseCard
        title={["Staff", "Roster", ...(p.uniforms ? ["Uniforms"] : []), ...(p.practices ? ["Practices"] : []), ...(p.playbook ? ["Playbook"] : [])].join(" · ")}
        open={["staff", "roster", "uniforms", "practices", "playbook"].includes(p.opened)}
        alert={!hasHead || rosterAlert || !!p.uniforms?.alert}
      >
      <div className="space-y-2 px-3 pb-3">
      <CollapseCard
        inner
        title="Staff"
        count={p.staff.list.length}
        open={p.opened === "staff"}
        alert={!hasHead}
        actionPad="pr-56"
        action={
          <span className="flex items-center gap-1.5">
            <TextIcon cells={p.staff.list.flatMap((s) => (s.cell ? [s.cell] : []))} label="Text staff" />
            {p.staff.chatKey && (
              <PanelIcon id={`chat-team-${t.id}`} label={`${t.name} team chat`}>
                <ChatIcon />
              </PanelIcon>
            )}
            <EmailPanelIcon id={`email-staff-${t.id}`} emails={staffEmails} label="Email staff" />
            {p.staff.add}
          </span>
        }
      >
        {p.staff.addPanel}
        {/* ✉️ Email staff: the email app, or 📋 Copy emails to paste into web mail. */}
        <CardPanel id={`email-staff-${t.id}`}>
          <div className="pt-3">
            <EmailButtons emails={staffEmails} label="Email staff" pickHint="" />
          </div>
        </CardPanel>
        {p.staff.chatKey && (
          <CardPanel id={`chat-team-${t.id}`}>
            <ChatPanel chatKey={p.staff.chatKey} />
          </CardPanel>
        )}
        {!p.staff.list.length && !p.staff.waiting && <p className="px-4 pb-4 text-sm text-zinc-500">No staff yet.</p>}
        {p.staff.waiting && (
          <div className="flex items-center justify-between gap-3 border-t border-zinc-100 px-4 py-3 dark:border-white/5">
            <span className="min-w-0 text-sm">
              <span className="block font-medium">
                {p.staff.waiting.first} {p.staff.waiting.last}
              </span>
              <span className="block text-xs text-zinc-500">Head Coach · no cell or email yet</span>
            </span>
            {p.staff.waiting.tool}
          </div>
        )}
        <ul className="divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-white/5 dark:border-white/5">
          {p.staff.list.map((s) => (
            <PersonRow
              key={`${s.coachId}-${s.role}`}
              first={s.first}
              last={s.last}
              avatarTone={roleTone[s.role as keyof typeof roleTone] ?? "zinc"}
              href={p.staff.viewAs && /^\d+$/.test(s.coachId) ? (s.coachId === p.staff.me ? "/me" : `/me/${s.coachId}`) : undefined}
              collapsed
              chips={
                <>
                  {s.verified && <VerifiedCheck />}
                  <Chip tone={roleTone[s.role as keyof typeof roleTone] ?? "zinc"}>{roleNames[s.role] ?? s.role}</Chip>
                  {p.staff.viewAs && s.coachId !== p.staff.me && /^\d+$/.test(s.coachId) && <ViewAsButton coachId={s.coachId} name={`${s.first} ${s.last}`} />}
                </>
              }
            >
              {s.cell && (
                <p>
                  <PhoneLink cell={s.cell} label={formatCell(s.cell)} />
                </p>
              )}
              {s.email ? (
                <p className="truncate">
                  <EmailLink email={s.email} />
                </p>
              ) : (
                s.role === "HeadCoach" && (
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold text-red-600 dark:text-red-400">No email yet</p>
                    {p.staff.headEmail(s)}
                  </div>
                )
              )}
              {p.staff.edit?.(s)}
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs">{s.addedBy && `Added by ${s.addedBy}`}</p>
                <span className="flex flex-wrap items-center justify-end gap-2">
                  {p.staff.reset?.ids.includes(s.coachId) && <ResetLoginButton org={p.staff.reset.org} coachId={s.coachId} name={`${s.first} ${s.last}`} />}
                  {p.staff.remove(s)}
                </span>
              </div>
            </PersonRow>
          ))}
        </ul>
      </CollapseCard>

      <CollapseCard
        inner
        title="Roster"
        count={p.roster.rows.length}
        open={p.opened === "roster"}
        alert={rosterAlert}
        badge={p.roster.badge}
        actionPad="pr-56"
        action={
          <span className="flex items-center gap-1.5">
            <TextIcon cells={p.roster.cells} label="Text parents" />
            {p.roster.chatKey && (
              <PanelIcon id={`chat-parents-${t.id}`} label={`${t.name} parents chat`}>
                <ChatIcon />
              </PanelIcon>
            )}
            <EmailPanelIcon id={`email-parents-${t.id}`} emails={p.roster.emails} label="Email parents" />
            {p.roster.add}
          </span>
        }
      >
        <CardPanel id={`email-parents-${t.id}`}>
          <div className="pt-3">
            <EmailButtons emails={[...new Set(p.roster.emails.map((e) => e.toLowerCase()))]} label="Email parents" pickHint="" />
          </div>
        </CardPanel>
        {p.roster.chatKey && (
          <CardPanel id={`chat-parents-${t.id}`}>
            <ChatPanel chatKey={p.roster.chatKey} />
          </CardPanel>
        )}
        {dups.length > 0 && (
          <p className="mx-4 mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30">
            Two players have {dupLabel(dups)}. Each player on the team needs their own number.
          </p>
        )}
        {p.rosterDiffs && <TeamRosterWarning diffs={p.rosterDiffs} />}
        <Suspense fallback={null}>
          <TeamDoubles org={p.org} id={t.id} className="mx-4 mb-3" />
        </Suspense>
        {p.roster.note}
        {!p.roster.rows.length && <p className="px-4 pb-4 text-sm text-zinc-500">{p.roster.empty}</p>}
        <ul className="divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-white/5 dark:border-white/5">
          {p.roster.rows.map((r) => (
            <RosterPlayerRow
              key={r.key}
              className="px-4 py-2.5"
              line={
                <>
                  <span className="flex min-w-0 flex-wrap items-center gap-1">
                    <span className="truncate font-medium">
                      <JerseyNumber n={r.number} dup={isDup(r.number, dups)} />
                      {isDup(r.number, dups) && <span className="mr-1.5 text-xs font-semibold text-red-600 dark:text-red-400">duplicate</span>}
                      {r.first} <span className="font-semibold">{r.last}</span>
                    </span>
                    {r.chips}
                    {unlocked.has(playerKey(r.first, r.last)) && <IneligibleChip why="not on locked roster" />}
                    <Suspense fallback={null}>
                      <DoubleChip org={p.org} id={t.id} name={`${r.first} ${r.last}`} />
                    </Suspense>
                  </span>
                  <span className="shrink-0 text-right text-xs text-zinc-400">{r.right}</span>
                </>
              }
              more={r.more}
            />
          ))}
        </ul>
        {p.roster.after}
      </CollapseCard>

      {p.uniforms && (
        <CollapseCard inner title="Uniforms" count={p.uniforms.count} open={p.opened === "uniforms"} alert={p.uniforms.alert}>
          {p.uniforms.body}
        </CollapseCard>
      )}

      {p.practices && (
        <CollapseCard inner title="Practices" count={p.practices.count} open={p.opened === "practices"} action={p.practices.action}>
          {p.practices.body}
        </CollapseCard>
      )}

      {p.playbook && (
        <CollapseCard inner title="Playbook" count={p.playbook.count} open={p.opened === "playbook"} action={p.playbook.action}>
          {p.playbook.body}
        </CollapseCard>
      )}
      </div>
      </CollapseCard>

      {/* What's New and Support, for everyone here. */}
      {!p.embedded && (
        <Suspense fallback={null}>
          <SupportCards org={p.org} />
        </Suspense>
      )}
      </div>
      </div>
    </main>
  );
}

// 📖 League rules and 🏆 League standings & schedule for the Leagues the team plays in, each opening in place: in the
// team's own card (under its name), and in Current Registrations (or, without it, at the top of Games), on every
// organization's team page.
function LeagueLinks({ leagues, className }: { leagues: TeamLeague[] | undefined; className: string }) {
  if (!leagues?.length) return null;
  return (
    <div className={`space-y-2 ${className}`}>
      <RulesLinks rules={leagues.flatMap((l) => (l.href ? [{ id: l.id, name: l.name, href: l.href }] : []))} />
      <LeagueInfo leagues={leagues} />
    </div>
  );
}
