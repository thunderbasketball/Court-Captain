"use client";
import { ManageGear, ManagePanel, PartCard, TeamToolsRow, useTeamParts } from "./team-tools";
import LeagueSpotlight from "../../../login/[org]/LeagueSpotlight";

// A team's page on the sheet (tap any team name): its record and place, Power Index and ☆, its next game (Directions),
// results (each opponent tappable too), its roster by public names, and its grade's standings with it lit.
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { FollowStar } from "../../../FollowTeams";
import { LevelTag } from "../../../ui";
import { teamInfoAction, type TeamInfo } from "./actions";
import TeamLink from "./TeamLink";
import VisibleTo, { TEAM_VISIBLE } from "./VisibleTo";
import { formatCell } from "@/lib/phone";
import { ViewAsButton } from "../../../ViewAsButton";
import { clock, dayLabel, tint } from "./parts";

const ord = (n: number) =>
  `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;

// `onBack` left out: no ← button (inside a Coach's At a Glance card). `upcoming`: shown as Next 10 days in place of Next game
// (a Coach: games, scrimmages and practices).
// `slim`: in the PC's narrow left menu (⭐ My teams): two numbers a row, a smaller name, no standings.
export default function TeamPage({
  org,
  programId,
  id,
  today,
  onBack,
  backLabel,
  slim = false,
  staffView = false,
  upcoming,
  onHero,
}: {
  org: string;
  programId: string;
  id: string;
  today: string;
  onBack?: () => void;
  backLabel?: string;
  slim?: boolean;
  staffView?: boolean | null; // null: seen as Public, no Staff card at all; seen as Owner or Admin: the team's Staff card (the server sends it only to them)
  upcoming?: ReactNode;
  onHero?: () => void; // a tap on the black header (At a Glance's team cards: it closes the card)
}) {
  const [data, setData] = useState<{
    id: string;
    info: TeamInfo | null;
  } | null>(null);
  const [, start] = useTransition();
  useEffect(() => {
    start(async () =>
      setData({ id, info: await teamInfoAction(org, programId, id) }),
    );
  }, [org, programId, id]);
  const info = data?.id === id ? data.info : undefined;
  return (
    <div className="animate-[arena-in_250ms_ease-out]">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="mb-3 inline-flex items-center gap-1 rounded-full bg-zinc-100 px-3 py-1.5 text-sm font-semibold text-zinc-700 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-200"
        >
          ← {backLabel}
        </button>
      )}
      {info === undefined ? (
        <p className="py-8 text-center text-sm text-zinc-500">Loading…</p>
      ) : info === null ? (
        <p className="py-8 text-center text-sm text-zinc-500">
          That team isn&apos;t in this League.
        </p>
      ) : (
        <Body
          info={info}
          org={org}
          programId={programId}
          today={today}
          slim={slim}
          upcoming={upcoming}
          staffView={staffView}
          onHero={onHero}
        />
      )}
    </div>
  );
}

function Body({
  info,
  org,
  programId,
  today,
  slim,
  upcoming,
  staffView,
  onHero,
}: {
  info: TeamInfo;
  org: string;
  programId: string;
  today: string;
  slim: boolean;
  upcoming?: ReactNode;
  staffView?: boolean | null;
  onHero?: () => void;
}) {
  const { team: t, level, roster, standings } = info;
  // The League parts for its staff (not seen as the Public; Earl, Dec 21): built on the server only for those who may.
  const parts = useTeamParts(t.id, staffView !== null);
  const tt = tint(t.group);
  const coming = t.games.filter((g) => g.day >= today && !g.result);
  const [next, ...later] = coming;
  const played = t.games.filter((g) => g.result).reverse();
  const recOf = new Map(standings.map((x) => [x.id, `${x.w}–${x.l}`]));
  // The streak: the latest results in a row alike (W3, L1).
  const kind = (r: string | null) => r?.[0] ?? "";
  const streak = played.length
    ? `${kind(played[0].result)}${played.findIndex((g) => kind(g.result) !== kind(played[0].result)) === -1 ? played.length : played.findIndex((g) => kind(g.result) !== kind(played[0].result))}`
    : null;
  const pct = t.w + t.l ? Math.round((t.w / (t.w + t.l)) * 100) : null;
  const badge = (r: string) =>
    r.startsWith("W")
      ? "bg-emerald-500 text-white"
      : r.startsWith("L")
        ? "bg-red-500 text-white"
        : "bg-zinc-300 text-zinc-800";
  return (
    <div className="space-y-5">
      {/* Hero: the team in its colors, record big, then its numbers. */}
      <div
        onClick={
          onHero
            ? (e) => {
                if (!(e.target as HTMLElement).closest("button, a")) onHero(); // not the ☆
              }
            : undefined
        }
        className={`relative overflow-hidden rounded-3xl bg-gradient-to-br from-zinc-900 via-zinc-900 to-black text-white shadow-xl ${slim ? "p-3" : "p-5"} ${onHero ? "cursor-pointer" : ""}`}
      >
        <div className={`absolute inset-x-0 top-0 h-2 ${tt.bar}`} aria-hidden />
        <div
          className={`pointer-events-none absolute -top-20 -right-16 size-64 rounded-full opacity-40 blur-3xl ${tt.bar}`}
          aria-hidden
        />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${tt.chip}`}
              >
                {t.group.replace(/ (REC|COMP)$/, "")}
              </span>
              <LevelTag level={level} />
            </p>
            <h3
              className={`mt-2 leading-none font-black tracking-tight uppercase italic ${slim ? "text-xl" : "text-3xl sm:text-4xl"}`}
            >
              {t.name}
            </h3>
            {/* ⭐ Its followers (Earl, Dec 20): devices of its staff, families and followers, each once; its staff and the
                organization's also see how many are which. */}
            <p className="mt-2 text-xs font-semibold text-white/70">
              ⭐ {info.followers.total}{" "}
              {info.followers.total === 1 ? "follower" : "followers"}
              {staffView && info.followers.total > 0 && (
                <span className="font-normal text-white/50">
                  {" "}
                  ·{" "}
                  {[
                    info.followers.staff && `${info.followers.staff} staff`,
                    info.followers.family &&
                      `${info.followers.family} ${info.followers.family === 1 ? "family" : "families"}`,
                    info.followers.follow &&
                      `${info.followers.follow} following`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-white/10 p-1.5 ring-1 ring-white/15">
            <FollowStar org={org} id={t.id} name={t.name} />
          </span>
        </div>
        <div
          className={`relative mt-5 grid gap-2 text-center ${slim ? "grid-cols-2" : "grid-cols-4"}`}
        >
          <Stat big={`${t.w}–${t.l}`} label="Record" strong />
          <Stat
            big={
              t.w + t.l
                ? `${t.place === 1 ? "🥇" : t.place === 2 ? "🥈" : t.place === 3 ? "🥉" : ord(t.place)}`
                : "–"
            }
            label={`of ${t.of}`}
          />
          <Stat big={String(t.pi)} label="Power Index" />
          <Stat
            big={streak ?? (pct === null ? "–" : `${pct}%`)}
            label={streak ? "Streak" : "Win %"}
          />
        </div>
        {played.length > 0 && (
          <div className="relative mt-4 flex items-center gap-1.5">
            <span className="mr-1 text-[10px] font-bold tracking-widest text-white/50 uppercase">
              Last {Math.min(5, played.length)}
            </span>
            {played
              .slice(0, 5)
              .reverse()
              .map((g, i) => (
                <span
                  key={i}
                  className={`grid size-6 place-items-center rounded-full text-[11px] font-black ${badge(g.result!)}`}
                >
                  {kind(g.result)}
                </span>
              ))}
          </div>
        )}
      </div>

      {/* MUST BE ENTERED (its staff): what the League still needs from the team. */}
      {parts?.musts && <section>{parts.musts}</section>}

      {/* A Coach's Next 10 days (games, scrimmages, practices) in place of Next game. Its staff opening it anywhere else
          (Earl, Dec 21): its own Next 10 days with RSVPs and attendance, then its tools, from the server. */}
      {upcoming ? (
        <section>
          <div className="text-sm">{upcoming}</div>
        </section>
      ) : parts?.tools ? (
        <TeamToolsRow id={t.id} on withNext />
      ) : (
        <section>
          <H>Next game</H>
          {next ? (
            <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
              <div className="flex items-center gap-3 p-3">
                <DateBlock date={next.day} />
                <span className="min-w-0 flex-1">
                  {next.day === today && (
                    <span className="mb-0.5 inline-block rounded-full bg-red-600 px-2 text-[10px] font-bold tracking-widest text-white uppercase">
                      Today
                    </span>
                  )}
                  <span className="block text-lg leading-tight font-black">
                    {clock(next.starts)}
                  </span>
                  <span className="block truncate text-sm">
                    <span className="text-zinc-500">
                      {next.home ? "vs " : "at "}
                    </span>
                    <TeamLink
                      id={next.opponentId}
                      name={next.opponent}
                      className="font-bold"
                    />
                    {next.opponentId && recOf.get(next.opponentId) && (
                      <span className="ml-1 text-xs text-zinc-500">
                        ({recOf.get(next.opponentId)})
                      </span>
                    )}
                  </span>
                </span>
              </div>
              {next.gym && (
                <div className="flex items-center justify-between gap-2 border-t border-zinc-100 px-3 py-2 text-sm dark:border-white/5">
                  <span className="truncate">📍 {next.gym}</span>
                  {next.map && (
                    <a
                      href={next.map}
                      target="_blank"
                      rel="noopener"
                      className="shrink-0 rounded-full bg-scenic-navy px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      Directions
                    </a>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="rounded-2xl bg-white px-4 py-4 text-sm text-zinc-500 ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
              Schedule coming soon.
            </p>
          )}
          {later.length > 0 && (
            <ul className="mt-2 divide-y divide-zinc-100 rounded-2xl bg-white ring-1 ring-zinc-950/5 dark:divide-white/5 dark:bg-zinc-950 dark:ring-white/10">
              {later.map((g, i) => (
                <li
                  key={i}
                  className="flex items-center gap-3 px-3 py-2 text-sm"
                >
                  <span className="w-24 shrink-0 text-xs text-zinc-500">
                    <span className="block font-semibold text-zinc-800 dark:text-zinc-200">
                      {dayLabel(g.day)}
                    </span>
                    {clock(g.starts)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    <span className="text-zinc-500">
                      {g.home ? "vs " : "at "}
                    </span>
                    <TeamLink
                      id={g.opponentId}
                      name={g.opponent}
                      className="font-semibold"
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 🧰 The team's tools (its staff; Earl, Dec 21): RSVPs and attendance, practices, uniforms, playbook, logo. */}
      {upcoming && <TeamToolsRow id={t.id} on={!!parts} />}
      {/* Current Registrations (its staff): its Game Days, Add dates and a 2nd game, invoices, schedule requests and
          sit-outs, as on its team page in the app. */}
      {parts?.registrations && (
        <section>
          <PartCard
            title={`📝 ${parts.registrations.title}`}
            count={parts.registrations.count}
            open
          >
            {parts.registrations.node}
          </PartCard>
        </section>
      )}
      {/* No registrations now: League roster on its own in their place. */}
      {!parts?.registrations && parts?.leagueRosters && (
        <section>
          <PartCard title="🔒 League roster" count={parts.leagueRosters.count}>
            {parts.leagueRosters.node}
          </PartCard>
        </section>
      )}

      {/* Practices (Earl, Dec 9): its organization has CourtPractice; the server sends them only to the team's coaches and
          parents and its organization's Owners, Admins and Directors (a Coach's Next 10 days already has them). */}
      {!upcoming && info.practices && (
        <section>
          <H>Practices</H>
          {info.practices.length ? (
            <ul className="divide-y divide-zinc-100 rounded-2xl bg-white ring-1 ring-zinc-950/5 dark:divide-white/5 dark:bg-zinc-950 dark:ring-white/10">
              {info.practices.map((p, i) => {
                const d = new Date(p.at);
                const et = { timeZone: "America/New_York" } as const;
                return (
                  <li
                    key={i}
                    className="flex items-center gap-3 px-3 py-2 text-sm"
                  >
                    <span className="w-24 shrink-0 text-xs text-zinc-500">
                      <span className="block font-semibold text-zinc-800 dark:text-zinc-200">
                        {d.toLocaleDateString("en-US", {
                          ...et,
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                      {d.toLocaleTimeString("en-US", {
                        ...et,
                        hour: "numeric",
                        minute: "2-digit",
                      })}{" "}
                      · {p.minutes} min
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      🏀 {p.where}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-2xl bg-white px-4 py-4 text-sm text-zinc-500 ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
              No practices scheduled yet.
            </p>
          )}
        </section>
      )}

      {/* Results: newest first, W / L badges with the score. */}
      {played.length > 0 && (
        <section>
          <H>Results</H>
          <ul className="space-y-1.5">
            {played.map((g, i) => (
              <li
                key={i}
                className="flex items-center gap-3 rounded-2xl bg-white px-3 py-2 text-sm shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10"
              >
                <span
                  className={`grid size-9 shrink-0 place-items-center rounded-xl text-base font-black ${badge(g.result!)}`}
                >
                  {kind(g.result)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    <span className="text-zinc-500">
                      {g.home ? "vs " : "at "}
                    </span>
                    <TeamLink
                      id={g.opponentId}
                      name={g.opponent}
                      className="font-semibold"
                    />
                  </span>
                  <span className="block text-xs text-zinc-500">
                    {dayLabel(g.day)}
                  </span>
                </span>
                <span className="shrink-0 text-lg font-black tabular-nums">
                  {g.result!.slice(2)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Staff (everyone; Earl Dec 8): tiles like the roster's, the role in the team's color. Owners, Admins, the team's
          coaches and its parents (not seen as Public): a tap opens Call, Text, Email and (Owners and Admins) 👁 View as. */}
      {
        <section>
          {/* ⚙️ top right (its staff): manage the staff here, the card from the team's own page (Earl, Dec 21). */}
          <div className="flex items-start justify-between gap-2">
            <H>Staff · {info.staff.list.length}</H>
            <ManageGear id={t.id} part="staff" on={!!parts} />
          </div>
          <ManagePanel id={t.id} part="staff" />
          {info.staff.list.length ? (
            <ul className={tiles}>
              {info.staff.list.map((s) => {
                const cell = s.cell && /^\d{10}$/.test(s.cell) ? s.cell : null;
                return (
                  <Tile
                    key={`${s.role}-${s.coachId ?? s.last}`}
                    badge={ROLE_TAG[s.role] ?? "–"}
                    color={tt.bar}
                    name={`${s.first} ${s.last}`}
                    check={s.verified}
                    open={info.staff.contacts && staffView !== null}
                  >
                    <p className="text-xs text-zinc-500">
                      {ROLE_NAME[s.role] ?? s.role}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {cell && (
                        <>
                          <a href={`tel:${cell}`} className={act}>
                            📞 {formatCell(cell)}
                          </a>
                          <a href={`sms:${cell}`} className={act}>
                            💬 Text
                          </a>
                        </>
                      )}
                      {s.email && (
                        <a href={`mailto:${s.email}`} className={act}>
                          ✉️ Email
                        </a>
                      )}
                      {!cell && !s.email && (
                        <span className="text-xs text-zinc-500">
                          No cell or email.
                        </span>
                      )}
                      {s.coachId && info.staff.viewAs && (
                        <ViewAsButton
                          coachId={s.coachId}
                          name={`${s.first} ${s.last}`}
                          next={`/league/${org}/preview?l=${programId}&team=${t.id}`}
                        />
                      )}
                    </div>
                  </Tile>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-2xl bg-white px-4 py-3 text-sm text-zinc-500 ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
              No staff yet.
            </p>
          )}
        </section>
      }

      {/* Roster: public names, jersey numbers in the team's color. Owners, Admins and the team's coaches (not seen as
          Public): a tap opens the player's info (full name, grade, birthdate). */}
      <section>
        <div className="flex items-start justify-between gap-2">
          <H>Roster{roster ? ` · ${roster.length}` : ""}</H>
          <ManageGear id={t.id} part="roster" on={!!parts} />
        </div>
        <ManagePanel id={t.id} part="roster" />
        {/* Its roster's changes waiting for the League's approval (Earl, Dec 21); League staff approve them here. */}
        {parts?.rosterChanges && <div className="-mx-4 mb-3">{parts.rosterChanges}</div>}
        {roster ? (
          <ul className={slim ? "grid grid-cols-1 gap-2" : tiles}>
            {roster.map((p, i) => (
              <Tile
                key={i}
                badge={p.jersey ?? "–"}
                color={tt.bar}
                name={p.name}
                open={!!p.info && staffView !== null}
              >
                {p.info && (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                    <dt className="text-zinc-500">Name</dt>
                    <dd className="font-semibold">{p.info.full}</dd>
                    <dt className="text-zinc-500">Grade</dt>
                    <dd>
                      {p.info.grade === null
                        ? "–"
                        : p.info.grade === 0
                          ? "K"
                          : p.info.grade === -1
                            ? "Pre-K"
                            : ord(p.info.grade)}
                    </dd>
                    {p.info.birthdate && (
                      <>
                        <dt className="text-zinc-500">Birthdate</dt>
                        <dd>{born(p.info.birthdate)}</dd>
                      </>
                    )}
                  </dl>
                )}
                {/* Parents (a Thunder player's, from registration): the team's coaches and Thunder's Owners and Admins. */}
                {p.info?.parents && (
                  <div className="mt-2 space-y-1.5 border-t border-zinc-100 pt-2 dark:border-white/5">
                    {p.info.parents.map((x, j) => (
                      <div
                        key={j}
                        className="flex flex-wrap items-center gap-1.5 text-xs"
                      >
                        <span className="mr-1 font-semibold">
                          👪 {x.name || "Parent"}
                        </span>
                        {x.cell && (
                          <>
                            <a href={`tel:${x.cell}`} className={act}>
                              📞 {formatCell(x.cell)}
                            </a>
                            <a href={`sms:${x.cell}`} className={act}>
                              💬 Text
                            </a>
                          </>
                        )}
                        {x.email && (
                          <a href={`mailto:${x.email}`} className={act}>
                            ✉️ Email
                          </a>
                        )}
                        {x.coachId && (
                          <ViewAsButton
                            coachId={x.coachId}
                            name={x.name || "this parent"}
                            next={`/league/${org}/preview?l=${programId}&team=${t.id}`}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Tile>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-500">No roster in the app yet.</p>
        )}
      </section>

      {/* Standings (Earl, Dec 21): every grade's, as on the public page's Live standings (COMP/REC, Boys/Girls, grade
          tabs), opened on this team's division and grade and staying there; its division's leaders under it. */}
      {!slim && (
        <section>
          <LeagueSpotlight
            org={org}
            leagues={[{ id: programId, org, name: "" }]}
            team={t.id}
          />
          <LeagueSpotlight
            org={org}
            leagues={[{ id: programId, org, name: "" }]}
            team={t.id}
            wide
          />
        </section>
      )}
      {/* 🛠 Team tools: not when seen as the Public; the server sends them only to its staff (else the card is empty). */}
      {info.seenBy.length > 0 && (
        <VisibleTo
          lines={TEAM_VISIBLE}
          who={info.seenBy}
          next={`/league/${org}/preview?l=${programId}&team=${info.team.id}`}
        />
      )}
    </div>
  );
}

function H({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="mb-2 px-1 text-xs font-black tracking-[0.2em] text-zinc-500 uppercase">
      {children}
    </h4>
  );
}

function Stat({
  big,
  label,
  strong,
}: {
  big: string;
  label: string;
  strong?: boolean;
}) {
  return (
    <span
      className={`rounded-2xl px-1 py-2.5 ring-1 ${strong ? "bg-amber-400 text-black ring-amber-300" : "bg-white/5 ring-white/10"}`}
    >
      <span className="block truncate text-xl leading-none font-black tabular-nums sm:text-2xl">
        {big}
      </span>
      <span
        className={`mt-1 block truncate text-[10px] font-bold tracking-wider uppercase ${strong ? "text-black/70" : "text-white/50"}`}
      >
        {label}
      </span>
    </span>
  );
}

function DateBlock({ date }: { date: string }) {
  const d = new Date(`${date}T12:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString("en-US", { timeZone: "UTC", ...o });
  return (
    <span className="grid w-14 shrink-0 overflow-hidden rounded-xl text-center shadow-sm ring-1 ring-zinc-950/10 dark:ring-white/10">
      <span className="bg-red-600 text-[10px] font-bold tracking-widest text-white uppercase">
        {f({ month: "short" })}
      </span>
      <span className="bg-white text-2xl leading-8 font-black text-zinc-900">
        {d.getUTCDate()}
      </span>
      <span className="bg-white pb-0.5 text-[10px] font-semibold text-zinc-500 uppercase">
        {f({ weekday: "short" })}
      </span>
    </span>
  );
}

// Staff and roster tiles alike: a badge in the team's color (the role, or the jersey number) and the name. `open`: a tap
// opens the rest (contacts, a player's info) under it, the tile then as wide as the grid.
const tiles = "grid grid-cols-2 gap-2 sm:grid-cols-3";
const act =
  "inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-thunder-blue hover:bg-zinc-200 dark:bg-white/10 dark:text-blue-400";
const ROLE_TAG: Record<string, string> = {
  HeadCoach: "HC",
  AsstCoach: "AC",
  Manager: "TM",
  TeamParent: "TP",
};
const ROLE_NAME: Record<string, string> = {
  HeadCoach: "Head Coach",
  AsstCoach: "Assistant Coach",
  Manager: "Team Manager",
  TeamParent: "Team Parent",
};
const born = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

function Tile({
  badge,
  color,
  name,
  check,
  open,
  children,
}: {
  badge: string;
  color: string;
  name: string;
  check?: boolean;
  open?: boolean;
  children?: ReactNode;
}) {
  const head = (
    <>
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-xl text-sm font-black text-white ${color}`}
      >
        {badge}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
      {check && (
        <span
          className="grid size-4 shrink-0 place-items-center rounded-full bg-emerald-600 text-[10px] text-white"
          title="Verified"
        >
          ✓
        </span>
      )}
    </>
  );
  const box =
    "rounded-2xl bg-white text-sm shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10";
  if (!open || !children)
    return <li className={`flex items-center gap-2.5 p-2 ${box}`}>{head}</li>;
  return (
    <li className={`${box} [&:has(details[open])]:col-span-full`}>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2.5 p-2 [&::-webkit-details-marker]:hidden">
          {head}
          <span className="shrink-0 text-zinc-400 transition group-open:rotate-90">
            ›
          </span>
        </summary>
        <div className="border-t border-zinc-100 px-3 py-2 dark:border-white/5">
          {children}
        </div>
      </details>
    </li>
  );
}
