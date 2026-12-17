"use client";

import { useEffect, useState, useTransition } from "react";
import type { PracticeCoach } from "@/lib/practice/texting";
import { practiceCoachList } from "./actions";
import { textGroups } from "./text-groups";

// The phone's Messages with these numbers and the words filled in (iPhones and Android phones take different links).
export function openText(cells: string[], body: string) {
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  const b = encodeURIComponent(body);
  window.location.href = apple
    ? `sms://open?addresses=${cells.join(",")}&body=${b}`
    : `sms:${cells.join(",")}?body=${b}`;
}

// One button per group: "Text 7 coaches", or "Group 1 of 3: text 14 coaches" when split.
export function TextButtons({ cells, body, noun }: { cells: string[]; body: string; noun: [string, string] }) {
  const groups = textGroups(cells);
  return (
    <div className="flex flex-wrap gap-2">
      {groups.length > 1 && (
        <p className="w-full text-xs text-zinc-500">
          Group texts hold 19 at most: {groups.length} groups, about the same size. Send each one.
        </p>
      )}
      {groups.map((g, i) => (
        <button
          key={i}
          type="button"
          onClick={() => openText(g, body)}
          className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
        >
          <ChatIcon className="size-3.5" />
          {groups.length > 1 ? `Group ${i + 1} of ${groups.length}: text ` : "Text "}
          {g.length} {g.length === 1 ? noun[0] : noun[1]}
        </button>
      ))}
    </div>
  );
}

export function ChatIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
    </svg>
  );
}

// Opens in place under a gym (one day) or on the week's text row: who practices there, then "Text n coaches".
export function TextCoachesPanel({
  gym,
  from,
  to,
  when,
}: {
  gym: string;
  from: string;
  to: string;
  when: string;
}) {
  const [list, setList] = useState<PracticeCoach[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, start] = useTransition();
  useEffect(() => {
    start(async () => {
      const r = await practiceCoachList({ gym, from, to });
      if (!r.ok) setError(r.message);
      else setList(r.people);
    });
  }, [gym, from, to]);
  const body = `Thunder Basketball: practices at ${gym} ${when}. `;
  return (
    <div className="my-2 rounded-lg bg-sky-50 p-2.5 text-sm ring-1 ring-sky-200 dark:bg-sky-500/10 dark:ring-sky-500/30">
      {loading && <p className="text-xs text-zinc-500">Finding the coaches…</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
      {list && (
        <>
          {list.length === 0 ? (
            <p className="text-xs text-zinc-500">
              No coaches with practices here {when}.
            </p>
          ) : (
            <>
              <ul className="mb-2 space-y-0.5 text-xs">
                {list.map((p) => (
                  <li key={p.cell + p.name}>
                    <span className="font-semibold">{p.name}</span>{" "}
                    <span className="text-zinc-500">
                      · {p.teams.join(", ")}
                    </span>
                  </li>
                ))}
              </ul>
              <TextButtons cells={list.map((p) => p.cell)} body={body} noun={["coach", "coaches"]} />
            </>
          )}
        </>
      )}
    </div>
  );
}
