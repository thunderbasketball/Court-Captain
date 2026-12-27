import { Suspense } from "react";
import { findRegEvent } from "@/lib/registration-links";
import { RegisterTeamsCard } from "../../leagues/LeagueButtons";
import NewTeamCard from "./NewTeamCard";
import { signupMe } from "@/lib/team-signup";
import { findEvent } from "@/lib/event-link";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { hasFeature } from "@/lib/features";
import { orgMetadata } from "@/lib/org-metadata";
import { orgInfo, orgName } from "@/lib/org-registry";
import { currentUser } from "@/lib/auth/server";
import { orgPrograms } from "@/lib/org-leagues";
import { thunderPrograms } from "@/lib/thunder-leagues";
import RegisterPrograms from "../../RegisterPrograms";
import { GRADE_CHOICES } from "@/lib/scenic-teams";
import { openPrograms } from "@/lib/team-signup";
import { easternDate } from "@/lib/time";
import OrgLogo from "../../OrgLogo";
import { card } from "../../ui";
import { TeamSignupForm } from "./TeamSignupForm";
import type { ReactNode } from "react";
import type { SessionUser } from "@/lib/auth/service";
import { AddTeamPanel } from "../../AddTeam";
import { NewSeasonTeam } from "../../org/thunder/teams/SeasonTeamTools";
import { addTeam } from "../../org/[slug]/teams/actions";
import { hasArea } from "@/lib/org-admin";
import { personOptions } from "@/lib/teams";
import { seasonLevels } from "@/lib/team-levels";
import { listOrgCoaches } from "@/lib/org-teams";
import { recAllowed } from "@/lib/rec-orgs";
import CartList from "../../cart/CartList";
import { getCart } from "@/lib/cart";
import { stripeApi } from "@/lib/stripe/client";

export async function generateMetadata({ params }: PageProps<"/register-team/[org]">): Promise<Metadata> {
  return orgMetadata((await params).org);
}

export default function RegisterTeamPage({ params, searchParams }: PageProps<"/register-team/[org]">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-10">
      <Suspense fallback={<p className="text-center text-zinc-500">Loading…</p>}>
        <RegisterTeam params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Register an organization's teams (SPEC.md section 13), no login needed: linked from the organization's login page while it has Team
// Registrations on. Scenic City only (its League teams).
async function RegisterTeam({
  params,
  searchParams,
}: {
  params: PageProps<"/register-team/[org]">["params"];
  searchParams: PageProps<"/register-team/[org]">["searchParams"];
}) {
  const { org } = await params;
  if (org !== "scenic-city" || !(await hasFeature(db, org, "team-registration"))) notFound();
  const o = await orgInfo(db, org);
  if (!o) notFound();
  const programs = await openPrograms(db, new Date());
  const sp = await searchParams;
  const asked = typeof sp.program === "string" ? sp.program : undefined;
  const chosen = typeof sp.team === "string" ? sp.team : undefined; // One team: the team picked on the form, checked
  // An event's own link (?program=2027-SC-March-Shootout, or an old ?program=5; Earl Dec 27): its name and dates head
  // the page, so teams know what they're entering.
  const event = findEvent(programs, asked);
  const preset = event?.id;
  // A link to an event that isn't open (Earl, Dec 27): named, with when it opens or closed, in a banner.
  const closed = asked && !event ? await closedEvent(asked) : null;
  const user = await currentUser(); // logged in: no "Already registered? Log in"; the form starts from their login
  const me = user && !user.actingBy ? await signupMe(db, user.coachId) : null;
  const mine = await myTeamsToRegister(preset);
  const adders = event && user ? await Promise.all(mine.map((m) => addHere(user, m.org, event.startsOn))) : [];
  // Their cart (every organization's teams they've added, Earl Dec 27): paid from here.
  const cart = user ? await getCart({ pool: db, stripe: stripeApi(), now: () => new Date() }, user) : null;
  // Changes when something goes in or out of the cart: each Register card loads its team list again (Earl, Dec 27).
  const cartKey = (cart?.groups ?? []).flatMap((g) => g.lines.map((l) => l.id)).sort().join(",");
  return (
    <>
      <Link href={`/login/${org}`} className="mb-4 inline-block text-sm font-medium text-thunder-blue hover:underline dark:text-blue-400">
        ← Back to {o.name}
      </Link>
      <div className="mb-6 flex flex-col items-center gap-2 text-center">
        <OrgLogo src={o.bigLogo} name={o.name} color={o.color} className="size-24 rounded-2xl text-4xl" />
        <h1 className="text-xl font-semibold tracking-tight">{event ? `Register for ${event.name}` : "Register new teams"}</h1>
        <p className="text-sm text-zinc-500">
          {event ? `${eventDates(event.startsOn, event.endsOn)} · ${o.name}` : o.name}
        </p>
        {event && <p className="text-xs text-zinc-500">Registration closes {eventDates(event.regCloses, event.regCloses)}</p>}
      </div>
      {asked && !event && (
        <div role="alert" className="mb-6 rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-center dark:border-amber-500/60 dark:bg-amber-500/10">
          <p className="text-lg font-bold text-amber-900 dark:text-amber-200">
            {closed ? `${closed.name}: registration isn't open` : "That event isn't open for registration"}
          </p>
          {closed?.when && <p className="mt-1 text-sm font-semibold text-amber-900 dark:text-amber-200">{closed.when}</p>}
          <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
            {programs.length ? "These events are open now:" : "No events are open for registration right now."}
          </p>
        </div>
      )}
      {/* Logged in and running an organization's teams (Earl, Dec 26): its teams for this event's dates, to register. */}
      {/* An event's own link: each organization's teams on a card that opens to them (Earl, Dec 27). */}
      {cart && (cart.count > 0 || cart.gone.length > 0) && (
        <div className={`${card} mb-4 space-y-2 p-5`}>
          <h2 className="font-semibold">Your cart{cart.count ? ` (${cart.count})` : ""}</h2>
          <CartList cart={cart} canPay={!user?.actingBy} />
        </div>
      )}
      {event &&
        mine.map((m, i) => (
          <div key={m.org} className="mb-4">
            <RegisterTeamsCard
              org={m.org}
              name={m.name}
              programId={event.id}
              program={event.name}
              preselect={chosen}
              open={!!chosen}
              add={adders[i]?.add}
              teamsKey={`${adders[i]?.key ?? ""}|${cartKey}`}
            />
          </div>
        ))}
      {!event && mine.map((m) => (
        <div key={m.org} className={`${card} mb-4 space-y-2 p-5`}>
          <h2 className="font-semibold">Register {m.name}&apos;s teams</h2>
          <p className="text-sm text-zinc-500">
            Your teams whose season is on for {m.progs.programs.length === 1 ? "this event" : "these events"}. Tap Pick teams,
            check the ones that will play, then Register.
          </p>
          {chosen && <p className="text-sm font-medium">Tap Pick teams: the team you picked is checked. Then Register.</p>}
          <RegisterPrograms org={m.org} progs={m.progs} pick preselect={chosen} />
        </div>
      ))}
      {/* The NEW teams part, set apart from your teams above (Earl, Dec 27). */}
      {mine.length > 0 && (
        <div className="mt-8 mb-3 border-t-2 border-dashed border-zinc-300 pt-5 dark:border-white/15">
          <h2 className="text-lg font-bold">
            <span className="mr-1.5 rounded-md bg-emerald-600 px-1.5 py-0.5 text-xs font-bold tracking-wide text-white uppercase align-middle">New</span>
            Teams not in the app yet
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
            Only for a team that isn&apos;t on CourtCaptain yet. Your existing teams are registered above.
          </p>
        </div>
      )}
      {mine.length > 0 && event ? (
        <NewTeamCard>
          <TeamSignupForm
            org={org}
            grades={GRADE_CHOICES}
            programs={programs}
            today={easternDate(new Date())}
            preset={preset}
            me={me}
            teamsAbove
          />
        </NewTeamCard>
      ) : (
      <div className={`${card} p-5`}>
        {programs.length ? (
          <TeamSignupForm
            org={org}
            grades={GRADE_CHOICES}
            programs={programs}
            today={easternDate(new Date())}
            preset={preset}
            me={me}
          />
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-300">Team registration isn&apos;t open right now.</p>
        )}
      </div>
      )}
      {!user && (
        <p className="mt-6 text-center text-sm">
          <Link href={`/login/${org}`} className="text-thunder-blue hover:underline">
            Already registered? Log in
          </Link>
        </p>
      )}
    </>
  );
}

// The organizations whose teams the logged-in person registers (Thunder: a Director of Programs; another: its Admins
// and Directors of Programs, checked by thunderPrograms and orgPrograms), each with the event linked (or every open
// one) that has teams of theirs whose season is on then. Not logged in, or none: nothing.
// The event a link names when it isn't open: its name, and when registration opens or closed.
async function closedEvent(asked: string): Promise<{ name: string; when: string } | null> {
  const p = await findRegEvent(db, asked).catch(() => null);
  if (!p) return null;
  const r = (
    await db.query<{ opens: string | null; closes: string | null }>("select reg_opens::text as opens, reg_closes::text as closes from scenic_programs where id = $1", [p.id])
  ).rows[0];
  const today = easternDate(new Date());
  const when =
    r?.opens && r.opens > today
      ? `Registration opens ${eventDates(r.opens, r.opens)}.`
      : r?.closes && r.closes < today
        ? `Registration closed ${eventDates(r.closes, r.closes)}.`
        : "";
  return { name: p.name, when };
}

async function myTeamsToRegister(preset: string | undefined) {
  const user = await currentUser();
  if (!user) return [];
  const deps = { pool: db, now: () => new Date() };
  const orgs = (
    await db.query<{ org: string }>("select distinct org from org_roles where coach_id = $1 and org not in ('thunder', 'scenic-city')", [user.coachId])
  ).rows.map((r) => r.org);
  const lists = await Promise.all([
    thunderPrograms(deps, user).then((p) => ({ org: "thunder", progs: p })),
    ...orgs.map((o) => orgPrograms(deps, user, o).then((p) => ({ org: o, progs: p }))),
  ]);
  const out = [];
  for (const { org, progs } of lists) {
    if (!progs) continue;
    const shown = progs.programs.filter((p) => p.status === "open" && (preset ? p.id === preset : true) && p.registered + p.unregistered > 0);
    if (shown.length) out.push({ org, name: await orgName(db, org), progs: { ...progs, programs: shown } });
  }
  return out;
}

// The round + on an organization's Register card (Earl, Dec 27): its usual Add a team form, for the people who add
// its teams. Thunder: into the Season that covers the event's start (none: no +). Another organization: its teams list.
// The key (newest team's id) changes when a team is added, so the card reloads its teams.
async function addHere(user: SessionUser, org: string, eventStart: string): Promise<{ add: ReactNode; key: string } | null> {
  const me = { value: `user:${user.coachId}`, firstName: user.firstName, lastName: user.lastName };
  if (org === "thunder") {
    if (!hasArea(user, "teams")) return null;
    const season = (
      await db.query<{ id: string; name: string }>(
        `select s.id::text, s.name from player_programs s
          where s.org = 'thunder' and s.kind = 'Season'
            and coalesce(s.starts_on, '-infinity') <= $1::date
            and $1::date <= coalesce(s.ends_on,
                  (select min(n.starts_on) - 1 from player_programs n
                    where n.org = s.org and n.kind = 'Season' and n.starts_on > coalesce(s.starts_on, '-infinity')),
                  'infinity')
          order by s.starts_on desc nulls last limit 1`,
        [eventStart],
      )
    ).rows[0];
    if (!season) return null;
    const [people, levels, key, onStaff] = await Promise.all([
      personOptions({ pool: db, now: () => new Date() }, user),
      seasonLevels(db, season.id),
      db.query<{ k: string }>("select coalesce(max(id), 0)::text as k from teams"),
      db.query<{ id: string }>("select distinct 'user:' || coach_id as id from team_staff"),
    ]);
    // Head coach choices: only Thunder's staff (its Directors and Coaches, and anyone on a team's staff), not every
    // login or volunteer parent (Earl, Dec 27). Anyone else: New person…
    const staffIds = new Set(onStaff.rows.map((r) => r.id));
    const staff = people.users.filter((p) => p.detail !== "User" || staffIds.has(p.value));
    return {
      add: <NewSeasonTeam season={season.id} seasonName={season.name} levels={levels} people={staff} me={me} />,
      key: key.rows[0].k,
    };
  }
  const coaches = await listOrgCoaches({ pool: db, now: () => new Date() }, user, org);
  if (!coaches) return null;
  const [info, recOk, key] = await Promise.all([
    orgInfo(db, org),
    recAllowed(db, org, new Date()),
    db.query<{ k: string }>("select coalesce(max(id), 0)::text as k from org_teams where org = $1", [org]),
  ]);
  return {
    add: (
      <AddTeamPanel
        orgName={info?.short || info?.name || org}
        me={me}
        people={coaches.map((c) => {
          const [firstName, ...rest] = c.name.split(" ");
          return { value: `user:${c.id}`, firstName, lastName: rest.join(" "), detail: "Coach" };
        })}
        create={addTeam.bind(null, org)}
        preK
        noRec={!recOk}
      />
    ),
    key: key.rows[0].k,
  };
}

// "Mar 13–14, 2027", "Apr 30 – May 2, 2027" or "Mar 19, 2027", from YYYY-MM-DD dates.
function eventDates(start: string, end: string | null) {
  const d = (x: string) => new Date(`${x}T12:00:00Z`);
  const md = (x: string) => d(x).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const year = d(end ?? start).getUTCFullYear();
  if (!end || end === start) return `${md(start)}, ${year}`;
  if (start.slice(0, 7) === end.slice(0, 7)) return `${md(start)}–${d(end).getUTCDate()}, ${year}`;
  return `${md(start)} – ${md(end)}, ${year}`;
}
