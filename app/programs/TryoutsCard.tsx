"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import PlaceSearch from "../PlaceSearch";
import { inputCls } from "../ui";
import { addFacilityAt } from "./actions";
import type { TryoutInput } from "./actions";
import type { TryoutSlot } from "@/lib/facilities";
import { timeLabel } from "@/lib/time";

// A saved tryout's Eastern day and start ("YYYY-MM-DD", "HH:MM"), to find its slot.
const eastern = (iso: string) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
  };
};
const dayWords = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
const short = (g: string) =>
  g === "K"
    ? "K"
    : `${g}${g === "1" ? "st" : g === "2" ? "nd" : g === "3" ? "rd" : "th"}`;
const chipTint = (gender: string) =>
  gender === "Boys"
    ? "bg-blue-100 text-blue-900 ring-blue-300 dark:bg-blue-500/20 dark:text-blue-100 dark:ring-blue-400/40"
    : "bg-pink-100 text-pink-900 ring-pink-300 dark:bg-pink-500/20 dark:text-pink-100 dark:ring-pink-400/40";

export type TryoutSession = {
  id: string;
  genders: string[];
  grades: string[];
  startsAt: string;
  location: string | null;
};

const ordinal = (g: string) =>
  g === "K"
    ? "Kindergarten"
    : `${g}${g === "1" ? "st" : g === "2" ? "nd" : g === "3" ? "rd" : "th"} Grade`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const pendingWhen = (t: TryoutInput) => {
  const [y, m, d] = t.date.split("-").map(Number);
  const [h, min] = t.time.split(":").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return `${day}, ${((h + 11) % 12) + 1}:${String(min).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

// A Season's Tryouts (Earl Dec 18): a Boys card and a Girls card, each with a row per grade: its tryouts already added,
// those to add (saved with the program), and + Add tryout, which opens a date, time and place right on the row.
export default function TryoutsCard({
  org,
  genders,
  boysGrades,
  girlsGrades,
  existing,
  slots = [],
  pending,
  setPending,
  places,
  setPlaces,
}: {
  org: string;
  genders: string[];
  boysGrades: string[];
  girlsGrades: string[];
  existing: TryoutSession[];
  slots?: TryoutSlot[]; // its gyms' Tryouts dates, split into slots (Facilities)
  pending: TryoutInput[];
  setPending: (f: (l: TryoutInput[]) => TryoutInput[]) => void;
  places: string[];
  setPlaces: (f: (l: string[]) => string[]) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null); // "Boys|3": the grade whose + Add tryout is open
  const [shown, setShown] = useState<Set<string>>(() => new Set()); // grade cards opened
  const [form, setForm] = useState({ date: "", time: "", location: "" });
  const [searching, setSearching] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [held, setHeld] = useState<{ gender: string; grade: string } | null>(
    null,
  ); // a grade chip tapped (phones), or being dragged
  // Drop a grade into a slot: one tryout for that gender and grade then (several groups can share a slot).
  const drop = (
    slot: TryoutSlot,
    g: { gender: string; grade: string } | null,
  ) => {
    if (!g) return;
    setHeld(null);
    setPending((l) =>
      l.some(
        (t) =>
          t.gender === g.gender &&
          t.grades.includes(g.grade) &&
          t.date === slot.day &&
          t.time === slot.starts &&
          t.location === slot.gym,
      )
        ? l
        : [
            ...l,
            {
              gender: g.gender,
              grades: [g.grade],
              date: slot.day,
              time: slot.starts,
              location: slot.gym,
            },
          ],
    );
  };
  const savedAt = existing.map((t) => ({ t, ...eastern(t.startsAt) }));
  const byDay = new Map<string, TryoutSlot[]>();
  for (const sl of slots) {
    const k = `${sl.day}|${sl.gym}`;
    byDay.set(k, [...(byDay.get(k) ?? []), sl]);
  }
  const lastPlace =
    pending.at(-1)?.location ??
    existing.at(-1)?.location ??
    (places.length === 1 ? places[0] : "");
  const total = existing.length + pending.length;
  const gendersShown = (["Boys", "Girls"] as const).filter((g) =>
    genders.includes(g),
  );
  const start = (key: string) => {
    setShown((s) => new Set(s).add(key));
    setOpen(key);
    setMsg(null);
    setSearching(false);
    setForm({
      date: pending.at(-1)?.date ?? "",
      time: "",
      location: lastPlace ?? "",
    });
  };
  const add = (gender: string, grade: string) => {
    if (!form.date || !form.time) return setMsg("Pick a date and a time.");
    if (!form.location) return setMsg("Pick a place.");
    setPending((l) => [
      ...l,
      {
        gender,
        grades: [grade],
        date: form.date,
        time: form.time,
        location: form.location,
      },
    ]);
    setOpen(null);
  };
  return (
    <details
      open
      className="group/t rounded-xl bg-white ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 select-none [&::-webkit-details-marker]:hidden">
        <span className="text-sm font-semibold">
          Tryouts{" "}
          <span className="font-normal text-zinc-500">
            ({total}
            {pending.length ? `, ${pending.length} to add` : ""})
          </span>
        </span>
        <span
          aria-hidden
          className="text-zinc-400 transition-transform group-open/t:rotate-180"
        >
          ⌄
        </span>
      </summary>
      <div className="space-y-2 border-t border-zinc-950/5 p-3 dark:border-white/10">
        <p className="text-xs text-zinc-500">
          Tryout registration is open from the day the program is added until
          each tryout&apos;s own day, so walk-ins can register there. New
          tryouts are added when you tap Save.
        </p>
        {/* The slots (Facilities → a gym's Tryouts dates): drag a grade chip into a slot, or tap a chip then a slot. */}
        {slots.length > 0 ? (
          <div className="space-y-2 rounded-lg bg-violet-50/60 p-2 ring-1 ring-violet-200 dark:bg-violet-500/10 dark:ring-violet-400/30">
            <p className="text-xs text-zinc-600 dark:text-zinc-300">
              Drag a grade into a time slot (or tap the grade, then the slot). A
              slot can hold several groups.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {gendersShown.flatMap((gender) =>
                (gender === "Boys" ? boysGrades : girlsGrades).map((grade) => {
                  const on = held?.gender === gender && held.grade === grade;
                  return (
                    <button
                      key={`${gender}${grade}`}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          "text/plain",
                          `${gender}|${grade}`,
                        );
                        setHeld({ gender, grade });
                      }}
                      onClick={() => setHeld(on ? null : { gender, grade })}
                      aria-pressed={on}
                      className={`cursor-grab rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${chipTint(gender)} ${on ? "outline-2 outline-offset-1 outline-thunder-blue" : ""}`}
                    >
                      {gender} {short(grade)}
                    </button>
                  );
                }),
              )}
            </div>
            {[...byDay.entries()].map(([k, list]) => (
              <div
                key={k}
                className="rounded-lg bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10"
              >
                <p className="border-b border-zinc-950/5 px-3 py-1.5 text-xs font-semibold dark:border-white/10">
                  {dayWords(list[0].day)} · {list[0].gym}
                </p>
                <ul className="divide-y divide-zinc-950/5 dark:divide-white/10">
                  {list.map((sl) => {
                    const here = savedAt.filter(
                      (x) =>
                        x.day === sl.day &&
                        x.time === sl.starts &&
                        x.t.location === sl.gym,
                    );
                    const adds = pending
                      .map((t, i) => ({ t, i }))
                      .filter(
                        ({ t }) =>
                          t.date === sl.day &&
                          t.time === sl.starts &&
                          t.location === sl.gym,
                      );
                    return (
                      <li
                        key={sl.starts}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const [gender, grade] = e.dataTransfer
                            .getData("text/plain")
                            .split("|");
                          drop(sl, gender && grade ? { gender, grade } : held);
                        }}
                        onClick={() => held && drop(sl, held)}
                        className={`flex min-h-10 flex-wrap items-center gap-1.5 px-3 py-1.5 ${held ? "cursor-pointer hover:bg-violet-50 dark:hover:bg-violet-500/10" : ""}`}
                      >
                        <span className="w-28 shrink-0 text-xs text-zinc-500 tabular-nums">
                          {timeLabel(sl.starts)}–{timeLabel(sl.ends)}
                        </span>
                        {here.map(({ t }) =>
                          t.genders.map((g) => (
                            <span
                              key={`${t.id}${g}`}
                              className={`rounded-full px-2 py-0.5 text-xs ring-1 ${chipTint(g)}`}
                            >
                              ✓ {g} {t.grades.map(short).join(", ")}
                            </span>
                          )),
                        )}
                        {adds.map(({ t, i }) => (
                          <span
                            key={`p${i}`}
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-100"
                          >
                            + {t.gender} {t.grades.map(short).join(", ")}
                            <button
                              type="button"
                              aria-label="Take this group out"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPending((l) => l.filter((_, j) => j !== i));
                              }}
                              className="text-emerald-700 hover:text-red-600"
                            >
                              ✕
                            </button>
                          </span>
                        ))}
                        {!here.length && !adds.length && (
                          <span className="text-xs text-zinc-400">
                            {held ? "Tap to put it here" : "Open"}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            No tryout slots yet. Under Facilities → Gyms, open a gym, tap the
            dates, pick Tryouts, set the hours and each slot&apos;s length, then
            Save: the slots show here to drag grades into. Or add a tryout on a
            grade below.
          </p>
        )}
        {gendersShown.map((gender) => {
          const grades = gender === "Boys" ? boysGrades : girlsGrades;
          const mine = (grade: string) =>
            existing.filter(
              (t) => t.genders.includes(gender) && t.grades.includes(grade),
            );
          const toAdd = (grade: string) =>
            pending
              .map((t, i) => ({ t, i }))
              .filter(
                ({ t }) => t.gender === gender && t.grades.includes(grade),
              );
          const count = grades.reduce(
            (n, g) => n + mine(g).length + toAdd(g).length,
            0,
          );
          const tint =
            gender === "Boys"
              ? "bg-blue-50 ring-blue-200 dark:bg-blue-500/10 dark:ring-blue-400/30"
              : "bg-pink-50 ring-pink-200 dark:bg-pink-500/10 dark:ring-pink-400/30";
          return (
            <details
              key={gender}
              className={`group/g rounded-lg ring-1 ${tint}`}
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 select-none [&::-webkit-details-marker]:hidden">
                <span className="text-sm font-semibold">
                  {gender}{" "}
                  <span className="font-normal text-zinc-500">
                    · {count} tryout{count === 1 ? "" : "s"}
                  </span>
                </span>
                <span
                  aria-hidden
                  className="text-zinc-400 transition-transform group-open/g:rotate-180"
                >
                  ⌄
                </span>
              </summary>
              <div className="space-y-1.5 border-t border-zinc-950/5 p-2 dark:border-white/10">
                {grades.length === 0 && (
                  <p className="px-1 py-1 text-xs text-zinc-500">
                    No {gender} grades picked in General.
                  </p>
                )}
                {grades.map((grade) => {
                  const key = `${gender}|${grade}`;
                  const n = mine(grade).length + toAdd(grade).length;
                  return (
                    <details
                      key={grade}
                      open={shown.has(key)}
                      onToggle={(e) => {
                        const isOpen = (e.currentTarget as HTMLDetailsElement)
                          .open;
                        setShown((s) => {
                          if (isOpen === s.has(key)) return s;
                          const x = new Set(s);
                          if (isOpen) x.add(key);
                          else x.delete(key);
                          return x;
                        });
                      }}
                      className="group/r rounded-lg bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 select-none [&::-webkit-details-marker]:hidden">
                        <span className="text-sm font-medium">
                          {ordinal(grade)}{" "}
                          <span
                            className={`font-normal ${n ? "text-zinc-500" : "text-amber-600 dark:text-amber-400"}`}
                          >
                            ·{" "}
                            {n
                              ? `${n} tryout${n === 1 ? "" : "s"}`
                              : "none yet"}
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          {/* Round + on the title row: opens the card with its date, time and place. */}
                          <button
                            type="button"
                            aria-label={`Add a tryout for ${gender} ${ordinal(grade)}`}
                            onClick={(e) => {
                              e.preventDefault();
                              start(key);
                            }}
                            className="flex size-7 items-center justify-center rounded-full bg-thunder-blue text-base leading-none font-semibold text-white"
                          >
                            +
                          </button>
                          <span
                            aria-hidden
                            className="text-zinc-400 transition-transform group-open/r:rotate-180"
                          >
                            ⌄
                          </span>
                        </span>
                      </summary>
                      <div className="space-y-1.5 border-t border-zinc-950/5 px-3 py-2 dark:border-white/10">
                        {n === 0 && open !== key && (
                          <p className="text-xs text-zinc-500">
                            No tryouts yet: tap + to add one.
                          </p>
                        )}
                        {(mine(grade).length > 0 ||
                          toAdd(grade).length > 0) && (
                          <ul className="space-y-0.5 text-xs">
                            {mine(grade).map((t) => (
                              <li
                                key={t.id}
                                className="text-zinc-600 dark:text-zinc-300"
                              >
                                ✓ {when(t.startsAt)}
                                {t.location && (
                                  <span className="text-zinc-500">
                                    {" "}
                                    · {t.location}
                                  </span>
                                )}
                              </li>
                            ))}
                            {toAdd(grade).map(({ t, i }) => (
                              <li
                                key={`p${i}`}
                                className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400"
                              >
                                <span>
                                  + {pendingWhen(t)} · {t.location}{" "}
                                  <span className="text-zinc-500">
                                    (to add)
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  aria-label="Don't add this tryout"
                                  onClick={() =>
                                    setPending((l) =>
                                      l.filter((_, j) => j !== i),
                                    )
                                  }
                                  className="text-zinc-400 hover:text-red-600"
                                >
                                  ✕
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {open === key && (
                          <div className="space-y-2 rounded-lg bg-zinc-50 p-2 ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10">
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="date"
                                aria-label="Tryout date"
                                className={inputCls}
                                value={form.date}
                                onChange={(e) =>
                                  setForm((f) => ({
                                    ...f,
                                    date: e.target.value,
                                  }))
                                }
                              />
                              <input
                                type="time"
                                aria-label="Start time"
                                step={300}
                                className={inputCls}
                                value={form.time}
                                onChange={(e) =>
                                  setForm((f) => ({
                                    ...f,
                                    time: e.target.value,
                                  }))
                                }
                              />
                            </div>
                            <select
                              aria-label="Tryout place"
                              className={inputCls}
                              value={searching ? "+add" : form.location}
                              onChange={(e) => {
                                setMsg(null);
                                if (e.target.value === "+add")
                                  return setSearching(true);
                                setSearching(false);
                                setForm((f) => ({
                                  ...f,
                                  location: e.target.value,
                                }));
                              }}
                            >
                              <option value="">Pick a place…</option>
                              {places.map((g) => (
                                <option key={g} value={g}>
                                  {g}
                                </option>
                              ))}
                              <option value="+add">+ Add a facility…</option>
                            </select>
                            {searching && (
                              <PlaceSearch
                                org={org}
                                placeholder="Search for the facility…"
                                onPick={async (hit, session) => {
                                  setMsg(null);
                                  const r = await addFacilityAt(
                                    org,
                                    hit.placeId,
                                    session,
                                  );
                                  if (!r.ok) return setMsg(r.message);
                                  setPlaces((l) =>
                                    l.includes(r.name)
                                      ? l
                                      : [...l, r.name].sort((a, b) =>
                                          a.localeCompare(b),
                                        ),
                                  );
                                  setForm((f) => ({ ...f, location: r.name }));
                                  setSearching(false);
                                  router.refresh();
                                }}
                              />
                            )}
                            {msg && (
                              <p className="text-xs text-red-600">{msg}</p>
                            )}
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setOpen(null)}
                                className="rounded-full px-3 py-1 text-xs ring-1 ring-zinc-950/10 dark:ring-white/15"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => add(gender, grade)}
                                className="rounded-full bg-thunder-blue px-3 py-1 text-xs font-semibold text-white"
                              >
                                Add
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </details>
                  );
                })}
              </div>
            </details>
          );
        })}
      </div>
    </details>
  );
}
