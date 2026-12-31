"use client";

import { dayCrew, gymCrews } from "@/lib/officiating-crew";
import Suspensions from "../Suspensions";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LEAGUE_COLORS, colorsFor, type LeagueColor } from "@/lib/league-colors";
import type { BoardDay, BoardGame, BoardGym, BoardOfficial, OfficialsBoard } from "@/lib/officiating-schedule";
import { balanceOf, pairOf, type Levels } from "@/lib/official-pairing";
import type { GroupAvailability } from "@/lib/official-availability";
import { TZ, easternDate } from "@/lib/time";
import { useTouchDrag } from "../touch-drag";
import { assignOfficialAction, removeOfficialFromAction } from "./actions";
import LookingForOfficials from "./LookingForOfficials";

const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
// The hour (0–23, Eastern) a time falls in.
const easternHour = (iso: string) => Number(new Date(iso).toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const chevron = (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden className="size-5 shrink-0 text-zinc-400 transition-transform [details[open]>summary_&]:rotate-180">
    <path fillRule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
  </svg>
);

// What's being moved: an official from the available list, or one already in a game's spot.
type Moving = { officialId: string; from: { gameId: string; position: number } | null };
const encode = (m: Moving) => (m.from ? `${m.officialId}:${m.from.gameId}:${m.from.position}` : m.officialId);
const decode = (s: string): Moving | null => {
  const [officialId, gameId, position] = s.split(":");
  if (!/^\d{7}$/.test(officialId ?? "")) return null;
  return { officialId, from: gameId ? { gameId, position: Number(position) } : null };
};

// Games to officiate (an Officials Group's Admins and Directors of Officials): a card per day with games (open referee spots
// flash it), a card per gym inside. A gym card opens to its Available officials (Recruits aren't listed) and each game's
// 2 referee spots: drag an official into a spot (on a phone, press and hold, then slide), or tap an official then a spot.
// Drag one from a spot back to Available officials (or tap ✕) to take them off. An official already on a game then
// can't go on another; the server checks everything again.
// `scheduler`: the Officials Scheduler View (a page of its own, the whole screen): one day at a time, the officials down
// the left side in three sections (Certified, Experienced, Student, with what each said they're available for that day),
// every gym's games and open spots in the main part, all open.
// A game's league: a League game's organization, or an other league game's (CourtGames); none for scrimmages.
const leagueOf = (x: BoardGame) => (x.kind === "League" ? x.orgName : x.kind === "Other league" ? (x.league ?? x.orgName) : null);

export function GamesToOfficiate({
  org,
  board: fromServer,
  scheduler,
  availability: availabilityProp,
}: {
  org: string;
  board: OfficialsBoard;
  scheduler?: { day: string; availability: GroupAvailability };
  availability?: GroupAvailability; // the regular board (Home): each day's availability, as the Scheduler View has (Earl, Dec 6)
}) {
  const availability = scheduler?.availability ?? availabilityProp;
  const router = useRouter();
  // Changes show at once (the name lands in the spot as it's dropped); the server's answer then replaces them, or puts
  // them back with its reason.
  const [seen, setSeen] = useState(fromServer);
  const [board, setBoard] = useState(fromServer);
  // Changes still saving: taps never wait for them, and the server's board replaces this one once all are saved.
  const [saving, setSaving] = useState(0);
  if (fromServer !== seen && saving === 0) {
    setSeen(fromServer);
    setBoard(fromServer);
  }
  const [picked, setPicked] = useState<Moving | null>(null);
  const [dragging, setDragging] = useState<Moving | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The official just put in a spot: the next game in that gym offers "+ Add" in the same spot.
  const [last, setLast] = useState<{ officialId: string; gameId: string; position: number } | null>(null);
  // ✕ on an official who is also in the same spot on the games right after in this gym: asks whether to take them off
  // those too.
  const [removing, setRemoving] = useState<{ gameId: string; name: string; officialId: string; next: string[] } | null>(null);
  // Save one change in the background (they go to the server in order).
  const save = (fn: () => Promise<{ ok: boolean; message?: string }>, undo: () => void) => {
    setSaving((n) => n + 1);
    void fn()
      .then((r) => {
        if (!r.ok) {
          setError(r.message ?? "Something went wrong. Please try again.");
          undo();
        }
      })
      .catch(() => {
        setError("Something went wrong. Please try again.");
        undo();
      })
      .finally(() => {
        setSaving((n) => n - 1);
        router.refresh();
      });
  };
  const active = dragging ?? picked;
  const names = new Map(board.officials.map((o) => [o.id, `${o.first} ${o.last}`]));
  // Why the official being moved can't go in this game: already on it, on another game at that time, or back to back at
// another gym (less than one game's length between).
  const blocked = (g: BoardGame): string | null => {
    if (!active) return null;
    if (g.started) return "Started";
    // A team conflict they marked (lib/official-conflicts): the reason shows in the spot.
    const conflict = board.conflicts?.[active.officialId]?.[g.id];
    if (conflict) return `Conflict: ${conflict}`;
    if (g.spots.some((s) => s.official?.id === active.officialId && s.position !== (active.from?.gameId === g.id ? active.from.position : -1)))
      return "Already on it";
    const others = (board.busy[active.officialId] ?? []).filter((b) => b.gameId !== g.id && b.gameId !== active.from?.gameId);
    if (others.some((b) => b.start < g.end && g.start < b.end)) return "On a game then";
    // At another gym: at least one game's length between (no back to back across gyms).
    const len = Date.parse(g.end) - Date.parse(g.start);
    const near = (b: { start: string; end: string }) => Date.parse(b.start) < Date.parse(g.end) + len && Date.parse(g.start) < Date.parse(b.end) + len;
    return others.some((b) => b.gym !== g.gym && near(b)) ? "Back to back at another gym" : null;
  };
  // The games right after this one in the gym with the same official in the same spot, in a row.
  const runAfter = (games: BoardGame[], gameId: string, position: number, officialId: string) => {
    const out: string[] = [];
    for (const g of games.slice(games.findIndex((x) => x.id === gameId) + 1)) {
      if (g.started || g.spots.find((x) => x.position === position)?.official?.id !== officialId) break;
      out.push(g.id);
    }
    return out;
  };
  const removeFrom = (officialId: string, gameIds: string[]) => {
    setRemoving(null);
    setLast(null);
    setError(null);
    setBoard((b) => gameIds.reduce((x, id) => takenOff(x, officialId, id), b));
    save(
      () => removeOfficialFromAction(org, officialId, gameIds),
      () => setBoard(fromServer),
    );
  };
  // The next game in this gym after the one just filled, when its same spot is open and the official is free then.
  // Whether an official said they're available that day but not for every hour this game touches (Eastern).
  const outsideHours = (officialId: string, g: BoardGame): boolean => {
    const a = availability?.[officialId]?.[scheduler?.day ?? easternDate(new Date(g.start))];
    if (!a || a.allDay) return false;
    const first = easternHour(g.start);
    const last = easternHour(new Date(Date.parse(g.end) - 60_000).toISOString());
    for (let h = first; h <= last; h++) if (!a.hours.includes(h)) return true;
    return false;
  };
  const offerFor = (games: BoardGame[]): { gameId: string; position: number; officialId: string } | null => {
    if (!last || active) return null;
    const i = games.findIndex((g) => g.id === last.gameId);
    const next = i >= 0 ? games[i + 1] : undefined;
    const nextSpot = next?.spots.find((x) => x.position === last.position);
    if (!next || next.started || !nextSpot || nextSpot.official) return null;
    if (next.spots.some((x) => x.official?.id === last.officialId)) return null;
    const busy = (board.busy[last.officialId] ?? []).some((b) => b.gameId !== next.id && b.start < next.end && next.start < b.end);
    const prev = games[i];
    const overlapsLast = prev.start < next.end && next.start < prev.end; // the game just filled (until the page refreshes)
    // Not offered outside the hours they said they're available (Earl, Dec 6), or on a team they marked a conflict with.
    if (outsideHours(last.officialId, next) || board.conflicts?.[last.officialId]?.[next.id]) return null;
    return busy || overlapsLast ? null : { gameId: next.id, position: last.position, officialId: last.officialId };
  };

  function place(m: Moving, gameId: string | null, position: number | null) {
    setPicked(null);
    setDragging(null);
    setOver(null);
    setError(null);
    setBoard((b) => moved(b, m, gameId, position));
    setLast(gameId && position ? { officialId: m.officialId, gameId, position } : null);
    save(
      () =>
        gameId && position
          ? assignOfficialAction(org, { gameId, position, officialId: m.officialId, from: m.from })
          : m.from
            ? assignOfficialAction(org, { gameId: m.from.gameId, position: m.from.position, officialId: null })
            : Promise.resolve({ ok: true }),
      () => {
        setBoard(fromServer); // back as it was
        setLast(null);
      },
    );
  }

  const keyOf = (key: string | null): { gameId: string; position: number } | null | undefined => {
    if (!key) return undefined;
    if (key.startsWith("pool")) return null;
    const [, gameId, position] = key.split(":");
    return { gameId, position: Number(position) };
  };
  const touch = useTouchDrag({
    onStart: (data) => {
      setPicked(null);
      setDragging(decode(data));
    },
    onOver: (key) => setOver(key),
    onDrop: (data, key) => {
      const m = decode(data);
      const to = keyOf(key);
      setDragging(null);
      if (!m || to === undefined) return;
      place(m, to?.gameId ?? null, to?.position ?? null);
    },
    onCancel: () => setDragging(null),
  });
  const target = (key: string, to: { gameId: string; position: number } | null, disabled: boolean) => ({
    "data-drop": disabled ? undefined : key,
    onDragOver: (e: React.DragEvent) => {
      if (disabled) return;
      e.preventDefault();
      setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(null);
      const m = decode(e.dataTransfer.getData("text/plain"));
      if (m && !disabled) place(m, to?.gameId ?? null, to?.position ?? null);
    },
    onClick: () => {
      if (touch.justDropped() || !picked || disabled) return;
      place(picked, to?.gameId ?? null, to?.position ?? null);
    },
  });
  const chip = (m: Moving, label: string, sub: string | null, extra = "", cant = false) => {
    const on = active?.officialId === m.officialId && active?.from?.gameId === m.from?.gameId && active?.from?.position === m.from?.position;
    return (
      <button
        type="button"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", encode(m));
          setPicked(null);
          setDragging(m);
        }}
        onDragEnd={() => setDragging(null)}
        {...touch.source(encode(m), label)}
        onClick={(e) => {
          e.stopPropagation();
          if (touch.justDropped()) return;
          setPicked(on ? null : m);
        }}
        className={`max-w-full cursor-grab touch-manipulation rounded-md px-2 py-1 text-left text-xs shadow-sm ring-1 select-none [-webkit-touch-callout:none] active:cursor-grabbing ${
          on
            ? "bg-scenic-navy text-white ring-scenic-navy"
            : cant // said ✕ Can't (Earl, Dec 6): the whole name block red
              ? "bg-red-600 text-white ring-red-700"
              : "bg-white ring-zinc-950/10 dark:bg-zinc-800 dark:ring-white/15"
        } ${extra}`}
      >
        <span className="font-semibold">{label}</span>
        {sub && <span className={on || cant ? "text-white/80" : "text-zinc-500"}> {sub}</span>}
      </button>
    );
  };
  // The Scheduler View: does the official being moved say they're available for this whole game? "yes", "no", or null
  // (they haven't said for that day). Each hour the game touches (Eastern) must be one they checked, or All day.
  // Then the partner already in the game's other spot: a Student with a Student is red (Two Students), a Certified with
  // a Certified yellow (Two Certified). No hours set: no limit (green).
  type Fit = { tone: "green" | "yellow" | "red"; text: string };
  const fitFor = (g: BoardGame, position: number): Fit | null => {
    if (!availability || !active) return null;
    if (outsideHours(active.officialId, g)) return { tone: "red", text: "Not available then" };
    const mine = levelOf(active.officialId);
    const partner = g.spots.find((x) => x.position !== position && x.official && x.official.id !== active.officialId)?.official;
    const theirs = partner ? levelOf(partner.id, partner.level) : null;
    if (mine === "Student" && theirs === "Student") return { tone: "red", text: "Two Students" };
    if (mine === "Certified" && theirs === "Certified") return { tone: "yellow", text: "Two Certified" };
    return { tone: "green", text: "Available" };
  };
  const ring = (key: string, why: string | null, fit: Fit | null = null) =>
    over === key
      ? "bg-sky-50 ring-2 ring-scenic-navy dark:bg-sky-500/10 dark:ring-white"
      : why
        ? "bg-red-50 ring-1 ring-red-300 dark:bg-red-500/10 dark:ring-red-400/40"
        : fit?.tone === "red"
          ? "bg-red-50 ring-2 ring-red-500 dark:bg-red-500/10 dark:ring-red-400/60"
          : fit?.tone === "yellow"
            ? "bg-amber-50 ring-2 ring-amber-400 dark:bg-amber-500/10 dark:ring-amber-400/60"
          : fit?.tone === "green"
            ? "bg-emerald-50 ring-2 ring-emerald-500 dark:bg-emerald-500/10 dark:ring-emerald-400/60"
            : active
              ? "ring-1 ring-scenic-navy/40 dark:ring-white/40"
              : "ring-1 ring-zinc-950/10 dark:ring-white/15";

  // A gym's games, each with its referee spots.
  const gameList = (g: BoardGym, games: BoardGame[] = g.games, showCourt = true) => (
    <ul className="space-y-2">
                  {games.map((x) => {
                    const why = blocked(x);
                    const offer = offerFor(games);
                    const pair = pairOf(x, levelOf);
                    return (
                      <li
                        key={x.id}
                        className={`rounded-lg p-2 ${
                          pair?.tone === "red"
                            ? "bg-red-50 ring-2 ring-red-500 dark:bg-red-500/10"
                            : pair?.tone === "yellow"
                              ? "bg-amber-50 ring-2 ring-amber-400 dark:bg-amber-500/10"
                              : (tintOf(x)?.card ?? "bg-zinc-50 dark:bg-white/5")
                        } ${x.started ? "opacity-60" : ""}`}
                      >
                        <p className="text-sm">
                          <span className="font-semibold">
                            {time(x.start)}
                          </span>{" "}
                          {x.kind !== "League" && (
                            <span
                              title={x.league ? `An other league game (${x.league})` : undefined}
                              className={`mr-1 rounded px-1 text-[10px] font-bold uppercase ${x.league ? (tintOf(x)?.tag ?? "") : "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300"}`}
                            >
                              {x.league ?? x.kind}
                            </span>
                          )}
                          {x.away ? `${x.home} vs ${x.away}` : x.home}
                          {showCourt && x.court && <span className="ml-1 text-xs text-zinc-500">· {x.court}</span>}
                          {x.spots.length === 1 && <span className="ml-1 text-xs text-zinc-500">· 1 official (K–1st)</span>}
                          {pair && (
                            <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${pair.tone === "red" ? "bg-red-600 text-white" : "bg-amber-400 text-amber-950"}`}>
                              ⚠ {pair.text}
                            </span>
                          )}
                        </p>
                        <Suspensions list={x.suspended} />
                        <div className={`mt-1.5 grid gap-2 ${x.spots.length === 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2"}`}>
                          {x.spots.map((s) => {
                            const key = `spot:${x.id}:${s.position}`;
                            const self = active?.from?.gameId === x.id && active.from.position === s.position;
                            const stop = self ? null : why;
                            const fit = stop || self || s.official ? null : fitFor(x, s.position);
                            return (
                              <div
                                key={s.position}
                                {...target(key, { gameId: x.id, position: s.position }, !!stop || x.started)}
                                className={`flex min-h-10 items-center gap-1 rounded-md p-1 ${ring(key, stop, fit)}`}
                              >
                                {s.official ? (
                                  <>
                                    {chip(
                                      { officialId: s.official.id, from: { gameId: x.id, position: s.position } },
                                      names.get(s.official.id) ?? s.official.name,
                                      null,
                                      "min-w-0 flex-1 truncate",
                                      s.answer === "no",
                                    )}
                                    {board.conflicts?.[s.official.id]?.[x.id] && !x.started && (
                                      <span
                                        title={`Conflict: ${board.conflicts[s.official.id][x.id]}`}
                                        className="shrink-0 rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white uppercase"
                                      >
                                        🚫 Conflict
                                      </span>
                                    )}
                                    {/* Their answer (Earl, Dec 6): a solid green check once accepted; ⏳ until they answer. */}
                                    {s.answer === "yes" && (
                                      <span
                                        title="Accepted"
                                        aria-label="Accepted"
                                        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white"
                                      >
                                        ✓
                                      </span>
                                    )}
                                    {/* Confirmed, then asked to be replaced (Earl, Dec 31): put someone else in this spot. */}
                                    {s.replace && !x.started && (
                                      <span
                                        title={`Asked to be replaced${s.replace.note ? `: ${s.replace.note}` : ""}`}
                                        className="shrink-0 rounded-md bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-black uppercase"
                                      >
                                        🔁 Replace
                                      </span>
                                    )}
                                    {s.answer === null && !x.started && (
                                      <span title="Hasn't accepted yet" aria-label="Hasn't accepted yet" className="shrink-0 text-xs text-zinc-400">
                                        ⏳
                                      </span>
                                    )}
                                    {s.answer === "no" && (
                                      <span title="Can't make this game" className="shrink-0 rounded-md bg-red-600 px-2 py-1 text-xs font-bold text-white uppercase shadow-sm">
                                        ✕ Can&apos;t
                                      </span>
                                    )}
                                    {!x.started && (
                                      <button
                                        type="button"
                                        aria-label={`Take ${s.official.name} off`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const next = runAfter(games, x.id, s.position, s.official!.id);
                                          if (next.length)
                                            setRemoving({ gameId: x.id, officialId: s.official!.id, name: s.official!.name, next });
                                          else place({ officialId: s.official!.id, from: { gameId: x.id, position: s.position } }, null, null);
                                        }}
                                        className="px-1 text-xs text-zinc-400 hover:text-red-600"
                                      >
                                        ✕
                                      </button>
                                    )}
                                  </>
                                ) : offer && offer.gameId === x.id && offer.position === s.position ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      place({ officialId: offer.officialId, from: null }, x.id, s.position);
                                    }}
                                    className="w-full animate-pulse rounded-md bg-emerald-50 px-2 py-1 text-left text-xs font-semibold text-emerald-800 ring-1 ring-emerald-300 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/40"
                                  >
                                    + Add {names.get(offer.officialId) ?? "them"}
                                  </button>
                                ) : (
                                  <span
                                    className={`px-1 text-xs ${
                                      stop
                                        ? "text-red-600 dark:text-red-400"
                                        : fit?.tone === "red"
                                          ? "font-semibold text-red-700 dark:text-red-300"
                                          : fit?.tone === "yellow"
                                            ? "font-semibold text-amber-800 dark:text-amber-300"
                                            : fit?.tone === "green"
                                              ? "font-semibold text-emerald-700 dark:text-emerald-400"
                                              : "text-zinc-400"
                                    }`}
                                  >
                                    {stop ?? fit?.text ?? `Referee ${s.position}`}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {removing?.gameId === x.id && (
                          <div className="mt-2 space-y-2 rounded-lg bg-white p-2 text-xs ring-1 ring-red-200 dark:bg-zinc-900 dark:ring-red-400/30">
                            <p>
                              {removing.name} is also on the next {plural(removing.next.length, "game")} in this spot. Take them off those too?
                            </p>
                            <div className="flex flex-wrap justify-end gap-2">
                              <button type="button" onClick={() => setRemoving(null)} className="rounded-full px-2.5 py-1 ring-1 ring-zinc-950/10 dark:ring-white/15">
                                Keep
                              </button>
                              <button
                                type="button"
                                onClick={() => removeFrom(removing.officialId, [removing.gameId])}
                                className="rounded-full px-2.5 py-1 font-semibold text-red-600 ring-1 ring-red-300 dark:text-red-400"
                              >
                                Just this game
                              </button>
                              <button
                                type="button"
                                onClick={() => removeFrom(removing.officialId, [removing.gameId, ...removing.next])}
                                className="rounded-full bg-red-600 px-2.5 py-1 font-semibold text-white disabled:opacity-50"
                              >
                                This and the next {removing.next.length}
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
  );
  if (!board.days.length)
    return <p className="text-sm text-zinc-500">No games to officiate yet. They show here when an organization picks your group.</p>;
  // An assigned official's level: from the server, or (just placed) from the officials list.
  const levelOf: Levels = (id, given) => given ?? board.officials.find((o) => o.id === id)?.level ?? null;
  // Each league its own slot color (Earl, Dec 6): the one the group picked in CourtSync → Leagues to officiate, else
  // the first no other league uses (lib/league-colors).
  const picks = new Map<string, LeagueColor | null>();
  for (const x of board.days.flatMap((d) => d.gyms.flatMap((g) => g.games))) {
    const n = leagueOf(x);
    if (n && !picks.get(n)) picks.set(n, x.color ?? null);
  }
  const colors = colorsFor([...picks].map(([name, color]) => ({ name, color })));
  const leagues = [...colors.keys()].sort();
  const tintOf = (x: BoardGame) => {
    const n = leagueOf(x);
    return n ? LEAGUE_COLORS[colors.get(n)!] : null;
  };
  const legend = leagues.length > 1 && (
    <p className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-zinc-500">Leagues:</span>
      {leagues.map((n) => (
        <span key={n} className={`rounded px-1.5 py-0.5 font-semibold ${LEAGUE_COLORS[colors.get(n)!].tag}`}>
          {n}
        </span>
      ))}
    </p>
  );
  if (scheduler) {
    const d = board.days.find((x) => x.date === scheduler.day) ?? board.days[0];
    return (
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {touch.ghost}
        <aside
          {...target("pool:side", null, false)}
          className={`shrink-0 space-y-3 overflow-y-auto border-zinc-950/10 bg-white p-3 lg:w-80 lg:border-r dark:border-white/10 dark:bg-zinc-900 ${
            over === "pool:side" ? "bg-sky-50 dark:bg-sky-500/10" : ""
          }`}
        >
          <SidePool officials={board.officials} day={d} chip={chip} availability={scheduler.availability} />
        </aside>
        <main className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
          {d && d.open > 0 && <LookingForOfficials key={d.date} org={org} day={d.date} dayName={dayLabel(d.date)} open={d.open} />}
          {legend}
          <p className="text-xs text-zinc-500">
            Drag an official from the left into a spot (or tap one, then a spot). Drag one back to the left, or tap ✕, to take them off.
          </p>
          {/* Each gym a card; inside it a column per court (a gym with 2 courts is twice as wide). */}
          <div className="flex flex-wrap items-start gap-3">
            {d.gyms.map((g) => {
              const courts = [...new Set(g.games.map((x) => x.court ?? ""))];
              return (
              <section
                key={g.key}
                style={{ width: `min(100%, ${courts.length * 24}rem)` }}
                className="shrink-0 rounded-xl bg-white p-3 ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10"
              >
                <header className="mb-2 flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{g.place}</span>
                    <span className="block truncate text-xs text-zinc-500">{g.orgName}{g.address && ` · ${g.address}`}</span>
                  </span>
                  <GymBadges g={g} levelOf={levelOf} />
                </header>
                <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${courts.length}, minmax(0, 1fr))` }}>
                  {courts.map((c) => (
                    <div key={c} className="min-w-0">
                      {courts.length > 1 || c ? (
                        <p className="mb-1.5 rounded-md bg-zinc-100 px-2 py-1 text-center text-xs font-semibold tracking-wide text-zinc-600 uppercase dark:bg-white/10 dark:text-zinc-300">
                          {c || "Whole gym"}
                        </p>
                      ) : null}
                      {gameList(g, g.games.filter((x) => (x.court ?? "") === c), false)}
                    </div>
                  ))}
                </div>
              </section>
              );
            })}
          </div>
        </main>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {touch.ghost}
      <p className="text-sm text-zinc-500">
        Open a gym, then drag an official into a game&apos;s spot (on a phone: press and hold, then slide), or tap an official and then a
        spot. Drag one back to Available officials to take them off. After you place one, the next game in that gym offers{" "}
        <span className="font-semibold text-emerald-700 dark:text-emerald-400">+ Add</span> them in the same spot.{" "}
        {!board.officials.length && <span className="text-red-600 dark:text-red-400">No officials who can be scheduled yet (Recruits can&apos;t).</span>}
      </p>
      {legend}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
      {board.days.map((d) => (
        <Day key={d.date} d={d} org={org}>
          {d.gyms.map((g) => (
            <details key={g.key} className="group/gym overflow-hidden rounded-xl bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{g.place}</span>
                  <span className="block truncate text-xs text-zinc-500">
                    {g.orgName}
                    {g.address && ` · ${g.address}`}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs">
                  <GymBadges g={g} levelOf={levelOf} />
                  {chevron}
                </span>
              </summary>
              <div className="space-y-3 border-t border-zinc-100 p-3 dark:border-white/5">
                <Pool
                  officials={board.officials}
                  day={d}
                  gymGames={g.games}
                  chip={chip}
                  dropProps={target(`pool:${g.key}`, null, false)}
                  cls={ring(`pool:${g.key}`, null)}
                  availability={availability}
                />
                {gameList(g)}
              </div>
            </details>
          ))}
        </Day>
      ))}
    </div>
  );
}

// Officials who said ✕ Can't on games not started yet (Earl, Dec 6): warned on the day's and the gym's cards.
const cantCount = (games: BoardGame[]) => games.reduce((n, x) => n + (x.started ? 0 : x.spots.filter((s) => s.official && s.answer === "no").length), 0);
function CantBadge({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span title="Officials who can't make a game they're on: replace them" className="rounded-full bg-red-600 px-2 py-0.5 font-bold text-white">
      ⚠ {n} can&apos;t
    </span>
  );
}

// A gym's games, its referee balance and its open spots (or Full).
function GymBadges({ g, levelOf }: { g: BoardGym; levelOf: Levels }) {
  const bal = balanceOf(g.games, levelOf);
  return (
    <span className="flex shrink-0 items-center gap-2 text-xs">
      <span className="text-zinc-500">{plural(g.games.length, "game")}</span>
      <CantBadge n={cantCount(g.games)} />
      {bal && (
        <span className={`rounded-full px-2 py-0.5 font-semibold ${bal.cls}`} title="Certified 3, Experienced 2, Student 1: each game's two should add up to about 4">
          {bal.label}
        </span>
      )}
      {g.open > 0 ? (
        <span
          className={`rounded-full px-2 py-0.5 font-semibold ${soonOpen(g.games) ? "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300" : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"}`}
        >
          {g.open} open
        </span>
      ) : (
        <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">Full</span>
      )}
    </span>
  );
}

// What an official said for a day: "All day", "9 AM–12 PM, 3–5 PM", "Not available", or "Not set".
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
function availText(a: { allDay: boolean; hours: number[] } | undefined): { text: string; off: boolean } {
  if (!a) return { text: "Availability not set", off: false };
  if (a.allDay) return { text: "All day", off: false };
  if (!a.hours.length) return { text: "Not available", off: true };
  const runs: [number, number][] = [];
  for (const h of [...a.hours].sort((x, y) => x - y)) {
    const r = runs[runs.length - 1];
    if (r && r[1] === h) r[1] = h + 1;
    else runs.push([h, h + 1]);
  }
  return { text: runs.map(([x, y]) => `${hourLabel(x)}–${hourLabel(y)}`).join(", "), off: false };
}

// The Scheduler View's left side: the officials in three sections (Certified, Experienced, Student; a level not set, if
// any, after), each with their games that day and what they said they're available for. Not available: dimmed, last.
function SidePool({
  officials,
  day,
  chip,
  availability,
}: {
  officials: BoardOfficial[];
  day: BoardDay;
  chip: (m: Moving, label: string, sub: string | null, extra?: string) => React.ReactNode;
  availability: GroupAvailability;
}) {
  const today = new Map<string, number>();
  for (const g of day.gyms) for (const x of g.games) for (const s of x.spots) if (s.official) today.set(s.official.id, (today.get(s.official.id) ?? 0) + 1);
  if (!officials.length) return <p className="text-sm text-zinc-500">No officials who can be scheduled yet (Recruits can&apos;t).</p>;
  return (
    <>
      {(["Certified", "Experienced", "Student", null] as const)
        .filter((lv) => lv !== null || officials.some((o) => !o.level))
        .map((lv) => {
          const list = officials
            .filter((o) => (o.level ?? null) === lv)
            .map((o) => ({ o, a: availText(availability[o.id]?.[day.date]) }))
            .sort((x, y) => Number(x.a.off) - Number(y.a.off));
          return (
            <section key={lv ?? "none"}>
              <h2 className="mb-1.5 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                {lv ?? "Level not set"} <span className="font-normal">({list.length})</span>
              </h2>
              <ul className="space-y-1.5">
                {list.map(({ o, a }) => (
                  <li key={o.id} className={a.off ? "opacity-50" : ""}>
                    {chip({ officialId: o.id, from: null }, `${o.first} ${o.last}`, today.get(o.id) ? `· ${today.get(o.id)} today` : null, "block w-full")}
                    <p className={`mt-0.5 px-1 text-[11px] ${a.off ? "text-red-600 dark:text-red-400" : "text-zinc-500"}`}>{a.text}</p>
                  </li>
                ))}
                {!list.length && <li className="text-xs text-zinc-400">None</li>}
              </ul>
            </section>
          );
        })}
    </>
  );
}

// Open spots on games starting within 6 days (lib SOON_HOURS): the only ones that flash red.
const soonOpen = (games: BoardGame[]) => games.reduce((n, x) => n + (x.soon ? x.spots.filter((s) => !s.official).length : 0), 0);

// A day's card: its games and open spots (flashing red only while a game within 6 days has one), the gyms inside.
function Day({ d, org, children }: { d: BoardDay; org: string; children: React.ReactNode }) {
  const urgent = soonOpen(d.gyms.flatMap((g) => g.games)) > 0;
  const crew = dayCrew(d);
  const yes = crew.filter((c) => c.status === "yes").length;
  const no = crew.filter((c) => c.status === "no").length;
  return (
    <details className="group overflow-hidden rounded-2xl bg-zinc-50 ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className={`font-semibold ${urgent ? "animate-pulse text-red-600 dark:text-red-400" : ""}`}>{dayLabel(d.date)}</span>
        <span className="flex items-center gap-2 text-xs text-zinc-500">
          <CantBadge n={cantCount(d.gyms.flatMap((g) => g.games))} />
          {plural(d.games, "game")} · {d.open ? `${d.open} open` : "all set"}
          {crew.length > 0 && (
            <span className="font-semibold text-zinc-700 dark:text-zinc-200">
              · {crew.length} scheduled · <span className="text-green-700 dark:text-green-400">{yes} ✓</span>
              {no > 0 && <span className="text-red-600 dark:text-red-400"> · {no} ✗</span>}
            </span>
          )}
          {chevron}
        </span>
      </summary>
      <div className="space-y-2 px-3 pb-3">
        {d.open > 0 && <LookingForOfficials org={org} day={d.date} dayName={dayLabel(d.date)} open={d.open} />}
        {crew.length > 0 && (
          <details className="group/c rounded-xl bg-white ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <span>
                Officials scheduled ({crew.length}) · <span className="text-green-700 dark:text-green-400">{yes} confirmed</span>
                {no > 0 && <span className="text-red-600 dark:text-red-400"> · {no} said no</span>}
                {crew.length - yes - no > 0 && <span className="font-normal text-zinc-500"> · {crew.length - yes - no} waiting</span>}
              </span>
              {chevron}
            </summary>
            <div className="space-y-2 px-3 pb-3 text-sm">
              {gymCrews(d).map((g) => (
                <div key={g.key}>
                  <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">{g.place}</p>
                  <ul className="grid gap-x-4 sm:grid-cols-2">
                    {g.crew.map((c) => (
                      <li key={c.id} className="flex items-center gap-2">
                        <span aria-hidden className={c.status === "yes" ? "text-green-600" : c.status === "no" ? "text-red-600" : "text-zinc-400"}>
                          {c.status === "yes" ? "✓" : c.status === "no" ? "✗" : "…"}
                        </span>
                        <span className="min-w-0 truncate">{c.name}</span>
                        <span className="ml-auto shrink-0 text-xs text-zinc-500">
                          {c.status === "yes" ? "confirmed" : c.status === "no" ? "said no" : "waiting"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        )}
        {children}
      </div>
    </details>
  );
}

// Available officials (a drop area too: drop one from a spot here to take them off), each with their level, how many
// games they have that day, and the hours they said they're available (Not available: dimmed).
function Pool({
  officials,
  day,
  gymGames,
  chip,
  dropProps,
  cls,
  availability,
}: {
  officials: BoardOfficial[];
  day: BoardDay;
  gymGames: BoardGame[];
  chip: (m: Moving, label: string, sub: string | null, extra?: string) => React.ReactNode;
  dropProps: object;
  cls: string;
  availability?: GroupAvailability;
}) {
  const today = new Map<string, number>();
  for (const g of day.gyms) for (const x of g.games) for (const s of x.spots) if (s.official) today.set(s.official.id, (today.get(s.official.id) ?? 0) + 1);
  const here = new Set(gymGames.flatMap((x) => x.spots.flatMap((s) => (s.official ? [s.official.id] : []))));
  return (
    <div {...dropProps} className={`rounded-lg p-2 ${cls}`}>
      <p className="mb-2 text-xs font-semibold text-zinc-500">Available officials ({officials.length})</p>
      {!officials.length ? (
        <p className="text-xs text-zinc-400">None yet.</p>
      ) : (
        // Three columns across the card, each its own panel: Certified, Experienced, Student (a level not set, if any, after).
        <div className={`grid max-h-72 gap-3 overflow-y-auto ${officials.some((o) => !o.level) ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
          {(["Certified", "Experienced", "Student", null] as const)
            .filter((lv) => lv !== null || officials.some((o) => !o.level))
            .map((lv) => {
              const list = officials.filter((o) => (o.level ?? null) === lv);
              return (
                <div key={lv ?? "none"} className="min-w-0 rounded-lg bg-zinc-50 px-2 py-2.5 dark:bg-white/5">
                  <p className="mb-2 text-center text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                    {lv ?? "Level not set"} <span className="font-normal">({list.length})</span>
                  </p>
                  {/* Side by side, wrapping only when the panel is full: as few rows as possible. */}
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {list.map((o) => (
                      <span key={o.id} className={`flex max-w-full flex-col items-center ${here.has(o.id) ? "opacity-60" : ""}`}>
                        {chip({ officialId: o.id, from: null }, `${o.first} ${o.last}`, today.get(o.id) ? `${today.get(o.id)} today` : null, "px-3 py-1.5 text-center")}
                        {/* Under the name, what they said for the day: hours or All day (green), Not available (red), Not set (gray). */}
                        {availability &&
                          (() => {
                            const set = availability[o.id]?.[day.date];
                            const t = set ? availText(set) : { text: "Not set", off: false };
                            const tone = !set ? "text-zinc-400" : t.off ? "font-semibold text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400";
                            return <span className={`mt-0.5 text-[10px] ${tone}`}>{t.text}</span>;
                          })()}
                      </span>
                    ))}
                    {!list.length && <span className="py-1 text-xs text-zinc-400">None</span>}
                  </div>
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}

// ---- Showing a change at once (before the server answers) ----

// The board with every spot, open count and busy time recounted after `change` edits the games' spots.
function withSpots(b: OfficialsBoard, change: (g: BoardGame) => BoardGame): OfficialsBoard {
  const days = b.days.map((d) => {
    const gyms = d.gyms.map((g) => {
      const games = g.games.map(change);
      return { ...g, games, open: games.reduce((n, x) => n + x.spots.filter((s) => !s.official).length, 0) };
    });
    return { ...d, gyms, open: gyms.reduce((n, g) => n + g.open, 0) };
  });
  // Busy times: the games outside this board stay; this board's are read from its spots.
  const here = new Set(days.flatMap((d) => d.gyms.flatMap((g) => g.games.map((x) => x.id))));
  const busy: OfficialsBoard["busy"] = {};
  for (const [id, list] of Object.entries(b.busy)) busy[id] = list.filter((t) => !here.has(t.gameId));
  for (const d of days)
    for (const g of d.gyms)
      for (const x of g.games)
        for (const s of x.spots) if (s.official) (busy[s.official.id] ??= []).push({ gameId: x.id, start: x.start, end: x.end, gym: x.gym });
  return { ...b, days, busy, open: days.reduce((n, d) => n + d.open, 0) };
}

// An official taken off one game.
function takenOff(b: OfficialsBoard, officialId: string, gameId: string): OfficialsBoard {
  return withSpots(b, (x) =>
    x.id !== gameId ? x : { ...x, spots: x.spots.map((s) => (s.official?.id === officialId ? { ...s, official: null, assignedBy: null, answer: null } : s)) },
  );
}

// An official put in a spot (out of the one they came from), or taken off (no spot).
function moved(b: OfficialsBoard, m: Moving, gameId: string | null, position: number | null): OfficialsBoard {
  const o = b.officials.find((x) => x.id === m.officialId);
  const name = o ? `${o.first} ${o.last}` : "";
  return withSpots(b, (x) => ({
    ...x,
    spots: x.spots.map((s) => {
      if (x.id === gameId && s.position === position) return { ...s, official: { id: m.officialId, name }, assignedBy: null, answer: m.from?.gameId === x.id ? (x.spots.find((y) => y.position === m.from!.position)?.answer ?? null) : null };
      if (m.from && x.id === m.from.gameId && s.position === m.from.position) return { ...s, official: null, assignedBy: null, answer: null };
      return s;
    }),
  }));
}
