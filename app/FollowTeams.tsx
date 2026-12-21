"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import type { FollowedGame, FollowedTeam } from "@/lib/public-league";
import { timeLabel } from "@/lib/time";
import { loadFollowedTeams } from "./league/actions";
import FinalScore from "./FinalScore";
import GameShare from "./GameShare";
import GameItem from "./GameDetails";
import DirectionsLink from "./DirectionsLink";
import GymNote from "./GymNote";
import DateBadge from "./DateBadge";
import RulesLinks from "./RulesLinks";
import { JerseyNumber, LevelTag, genderOf, genderTint } from "./ui";

// Following teams with no login (SPEC.md section 14): the followed team ids live on this device only (browser storage,
// one list per organization), never on the server. A private window or cleared site data forgets them.
const MAX = 30;
const EVENT = "followed-teams";
const keyOf = (org: string) => `followed-teams:${org}`;

function readRaw(org: string): string {
  try {
    return localStorage.getItem(keyOf(org)) ?? "";
  } catch {
    return "";
  }
}

const parse = (raw: string): string[] => {
  try {
    const v: unknown = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^\d{1,18}$/.test(x)).slice(0, MAX) : [];
  } catch {
    return [];
  }
};

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

export function useFollowed(org: string): string[] {
  const raw = useSyncExternalStore(subscribe, () => readRaw(org), () => "");
  return useMemo(() => parse(raw), [raw]);
}

// Every organization's followed teams on this device (a page that runs Leagues shows them all).
function readAll(): string {
  try {
    const out: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith("followed-teams:")) out.push(...parse(localStorage.getItem(k) ?? ""));
    }
    return [...new Set(out)].slice(0, MAX).join(",");
  } catch {
    return "";
  }
}
export function useAllFollowed(on: boolean): string[] {
  const raw = useSyncExternalStore(subscribe, () => (on ? readAll() : ""), () => "");
  return useMemo(() => (raw ? raw.split(",") : []), [raw]);
}

function setFollowed(org: string, ids: string[]) {
  try {
    localStorage.setItem(keyOf(org), JSON.stringify(ids.slice(0, MAX)));
  } catch {
    // Storage blocked (private mode on some phones): following just doesn't stick.
  }
  window.dispatchEvent(new Event(EVENT));
}

// ☆ / ★ by a team's name: follow it on this device, or stop.
export function FollowStar({ org, id, name }: { org: string; id: string; name: string }) {
  const followed = useFollowed(org);
  const on = followed.includes(id);
  const full = !on && followed.length >= MAX;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? `Stop following ${name}` : `Follow ${name}`}
      title={full ? `You can follow up to ${MAX} teams` : on ? "Following (tap to stop)" : "Follow this team"}
      disabled={full}
      onClick={() => setFollowed(org, on ? followed.filter((x) => x !== id) : [...followed, id])}
      className={`-my-1 flex size-8 shrink-0 items-center justify-center rounded-full text-lg leading-none disabled:opacity-30 ${
        on ? "text-amber-500" : "text-zinc-400 hover:text-amber-500"
      }`}
    >
      {on ? "★" : "☆"}
    </button>
  );
}

const day = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const plusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const SOON_DAYS = 21;

// My Teams: the person's own teams (`mine`, logged in), then the teams this device follows here (`everyOrg`: followed on
// any organization's page). Shows only when there are some. One team's schedule open at a time.
export function MyTeams({ org, mine = [], everyOrg = false, standings = false }: { org: string; mine?: string[]; everyOrg?: boolean; standings?: boolean }) {
  const here = useFollowed(org);
  const all = useAllFollowed(everyOrg);
  const followed = useMemo(() => [...new Set([...mine, ...here, ...all])].slice(0, MAX), [mine, here, all]);
  const [data, setData] = useState<{ teams: FollowedTeam[]; today: string; followers: Record<string, number> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; panel: "roster" | "schedule" } | null>(null);
  const [, start] = useTransition();
  const key = followed.join(",");

  useEffect(() => {
    if (!key) return;
    start(async () => {
      const r = await loadFollowedTeams(org, key.split(","));
      if (r.ok) {
        setData({ teams: r.teams, today: r.today, followers: r.followers });
        setError(null);
      } else setError(r.message);
    });
  }, [org, key]);

  if (!followed.length) return null;
  // Unfollowing shows at once, before the reload.
  const shown = data?.teams.filter((t) => followed.includes(t.id));
  return (
    <section className="mt-4 space-y-2">
      <h2 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">My teams</h2>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!shown && !error && <p className="text-sm text-zinc-500">Loading…</p>}
      {shown?.length === 0 && <p className="text-sm text-zinc-500">The teams you followed aren&apos;t in any program now.</p>}
      <ul className="space-y-2">
        {shown?.map((t) => (
          <TeamCard
            key={t.id}
            org={org}
            team={t}
            today={data!.today}
            mine={mine.includes(t.id)}
            followers={data!.followers[t.id]}
            standings={standings}
            panel={open?.id === t.id ? open.panel : null}
            onPanel={(p) => setOpen((x) => (x?.id === t.id && x.panel === p ? null : p ? { id: t.id, panel: p } : null))}
          />
        ))}
      </ul>
    </section>
  );
}

// One team's public view (no login): its event and group, record of games, roster and schedule, and ☆.
export function PublicTeam({ org, id }: { org: string; id: string }) {
  const [data, setData] = useState<{ team: FollowedTeam | null; today: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  useEffect(() => {
    start(async () => {
      const r = await loadFollowedTeams(org, [id]).catch(() => null);
      if (r?.ok) setData({ team: r.teams[0] ?? null, today: r.today });
      else setError(r?.message ?? "The team didn't load. Please try again.");
    });
  }, [org, id]);
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!data) return <p className="text-sm text-zinc-500">Loading…</p>;
  if (!data.team) return <p className="text-sm text-zinc-500">That team isn&apos;t in a program now.</p>;
  return (
    <ul>
      <TeamCard org={org} team={data.team} today={data.today} />
    </ul>
  );
}

export type Game = FollowedGame & { program: string; team: string; group: string };

// `noDate`: under its day's heading (DayGroups), so only its time shows.
export function GameLine({ g, past = false, noDate = false }: { g: Game; past?: boolean; noDate?: boolean }) {
  return (
    <GameItem id={g.details ?? null} className={`flex flex-wrap gap-x-2 ${past && !g.final ? "opacity-50" : ""}`}>
      <span className={`${noDate ? "w-16" : "w-20"} shrink-0 text-zinc-500`}>
        {/* The date pops: a solid badge (blue coming, gray played). */}
        {!noDate && <DateBadge date={g.date} past={past} />}
        <span className={noDate ? "block text-sm tabular-nums" : "mt-0.5 block text-sm font-semibold text-zinc-700 tabular-nums dark:text-zinc-200"}>
          {g.starts ? timeLabel(g.starts) : "Time TBA"}
        </span>
      </span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2">
          <span>
            <span className="text-zinc-500">{g.home ? "vs" : "at"}</span> <span className="font-medium">{g.opponent}</span>
          </span>
          {g.hype && !g.final && !past && (
            <GameShare id={g.hype} v={`${g.date}-${g.starts ?? ""}`} text={`GAME DAY · ${g.group}: ${g.home ? `${g.opponent} at ${g.team}` : `${g.team} at ${g.opponent}`}`} />
          )}
        </span>
        {g.gym && (
          <span className="block text-xs text-zinc-500">
            {g.gym}
            {g.court ? `, ${g.court}` : ""}
            <DirectionsLink href={g.map} />
          </span>
        )}
        {!past && <GymNote note={g.note} />}
        <FinalScore final={g.final} first={g.team} second={g.opponent} firstIs={g.home ? "home" : "away"} group={g.group} />
      </span>
    </GameItem>
  );
}

// Games by day (Earl, Dec 6): a card for each date with its games inside (time only). The next date has a solid blue heading
// and is open; later ones a light blue one with the time (open on a tap); past ones are faded and closed, to open and look back.
export function DayGroups({ games, today }: { games: Game[]; today: string }) {
  const days = [...new Set(games.map((g) => g.date))];
  const next = days.find((d) => d >= today);
  return (
    <div className="space-y-1.5 text-sm">
      {days.map((d) => {
        const past = d < today;
        const list = games.filter((g) => g.date === d);
        return (
          <details
            key={d}
            open={d === next}
            className={`group/day overflow-hidden rounded-lg bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10 ${past ? "opacity-60" : ""}`}
          >
            <summary
              className={`flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-1.5 font-bold [&::-webkit-details-marker]:hidden ${past ? "bg-zinc-100 text-zinc-600 dark:bg-white/5 dark:text-zinc-300" : d === next ? "bg-thunder-blue text-white" : "bg-blue-50 text-thunder-blue dark:bg-blue-500/10 dark:text-blue-300"}`}
            >
              <span>
                {day(d)}
                {past && <span className="font-normal"> · {list.length === 1 ? (list[0].final ? "Final" : "Played") : `${list.length} games`}</span>}
                {!past && d !== next && (
                  <span className="font-normal"> · {list.length === 1 ? (list[0].starts ? timeLabel(list[0].starts) : "Time TBA") : `${list.length} games`}</span>
                )}
              </span>
              <span aria-hidden className={`text-xs transition group-open/day:rotate-90 ${past ? "text-zinc-400" : d === next ? "text-white/80" : "text-blue-400"}`}>
                ▶
              </span>
            </summary>
            <ul className="space-y-1.5 px-3 py-2">
              {list.map((g, i) => (
                <GameLine key={i} g={g} noDate />
              ))}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

const iconBtn = (on: boolean) =>
  `flex size-8 shrink-0 items-center justify-center rounded-full text-base ring-1 ${
    on ? "bg-thunder-blue text-white ring-thunder-blue" : "ring-zinc-950/10 hover:bg-zinc-50 dark:ring-white/15 dark:hover:bg-white/5"
  }`;

// One followed team: its games in the next 21 days, and 👥 Roster and 📅 Schedule icons on the card, each opening its
// part right here (tap again to close).
// `panel`/`onPanel`: controlled by My Teams, so opening one team closes the others (else its own).
function TeamCard({
  org,
  team,
  today,
  followers,
  mine = false,
  panel: shared,
  onPanel,
  standings = false,
}: {
  org: string;
  team: FollowedTeam;
  today: string;
  mine?: boolean;
  followers?: number; // its follower number (lib/team-followers.ts)
  standings?: boolean; // the page has a Live standings board for its 🏆
  panel?: "roster" | "schedule" | null;
  onPanel?: (p: "roster" | "schedule" | null) => void;
}) {
  const [own, setOwn] = useState<"roster" | "schedule" | null>(null);
  const panel = onPanel ? (shared ?? null) : own;
  const setPanel = (f: (x: "roster" | "schedule" | null) => "roster" | "schedule" | null) => (onPanel ? onPanel(f(panel)) : setOwn(f));
  const until = plusDays(today, SOON_DAYS);
  const all: Game[] = team.programs
    .flatMap((p) => (p.games ?? []).map((g) => ({ ...g, program: p.name, team: team.name, group: p.group })))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.starts ?? "99").localeCompare(b.starts ?? "99"));
  const soon = all.filter((g) => g.date >= today && g.date <= until);
  const last = all.filter((g) => g.final && g.date < today).at(-1); // its latest final, on the card with what's coming
  const posted = team.programs.some((p) => p.games !== null);
  const later = [...new Set(team.programs.filter((p) => p.soon).map((p) => p.level))];
  const show = (p: "roster" | "schedule") => setPanel((x) => (x === p ? null : p));

  return (
    <li className={`rounded-xl ring-1 ${genderTint(genderOf(team.programs[0]?.group)) ?? "bg-white ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10"}`}>
      <div className="flex items-center gap-1.5 p-3 pb-1">
        {/* Tap the team: its season schedule opens (tap again to close). */}
        <button type="button" onClick={() => show("schedule")} aria-expanded={panel === "schedule"} className="min-w-0 flex-1 text-left">
          <span className="block truncate font-semibold">
            {[...new Set(team.programs.map((p) => p.level))].map((l) => (
              <LevelTag key={l} level={l} className="mr-1.5 align-[2px]" />
            ))}
            {team.name}
            {mine && (
              <span className="ml-1.5 rounded-full bg-thunder-blue px-1.5 py-0.5 align-middle text-[10px] font-bold text-white uppercase">Your team</span>
            )}
          </span>
          <span className="block truncate text-xs text-zinc-500">
            {team.programs.length ? team.programs.map((p) => `${p.name} · ${p.group}`).join(" / ") : "Not in a current program"}
          </span>
          {/* Its followers: devices of its staff, families and followers (lib/team-followers.ts). */}
          {followers !== undefined && followers > 0 && (
            <span className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
              ⭐ {followers} {followers === 1 ? "follower" : "followers"}
            </span>
          )}
        </button>
        {/* 🏆 Its grade's standings: the page's Live standings board opens it (app/login/[org]/LeagueSpotlight.tsx). */}
        {standings && team.programs.some((p) => p.games !== null) && (
          <button
            type="button"
            aria-label="Standings"
            title="Standings"
            onClick={() => window.dispatchEvent(new CustomEvent("show-standings", { detail: team.id }))}
            className={iconBtn(false)}
          >
            🏆
          </button>
        )}
        <button type="button" aria-expanded={panel === "roster"} aria-label="Roster" title="Roster" onClick={() => show("roster")} className={iconBtn(panel === "roster")}>
          👥
        </button>
        <button type="button" aria-expanded={panel === "schedule"} aria-label="Schedule" title="Schedule" onClick={() => show("schedule")} className={iconBtn(panel === "schedule")}>
          📅
        </button>
        <FollowStar org={org} id={team.id} name={team.name} />
      </div>
      {/* Its Leagues' rules (📖 League rules). */}
      <RulesLinks rules={team.programs.flatMap((p) => (p.rules ? [{ id: p.id, name: p.name, href: p.rules }] : []))} className="px-3 pb-1" />

      {/* Collapsed: the next 21 days (hidden while the full schedule is open, so no game shows twice). */}
      <div className={`px-3 pb-3 ${panel === "schedule" ? "hidden" : ""}`}>
        {/* Its latest final as a closed, faded date card (tap to look back). */}
        {last && (
          <div className="mt-1">
            <DayGroups games={[last]} today={today} />
          </div>
        )}
        {soon.length ? (
          <div className="mt-1">
            <DayGroups games={soon} today={today} />
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            {later.length ? `${later.join(" and ")} Schedule will be published soon.` : posted ? `No games in the next ${SOON_DAYS} days.` : team.programs.length ? "Schedule not posted yet." : ""}
          </p>
        )}
      </div>

      {panel && (
        <div className="border-t border-zinc-100 p-3 dark:border-white/5">
          {panel === "roster" && (
            <div>
              <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Roster</p>
              {team.roster === null ? (
                <p className="text-sm text-zinc-500">This team doesn&apos;t keep its roster here.</p>
              ) : team.roster.length ? (
                <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                  {team.roster.map((p, i) => (
                    <li key={i} className="flex items-center gap-1.5">
                      <span className="flex w-8 shrink-0 justify-center">
                        <JerseyNumber n={p.jersey} />
                      </span>
                      <span className="truncate">{p.name}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-zinc-500">No players listed yet.</p>
              )}
            </div>
          )}

          {panel === "schedule" && (
            <div className="space-y-3">
              {!team.programs.length && <p className="text-sm text-zinc-500">Not in a current program.</p>}
              {team.programs.map((p) => (
                <div key={p.id}>
                  <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                    {p.name} · {p.group}
                  </p>
                  {p.soon && <p className="text-sm font-medium text-amber-700 dark:text-amber-300">{p.level} Schedule will be published soon.</p>}
                  {p.games === null ? p.soon ? null : (
                    <p className="text-sm text-zinc-500">Schedule not posted yet.</p>
                  ) : p.games.length ? (
                    <DayGroups games={p.games.map((g) => ({ ...g, program: p.name, team: team.name, group: p.group }))} today={today} />
                  ) : (
                    <p className="text-sm text-zinc-500">No games scheduled yet.</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
