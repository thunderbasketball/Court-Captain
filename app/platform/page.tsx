import { Suspense } from "react";
import PushTest from "./PushTest";
import { pushPhones } from "@/lib/push";
import { redirect } from "next/navigation";
import { currentUser, devBypass } from "@/lib/auth/server";
import { db } from "@/lib/db";
import OrgLogo from "../OrgLogo";
import { AREAS } from "@/lib/org-admin";
import { platformOverview } from "@/lib/platform";
import { GROUP_OVER, featureGroup, groupByFeatures } from "@/lib/org-groups";
import { TZ } from "@/lib/time";
import AppHeader from "../AppHeader";
import { card, EmailLink, PageTitle, PhoneLink } from "../ui";
import { ResetLoginButton } from "../ResetLoginButton";
import { ViewAsButton } from "../ViewAsButton";
import MembersCards from "../MembersCards";
import { formatCell } from "@/lib/phone";
import { AddOwner, AddStaff, DeleteOrganization, FeatureSwitch, FeaturesGear, FeaturesPanel, RemoveOwner, RemoveStaff } from "./PlatformTools";
import SupportAdmin from "./SupportAdmin";
import Versions from "./Versions";
import OrgTypesBody from "./OrgTypes";
import { AnalyticsBody, BottlenecksBody, NextStepsBody, PeopleBody, TodoBody } from "./Health";
import { VERSION } from "@/lib/whats-new";
import { listArticles } from "@/lib/support";
import { recentPackets } from "@/lib/backup-packet";
import SendBackupPacket from "./BackupPacket";
import PlatformVisits from "./PlatformVisits";
import ClassicUse from "./ClassicUse";
import { platformVisits } from "@/lib/platform-visits";
import { RATINGS_VIEWERS, ratingsReport } from "@/lib/official-ratings";
import { timeLabel } from "@/lib/time";

const AREA_NAMES = Object.fromEntries(AREAS.map((a) => [a.key, a.name])) as Record<string, string>;

export default function PlatformPage({ searchParams }: PageProps<"/platform">) {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">Loading…</p>}>
      <Platform searchParams={searchParams} />
    </Suspense>
  );
}

// CourtCaptain's own page (SPEC.md section 14): CourtCaptain staff only. The same stack of cards as every Home (no tabs;
// only open cards are built): Analytics, Bottlenecks, Next steps and To do (lib/platform-health), Organizations (grouped by features; each opens for its Owners, Admins, Directors and
// features), Org types & features (lib/platform-org-types), Staff (CourtCaptain Owners and Admins; Owners add and remove Admins) and Support.
async function Platform({ searchParams }: { searchParams: PageProps<"/platform">["searchParams"] }) {
  const sp = await searchParams;
  // `?open=orgs,staff`; an old `?tab=staff` link opens that card.
  const open = typeof sp.open === "string" ? sp.open : typeof sp.tab === "string" ? sp.tab : null;
  const user = await currentUser();
  if (!user) redirect(devBypass ? "/dev-login" : "/login");
  const data = await platformOverview({ pool: db, now: () => new Date() }, user);
  if (!data) redirect("/");
  // The checked values, for the cards below.
  const ov = data;
  const me = user;
  const date = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ });
  const how: Record<string, string> = { setup: "set up", comp: "free", purchase: "bought" };

  const staffBody = <StaffSection />;
  // The To do list's open count (cheap; the health cards are read only when opened).
  const openTodos = (await db.query<{ n: number }>("select count(*)::int as n from platform_todos where done_at is null")).rows[0].n;
  const orgsBody = <OrgsSection />;
  return (
    <>
      <AppHeader user={user} context="platform" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 lg:max-w-6xl">
        <PageTitle title="CourtCaptain" subtitle={`${data.orgs.length} organizations · ${data.platformAdmins.length} staff`} />
        {/* Visits to every organization's pages: Last 24 Hrs, Last 7 Days, Last 12 Weeks (built while the cards wait). */}
        <Suspense fallback={<div className="mb-4 h-56 animate-pulse rounded-2xl bg-zinc-100 dark:bg-white/5" />}>
          <VisitsTrend coachId={user.coachId} />
        </Suspense>
        {/* Who goes back to the Classic view, and what they open there (Earl, Dec 21). */}
        <Suspense fallback={null}>
          <ClassicUse />
        </Suspense>
        <MembersCards
          heading={null}
          open={open}
          cards={[
            { key: "analytics", title: "Analytics", body: <AnalyticsBody user={user} />, wide: true },
            { key: "bottlenecks", title: "Bottlenecks", body: <BottlenecksBody user={user} /> },
            { key: "next", title: "Next steps", body: <NextStepsBody user={user} /> },
            { key: "todo", title: "To do", count: openTodos, body: <TodoBody user={user} /> },
            { key: "people", title: "People", count: (await db.query<{ n: number }>("select count(*)::int as n from users")).rows[0].n, body: <PeopleBody user={user} /> },
            { key: "orgs", title: "Organizations", count: data.orgs.length, body: orgsBody },
            { key: "types", title: "Org types & features", count: data.orgs.length, body: <OrgTypesBody user={user} />, wide: true },
            { key: "staff", title: "Staff", count: data.platformAdmins.length, body: staffBody },
            { key: "backup", title: "Game Day backup", body: <BackupBody /> },
            // Head Coaches' anonymous officiating ratings: CourtCaptain's Owners only, while the data is checked.
            ...(ov.isOwner && RATINGS_VIEWERS.includes(me.coachId) ? [{ key: "ratings", title: "Officiating ratings", body: <RatingsBody /> }] : []),
            {
              key: "phone-app",
              title: "📲 Phone app",
              count: (await db.query<{ n: number }>("select count(*)::int as n from push_devices")).rows[0].n,
              body: <PushTest phones={await pushPhones(db, me.coachId)} />,
            },
            { key: "versions", title: "Versions", count: VERSION, body: <Versions /> },
            { key: "support", title: "Support", body: <SupportBody /> },
          ]}
        />
      </main>
    </>
  );

  // Doomsday: the printable packet emailed every night (lib/backup-packet), its latest sends, and Send now (Owners).
  async function RatingsBody() {
    const r = await ratingsReport(db, me);
    if (!r) return <p className="text-sm text-zinc-500">CourtCaptain&apos;s Owners only.</p>;
    if (!r.count) return <p className="text-sm text-zinc-500">No ratings yet. Head Coaches are asked after each game they play, from Dec 5.</p>;
    const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const tone = (a: number) => (a >= 4 ? "text-emerald-700 dark:text-emerald-400" : a >= 3 ? "text-amber-700 dark:text-amber-400" : "text-red-600 dark:text-red-400");
    return (
      <div className="space-y-3 text-sm">
        <p>
          <span className={`text-2xl font-semibold tabular-nums ${tone(r.average ?? 0)}`}>{r.average?.toFixed(2)}</span>{" "}
          <span className="text-zinc-500">
            average of {r.count} rating{r.count === 1 ? "" : "s"} (1 worst, 5 best; each Head Coach rates each game once, 2 votes a game). Only you see this.
          </span>
        </p>
        <details open>
          <summary className="cursor-pointer font-semibold">By official, lowest first ({r.officials.length})</summary>
          <ul className="mt-1 divide-y divide-zinc-100 dark:divide-white/5">
            {r.officials.map((o) => (
              <li key={o.name} className="flex justify-between gap-2 py-1">
                <span>{o.name}</span>
                <span className="tabular-nums">
                  <span className={`font-semibold ${tone(o.average)}`}>{o.average.toFixed(2)}</span> <span className="text-xs text-zinc-500">({o.count})</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
        <details>
          <summary className="cursor-pointer font-semibold">By Head Coach, lowest first ({r.coaches.length}): the average they give</summary>
          <ul className="mt-1 divide-y divide-zinc-100 dark:divide-white/5">
            {r.coaches.map((c) => (
              <li key={`${c.name}-${c.team}`} className="flex justify-between gap-2 py-1">
                <span className="min-w-0">
                  {c.name} {c.team && <span className="text-xs text-zinc-500">· {c.team}</span>}
                </span>
                <span className="shrink-0 tabular-nums">
                  <span className={`font-semibold ${tone(c.average)}`}>{c.average.toFixed(2)}</span> <span className="text-xs text-zinc-500">({c.count})</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
        <details>
          <summary className="cursor-pointer font-semibold">By game, newest first</summary>
          <ul className="mt-1 divide-y divide-zinc-100 dark:divide-white/5">
            {r.games.map((g, i) => (
              <li key={i} className="py-1.5">
                <div className="flex justify-between gap-2">
                  <span className="min-w-0">{g.game}</span>
                  <span className="shrink-0 tabular-nums">
                    <span className="font-semibold">{g.ratings.join(", ")}</span> <span className="text-xs text-zinc-500">({g.ratings.length} of 2 votes)</span>
                  </span>
                </div>
                <p className="text-xs text-zinc-500">
                  {day(g.day)} · {timeLabel(g.starts)}
                  {g.gym && ` · ${g.gym}`} · {g.officials.length ? g.officials.join(", ") : "no officials in the app"}
                </p>
              </li>
            ))}
          </ul>
        </details>
      </div>
    );
  }

  async function BackupBody() {
    const list = await recentPackets(db);
    const when = (d: Date) => d.toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    return (
      <div className="space-y-3 text-sm">
        <p className="text-zinc-600 dark:text-zinc-300">
          If the app is down on a Game Day, run it on paper. Every night at midnight, Sunday night through Friday night, CourtCaptain&apos;s Owners are
          emailed a packet for the week&apos;s Scenic City Game Days: schedule by facility, schedule by division, scoresheets with rosters, and coach
          contacts. Open the files on any phone or computer (no login) and print. The newest email is the most up to date.
        </p>
        {ov.isOwner && <SendBackupPacket />}
        <ul className="divide-y divide-zinc-100 dark:divide-white/5">
          {list.map((x, i) => (
            <li key={i} className="py-1.5">
              <span className="font-medium">{when(x.sent_at)}</span> <span className="text-zinc-500">· {x.how === "nightly" ? "nightly" : `sent by ${x.how}`}</span>
              <span className={`block text-xs ${x.problem && !x.sent_to.length ? "text-amber-700 dark:text-amber-300" : "text-zinc-500"}`}>
                {x.sent_to.length ? `${x.days.map(day).join(", ")} → ${x.sent_to.join(", ")}` : x.problem}
              </span>
            </li>
          ))}
          {!list.length && <li className="py-1.5 text-zinc-500">None sent yet.</li>}
        </ul>
      </div>
    );
  }

  function StaffSection() {
    return (
          <section>
            <div className="mb-2 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm text-zinc-500">
                  Owner-level access to every organization, in the background (not shown on organization pages).
                </p>
              </div>
              {ov.isOwner && <AddStaff options={ov.staffOptions} />}
            </div>
            <ul className="divide-y divide-zinc-100 dark:divide-white/5">
              {ov.platformAdmins.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span>
                    <span className="font-medium">{a.name}</span> <PhoneLink cell={a.cell} label={formatCell(a.cell)} />
                    <span className="block text-xs text-thunder-blue dark:text-blue-300">
                      CourtCaptain {a.role}
                      {a.role === "Admin" && <span className="text-zinc-500"> · added by {a.grantedBy}</span>}
                    </span>
                  </span>
                  {ov.isOwner && a.role === "Admin" && <RemoveStaff coachId={a.id} name={a.name} />}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-zinc-500">Owners add and remove Admins. Owners can&apos;t be removed here.</p>
          </section>
    );
  }

  function OrgsSection() {
    return (
          <div className="grid gap-4">
            {/* More than 4: grouped by their features ("CourtOrg + CourtSync"), each group tapped open. */}
            {(ov.orgs.length > GROUP_OVER
              ? groupByFeatures(ov.orgs.map((o) => ({ ...o, group: featureGroup(o.features.filter((f) => f.on).map((f) => f.key)) })))
              : [{ label: "", orgs: ov.orgs }]
            ).map((g) => {
              const cards = (
                <div className="grid gap-3">
                  {g.orgs.map((o) => (
                    <details key={o.slug} className={`${card} group overflow-hidden`}>
                      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
                        {/* The logo opens the organization (like the logo menu); the rest of the card opens or closes it. */}
                        <a
                          href={`/switch?org=${o.slug}`}
                          aria-label={`Open ${o.name}`}
                          title={`Open ${o.name}`}
                          className="shrink-0 rounded-lg ring-offset-2 hover:ring-2 hover:ring-thunder-blue"
                        >
                          <OrgLogo src={o.logo} name={o.name} color={o.color} className="size-10 rounded-lg" />
                        </a>
                        <div className="min-w-0 flex-1">
                          <h2 className="font-semibold">
                            {o.name}
                            <span className="ml-1.5 rounded bg-zinc-100 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                              {o.abbr}
                            </span>
                          </h2>
                          <p className="text-xs text-zinc-500">
                            {o.owners.length ? `Owner: ${o.owners.map((d) => d.name).join(", ")}` : "No owner yet"} ·{" "}
                            {o.features.filter((f) => f.on).length} features on · /login/{o.slug}
                          </p>
                          {/* Its numbers at a glance, without opening the card. */}
                          <dl className="mt-2 grid grid-cols-4 gap-1.5 text-center">
                            {[
                              { label: "People", value: o.stats.people },
                              { label: "Teams", value: o.stats.teams },
                              { label: "Players", value: o.stats.players ?? "—" },
                              { label: "Visits wk", value: o.stats.visitsWeek, note: `${o.stats.visitsToday} today` },
                            ].map((m) => (
                              <div key={m.label} className="rounded-lg bg-zinc-50 px-1 py-1.5 dark:bg-white/5">
                                <dt className="text-[11px] text-zinc-500">{m.label}</dt>
                                <dd className="text-base font-semibold tabular-nums">{m.value}</dd>
                                {m.note && <dd className="text-[10px] text-zinc-500">{m.note}</dd>}
                              </div>
                            ))}
                          </dl>
                          {o.stats.coachUse && (
                            <p className="mt-1.5 text-xs text-zinc-500">
                              Coaches using the app, last 7 days:{" "}
                              <span className="font-medium text-zinc-800 dark:text-zinc-100">
                                {o.stats.coachUse.percent}% ({o.stats.coachUse.using} of {o.stats.coachUse.total})
                              </span>
                            </p>
                          )}
                        </div>
                        {/* The gear: this organization's features, opened at the top of its card (no pop-up). */}
                        <FeaturesGear org={o.slug} orgName={o.name} />
                        <svg
                          viewBox="0 0 20 20"
                          fill="currentColor"
                          aria-hidden
                          className="size-5 text-zinc-400 transition-transform [details[open]>summary_&]:rotate-180"
                        >
                          <path d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" />
                        </svg>
                      </summary>
                      <FeaturesPanel org={o.slug} orgName={o.name}>
                        <p className="text-sm text-zinc-500">{o.features.filter((f) => f.on).length} on</p>
                        <ul className="divide-y divide-zinc-950/5 dark:divide-white/10">
                          {o.features.map((f) => (
                            <li key={f.key} className="flex items-center justify-between gap-3 py-2">
                              <div className="min-w-0">
                                <p className={`text-sm font-medium ${f.on ? "" : "text-zinc-500"}`}>{f.name}</p>
                                <p className="text-xs text-zinc-500">
                                  {f.always
                                    ? "Comes with every organization"
                                    : f.since
                                      ? `On since ${date(f.since)} (${how[f.source ?? ""] ?? f.source})`
                                      : "Off"}
                                </p>
                              </div>
                              {!f.always && <FeatureSwitch org={o.slug} orgName={o.name} feature={f.key} name={f.name} on={f.on} />}
                            </li>
                          ))}
                        </ul>
                        {o.slug !== "thunder" && o.slug !== "scenic-city" && (
                          <DeleteOrganization org={o.slug} orgName={o.name} teams={o.stats.teams} />
                        )}
                      </FeaturesPanel>
                      <div className="border-t border-zinc-100 p-4 dark:border-white/5">
                        <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Owners</h3>
                        {/* Each Owner's contact info, View as (view only) for support, and 🔑 Reset login (PIN 1234, email cleared). */}
                        <ul className="mb-2 divide-y divide-zinc-100 rounded-xl ring-1 ring-zinc-950/10 dark:divide-white/5 dark:ring-white/10">
                          {o.owners.map((d) => (
                            <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                              <span className="min-w-0">
                                <span className="block font-medium">{d.name}</span>
                                <span className="block text-zinc-500">
                                  {d.cell ? <PhoneLink cell={d.cell} label={formatCell(d.cell)} /> : "No cell"}
                                </span>
                                <span className="block truncate text-zinc-500">
                                  {d.email ? <EmailLink email={d.email} /> : "No email"}
                                </span>
                              </span>
                              <span className="flex shrink-0 items-center gap-2">
                                {d.id !== me.coachId && <ViewAsButton coachId={d.id} name={d.name} />}
                                {d.id !== me.coachId && <ResetLoginButton org={o.slug} coachId={d.id} name={d.name} />}
                                <RemoveOwner org={o.slug} orgName={o.name} coachId={d.id} name={d.name} />
                              </span>
                            </li>
                          ))}
                          {o.owners.length === 0 && <li className="px-3 py-2.5 text-sm text-red-600">None yet: add one.</li>}
                        </ul>
                        <div className="mb-4">
                          <AddOwner org={o.slug} options={o.options} />
                        </div>

                        <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Admins</h3>
                        <p className="mb-4 text-sm">
                          {o.admins.length ? (
                            o.admins.map((a) => a.name).join(", ")
                          ) : (
                            <span className="text-zinc-500">None besides the Owners.</span>
                          )}
                        </p>

                        <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Directors</h3>
                        <ul className="mb-4 text-sm">
                          {o.directors.map((d) => (
                            <li key={d.id} className="py-0.5">
                              <span className="font-medium">{d.name}</span>
                              <span className="text-zinc-500">
                                {" "}
                                · {d.areas.length ? d.areas.map((a) => AREA_NAMES[a]).join(", ") : "no areas yet"}
                              </span>
                            </li>
                          ))}
                          {o.directors.length === 0 && <li className="text-zinc-500">None besides the Admins.</li>}
                        </ul>
                        <p className="-mt-3 mb-4 text-xs text-zinc-500">
                          Owners choose Admins and Admins choose Directors, on the organization&apos;s Users page.
                        </p>
                      </div>
                    </details>
                  ))}
                </div>
              );
              return g.label ? (
                <details key={g.label} className="group/k">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-1 py-2 [&::-webkit-details-marker]:hidden">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                      <h2 className="text-sm font-semibold text-zinc-600 dark:text-zinc-300">
                        {g.label} <span className="font-normal text-zinc-400">({g.orgs.length})</span>
                      </h2>
                      {/* Collapsed: each organization's small logo (tap one to open it). */}
                      <span className="flex flex-wrap gap-1.5 group-open/k:hidden">
                        {g.orgs.map((o) => (
                          <a key={o.slug} href={`/switch?org=${o.slug}`} title={`Open ${o.name}`} aria-label={`Open ${o.name}`}>
                            <OrgLogo src={o.logo} name={o.name} color={o.color} className="size-7 rounded-md" />
                          </a>
                        ))}
                      </span>
                    </span>
                    <span className="shrink-0 text-zinc-400 transition-transform [details[open]>summary_&]:rotate-90">›</span>
                  </summary>
                  <div className="mt-2">{cards}</div>
                </details>
              ) : (
                <div key="all">{cards}</div>
              );
            })}
          </div>
    );
  }
}

// Support: its questions and guides (built only when the card is open).
async function SupportBody() {
  return <SupportAdmin articles={await listArticles(db, true)} />;
}

async function VisitsTrend({ coachId }: { coachId: string }) {
  const stats = await platformVisits({ pool: db, now: () => new Date() }, { coachId });
  return stats ? <PlatformVisits stats={stats} /> : null;
}
