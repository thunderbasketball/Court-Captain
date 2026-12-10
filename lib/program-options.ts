// A League's Registration Options, picked at setup with a fee each. Shown after the League's name in parentheses,
// e.g. "Winter (26/27) (ALL Season)". GG = games guaranteed that day. Safe for the browser (no server code).
export const REG_OPTIONS = [
  { key: "all_season", name: "ALL Season", about: "1 game each Game Day + the brackets", perDate: false },
  { key: "single_1", name: "1 Game – Single Day", about: "1GG on the date picked", perDate: true },
  { key: "single_2", name: "2 Games – Single Day", about: "2GG on the date picked", perDate: true },
  { key: "single_2nd", name: "Add a 2nd Game", about: "A day the team already plays becomes 2GG", perDate: true },
] as const;
export type RegOptionKind = (typeof REG_OPTIONS)[number]["key"];
// closesOn / closesDaysBefore: the option's own close (at most one); neither = it closes with the program's registration.
export type ProgramOption = {
  kind: RegOptionKind;
  feeCents: number | null;
  closesOn?: string | null; // YYYY-MM-DD: the last day to register for it
  closesDaysBefore?: number | null; // the last day is this many days before the event (0 = the day itself)
};

export const optionName = (kind: string) => REG_OPTIONS.find((o) => o.key === kind)?.name ?? kind;
export const money = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;

// ---- A team's League registration: what it picked, and what that gives it ----

export type SingleKind = "single_1" | "single_2nd" | "single_2";
export type Choice = { allSeason: boolean; days: { date: string; kind: SingleKind }[] };
export type ChoiceResult = {
  perDate: Record<string, 1 | 2>; // games guaranteed (GG) on each Game Day it plays
  bracket: boolean; // in the post-season: ALL Season, or at least half the Game Days
  feeCents: number; // ALL Season's fee + each Single Day option's fee per date
};

const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// Adds `add` to what the team already has (`had`) and checks it against the League's options and Game Days.
// Per date: ALL Season or 1 Game – Single Day = 1GG; Add a 2nd Game makes a day it already plays 2GG; 2 Games – Single
// Day = 2GG on a day it doesn't play otherwise.
export function planChoice(
  offered: ProgramOption[],
  gameDates: string[],
  had: Choice,
  add: Choice,
): { error: string } | { merged: Choice; result: ChoiceResult; newFeeCents: number } {
  const fee = (k: RegOptionKind) => offered.find((o) => o.kind === k)?.feeCents ?? 0;
  const isOffered = (k: RegOptionKind) => offered.some((o) => o.kind === k);
  const newAll = add.allSeason && !had.allSeason;
  if (newAll && !isOffered("all_season")) return { error: "This League doesn't offer ALL Season." };
  for (const d of add.days) {
    if (!isOffered(d.kind)) return { error: `This League doesn't offer ${optionName(d.kind)}.` };
    if (!gameDates.includes(d.date)) return { error: `${shortDate(d.date)} isn't one of this League's Game Days.` };
    if (had.days.some((x) => x.date === d.date && x.kind === d.kind))
      return { error: `Already registered: ${optionName(d.kind)} on ${shortDate(d.date)}.` };
  }
  const days = [
    ...had.days,
    ...add.days.filter((d, i) => add.days.findIndex((x) => x.date === d.date && x.kind === d.kind) === i),
  ];
  if (!newAll && days.length === had.days.length)
    return { error: add.allSeason ? "Already registered for ALL Season." : "Pick ALL Season or at least one date." };
  const allSeason = had.allSeason || add.allSeason;
  const perDate: Record<string, 1 | 2> = {};
  if (allSeason) for (const d of gameDates) perDate[d] = 1;
  for (const date of [...new Set(days.map((d) => d.date))]) {
    const has = (k: SingleKind) => days.some((d) => d.date === date && d.kind === k);
    const day = shortDate(date);
    if (has("single_1") && allSeason) return { error: `${day}: ALL Season already plays that day.` };
    if (has("single_2") && (allSeason || has("single_1")))
      return { error: `${day}: the team already plays that day. Pick Add a 2nd Game instead.` };
    if (has("single_2nd") && !(allSeason || has("single_1")))
      return { error: `${day}: Add a 2nd Game needs a game that day first (ALL Season or 1 Game – Single Day).` };
    perDate[date] = has("single_2") || has("single_2nd") ? 2 : 1;
  }
  const played = Object.keys(perDate).length;
  const total = (c: Choice) => (c.allSeason ? fee("all_season") : 0) + c.days.reduce((s, d) => s + fee(d.kind), 0);
  const merged = { allSeason, days };
  return {
    merged,
    result: { perDate, bracket: allSeason || (gameDates.length > 0 && played * 2 >= gameDates.length), feeCents: total(merged) },
    newFeeCents: total(merged) - total(had),
  };
}

const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

// The last day to register for an option (null: it closes with the program). `event`: the Game Day picked, or for ALL
// Season the League's first Game Day.
export function optionLastDay(o: ProgramOption | undefined, event: string | undefined): string | null {
  if (!o) return null;
  if (o.closesOn) return o.closesOn;
  if (o.closesDaysBefore != null && event) return addDays(event, -o.closesDaysBefore);
  return null;
}

// Why what's being added can't be registered any more (an option past its own close), or null. Only new additions are
// checked: what a team already has stays.
export function closedReason(offered: ProgramOption[], gameDates: string[], had: Choice, add: Choice, today: string): string | null {
  const opt = (k: RegOptionKind) => offered.find((o) => o.kind === k);
  if (add.allSeason && !had.allSeason) {
    const last = optionLastDay(opt("all_season"), gameDates[0]);
    if (last && today > last) return `ALL Season registration closed ${shortDate(last)}.`;
  }
  for (const d of add.days) {
    if (had.days.some((x) => x.date === d.date && x.kind === d.kind)) continue;
    const last = optionLastDay(opt(d.kind), d.date);
    if (last && today > last) return `${optionName(d.kind)} for ${shortDate(d.date)} closed ${shortDate(last)}.`;
  }
  return null;
}

// "closes Dec 1", "closes 3 days before each date" (ALL Season: "before the first Game Day"); "" when it has no own close.
export function closeLabel(o: ProgramOption): string {
  if (o.closesOn) return `closes ${shortDate(o.closesOn)}`;
  if (o.closesDaysBefore != null) {
    const n = o.closesDaysBefore;
    const when = o.kind === "all_season" ? "the first Game Day" : "each date";
    return n === 0 ? `closes the day of ${when}` : `closes ${n} day${n === 1 ? "" : "s"} before ${when}`;
  }
  return "";
}

// "Dec 5 1GG · Dec 12 2GG" for the dates a team plays (ALL Season: only the 2GG days, after "ALL Season").
export function entryLine(e: Choice & ChoiceResult): string {
  const days = Object.entries(e.perDate)
    .filter(([, gg]) => !e.allSeason || gg === 2)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, gg]) => `${shortDate(d)} ${gg}GG`);
  return [e.allSeason ? "ALL Season (1GG each Game Day)" : "", ...days].filter(Boolean).join(" · ");
}
export { shortDate };

// Shown on a program's card (Programs, the login page's events, the public League page) when REC is limited.
export const REC_LIMITED = "REC: invited organizations only";

// What a registered team can still add (Add dates / a 2nd Game): more Game Days (or ALL Season), and a 2nd Game on a
// date it already plays. Each checked like the picker and the server: the options' rules, then each one's own close.
// Neither: nothing to add (the button isn't shown).
export function addable(options: ProgramOption[], gameDates: string[], had: Choice, today: string): { dates: boolean; second: boolean } {
  const fits = (add: Choice) => !("error" in planChoice(options, gameDates, had, add)) && !closedReason(options, gameDates, had, add, today);
  const upcoming = gameDates.filter((d) => d >= today);
  const has = (k: string) => options.some((o) => o.kind === k);
  const dates =
    (!had.allSeason && has("all_season") && fits({ allSeason: true, days: [] })) ||
    upcoming.some((date) => (["single_1", "single_2"] as const).some((kind) => has(kind) && fits({ allSeason: false, days: [{ date, kind }] })));
  const second = has("single_2nd") && upcoming.some((date) => fits({ allSeason: false, days: [{ date, kind: "single_2nd" }] }));
  return { dates, second };
}

// The Add button's words for what's addable (null: nothing to add, no button).
export function addLabel(a: { dates: boolean; second: boolean }): string | null {
  return a.dates && a.second ? "Add dates or a 2nd Game" : a.dates ? "Add dates" : a.second ? "Add a 2nd Game" : null;
}

// A picked choice from the browser, cleaned to its known fields (null: not a choice). The League's rules come after.
const KINDS = new Set<string>(["single_1", "single_2", "single_2nd"]);
export function cleanChoice(v: unknown): Choice | null {
  if (!v || typeof v !== "object") return null;
  const { allSeason, days } = v as { allSeason?: unknown; days?: unknown };
  if (!Array.isArray(days) || days.length > 100) return null;
  const out: Choice = { allSeason: allSeason === true, days: [] };
  for (const d of days) {
    const x = (d && typeof d === "object" ? d : {}) as { date?: unknown; kind?: unknown };
    if (typeof x.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || typeof x.kind !== "string" || !KINDS.has(x.kind)) return null;
    out.days.push({ date: x.date, kind: x.kind as SingleKind });
  }
  return out;
}

// What's picked in words: "ALL Season · Dec 12 2nd Game".
const DAY_WORDS: Record<SingleKind, string> = { single_1: "1 game", single_2: "2 games", single_2nd: "2nd Game" };
export const pickedLine = (c: Choice) =>
  [...(c.allSeason ? ["ALL Season"] : []), ...[...c.days].sort((a, b) => a.date.localeCompare(b.date)).map((d) => `${shortDate(d.date)} ${DAY_WORDS[d.kind]}`)].join(" · ");

// Every thing picked in full, a line each, with the day spelled out: "A 2nd game on Saturday, Dec 19 (2 games that day)".
const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
export const bookingLines = (c: Choice): { key: string; kind: RegOptionKind; text: string }[] => [
  ...(c.allSeason ? [{ key: "all", kind: "all_season" as const, text: "ALL Season: 1 game every Game Day, and the brackets" }] : []),
  ...[...c.days]
    .sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind))
    .map((d) => ({
      key: `${d.date}-${d.kind}`,
      kind: d.kind,
      text: d.kind === "single_2nd" ? `A 2nd game on ${longDate(d.date)} (2 games that day)` : `${d.kind === "single_1" ? "1 game" : "2 games"} on ${longDate(d.date)}`,
    })),
];

// A choice in a page address ("all,2026-12-19.single_2nd") and back; only dates and kinds we know (null: none).
export const choiceCode = (c: Choice) => [...(c.allSeason ? ["all"] : []), ...c.days.map((d) => `${d.date}.${d.kind}`)].join(",");
export function fromChoiceCode(code: string | null): Choice | null {
  if (!code || code.length > 4000) return null;
  const parts = code.split(",");
  return cleanChoice({
    allSeason: parts.includes("all"),
    days: parts.filter((x) => x !== "all").map((x) => ({ date: x.split(".")[0], kind: x.split(".")[1] })),
  });
}

// What a new registration starts as: ALL Season while the League offers it and it isn't closed; else null (pick dates).
export function startingChoice(options: ProgramOption[], gameDates: string[], today: string): Choice | null {
  const all: Choice = { allSeason: true, days: [] };
  const none: Choice = { allSeason: false, days: [] };
  return !("error" in planChoice(options, gameDates, none, all)) && !closedReason(options, gameDates, none, all, today) ? all : null;
}
// The first single date still open (to check a team has a division when ALL Season isn't offered); null: nothing is open.
export function firstOpenDate(options: ProgramOption[], gameDates: string[], today: string): Choice | null {
  const none: Choice = { allSeason: false, days: [] };
  for (const date of gameDates.filter((d) => d >= today))
    for (const kind of ["single_1", "single_2"] as const) {
      const c: Choice = { allSeason: false, days: [{ date, kind }] };
      if (!("error" in planChoice(options, gameDates, none, c)) && !closedReason(options, gameDates, none, c, today)) return c;
    }
  return null;
}

// What a team of this level may register for: a REC team ALL Season only (it sits out dates in Schedule requests).
export const REC_ALL_SEASON = "REC teams register for ALL Season only. They can sit out dates in Schedule requests.";
export const optionsFor = (options: ProgramOption[], level: string | null | undefined): ProgramOption[] =>
  level === "REC" ? options.filter((o) => o.kind === "all_season") : options;
