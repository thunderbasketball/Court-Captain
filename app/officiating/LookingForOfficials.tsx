"use client";

import { useState } from "react";
import type { LookingOfficial } from "@/lib/officials-looking";
import { lookingForOfficialsAction } from "./actions";

// 📣 Looking for officials (Earl, Dec 31), inside a Game Day on Games to officiate: opened, it lists who's free that
// day (not on a game, not marked unavailable; lib/officials-looking), and buttons that each open one group text to up
// to 20 of them: the most games worked, or the most of one Level (Certified, Experienced, Student).
type Group = { key: string; label: string; people: LookingOfficial[] };

const LEVELS = ["Certified", "Experienced", "Student"] as const;
const TEXT_LIMIT = 20; // about what one group text can hold

// One text to many: iPhones and Macs take /open?addresses=, others a comma list.
function smsHref(people: LookingOfficial[], body: string) {
  const nums = people.map((p) => {
    const d = p.cell.replace(/\D/g, "");
    return d.length === 10 ? `+1${d}` : `+${d}`;
  });
  const apple = typeof navigator !== "undefined" && /iPhone|iPad|Macintosh/.test(navigator.userAgent);
  const text = encodeURIComponent(body);
  return apple ? `sms:/open?addresses=${nums.join(",")}&body=${text}` : `sms:${nums.join(",")}?body=${text}`;
}

export default function LookingForOfficials({ org, day, dayName, open }: { org: string; day: string; dayName: string; open: number }) {
  const [list, setList] = useState<LookingOfficial[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState("most");
  const [body, setBody] = useState(
    `We're looking for officials for ${dayName} (${open} open ${open === 1 ? "spot" : "spots"}). Can you work? Reply to let me know.`,
  );

  async function load(e: React.SyntheticEvent<HTMLDetailsElement>) {
    if (!e.currentTarget.open || list) return;
    const r = await lookingForOfficialsAction(org, day);
    if (r.ok) setList(r.list);
    else setError(r.message);
  }

  const groups: Group[] = list
    ? [
        { key: "most", label: "Most games", people: list.slice(0, TEXT_LIMIT) },
        ...LEVELS.map((l) => ({ key: l, label: l, people: list.filter((p) => p.level === l).slice(0, TEXT_LIMIT) })),
      ].filter((g) => g.people.length > 0)
    : [];
  const g = groups.find((x) => x.key === pick) ?? groups[0];

  return (
    <details onToggle={load} className="group/l rounded-xl bg-amber-50 ring-1 ring-amber-300 dark:bg-amber-500/10 dark:ring-amber-400/30">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-semibold text-amber-900 dark:text-amber-200 [&::-webkit-details-marker]:hidden">
        <span>📣 Looking for officials</span>
        <span aria-hidden className="text-xs transition group-open/l:rotate-180">▾</span>
      </summary>
      <div className="space-y-3 px-3 pb-3 text-sm">
        {error && <p className="text-red-700 dark:text-red-300">{error}</p>}
        {!list && !error && <p className="text-zinc-500">Loading…</p>}
        {list && groups.length === 0 && <p className="text-zinc-500">Everyone is already on a game this day or said they can&apos;t work it.</p>}
        {g && (
          <>
            <p className="text-xs text-zinc-600 dark:text-zinc-300">
              Officials not on a game this day (and not marked unavailable), the most games worked first. Pick who to text:
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Who to text">
              {groups.map((x) => (
                <button
                  key={x.key}
                  type="button"
                  onClick={() => setPick(x.key)}
                  aria-pressed={x.key === g.key}
                  className={`min-h-9 rounded-full px-3 text-xs font-semibold ring-1 ${
                    x.key === g.key
                      ? "bg-amber-600 text-white ring-amber-600"
                      : "bg-white text-zinc-700 ring-zinc-950/10 dark:bg-white/5 dark:text-zinc-200 dark:ring-white/15"
                  }`}
                >
                  {x.label} ({x.people.length})
                </button>
              ))}
            </div>
            <ol className="grid gap-x-4 sm:grid-cols-2">
              {g.people.map((p) => (
                <li key={p.id} className="flex items-center gap-2">
                  <span className="min-w-0 truncate">{p.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-zinc-500">
                    {p.level ?? "No level"} · {p.games} {p.games === 1 ? "game" : "games"}
                  </span>
                </li>
              ))}
            </ol>
            <label className="block">
              <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">Message</span>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value.slice(0, 300))}
                rows={3}
                className="mt-1 w-full rounded-lg bg-white px-2 py-1.5 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/15"
              />
            </label>
            <a
              href={smsHref(g.people, body)}
              className="flex min-h-11 items-center justify-center rounded-xl bg-amber-600 px-4 text-sm font-semibold text-white hover:bg-amber-700"
            >
              💬 Text these {g.people.length}
            </a>
            <p className="text-xs text-zinc-500">Opens one group text on this phone or Mac, from your own number.</p>
          </>
        )}
      </div>
    </details>
  );
}
