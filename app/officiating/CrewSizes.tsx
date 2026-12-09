"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MAX_CREW, gradeName, type CrewRow } from "@/lib/official-crew-shared";
import { setCrewSizeAction } from "./actions";
import { saveCrewMinimum } from "../org/scenic-city/actions";

// Officials per game (Earl, Dec 9), saved on tap (shows at once; put back with the reason if refused). Standard: K and 1st
// 1, others 2. An officials group's (`officialsOrg`): each grade's League games and scrimmages, never under its Leagues'
// minimum (buttons below it off); a League's (`programId`): that minimum.
export default function CrewSizes({
  officialsOrg,
  programId,
  rows,
  canEdit,
}: {
  officialsOrg?: string;
  programId?: string;
  rows: CrewRow[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [list, setList] = useState(rows);
  const [msg, setMsg] = useState<string | null>(null);
  const pick = (grade: number, n: number) => {
    const before = list;
    setList(
      list.map((r) =>
        r.grade === grade
          ? { ...r, officials: n, setBy: n === r.standard ? null : r.setBy }
          : r,
      ),
    );
    start(async () => {
      const r = programId
        ? await saveCrewMinimum(programId, grade, n)
        : await setCrewSizeAction(officialsOrg ?? "", grade, n);
      if (!r.ok) {
        setList(before);
        setMsg(r.message);
      } else {
        setMsg(null);
        router.refresh();
      }
    });
  };
  return (
    <div className="space-y-2">
      <p className="text-sm text-zinc-500">
        {programId
          ? "The fewest officials each grade's games take in this League. Officials groups may set more, never fewer. Standard: K and 1st 1, every other grade 2."
          : "How many officials each grade's League games and scrimmages take, never under a League's minimum. Standard: K and 1st 1, every other grade 2. Other league games keep the number picked for each game."}
      </p>
      {msg && <p className="text-sm font-medium text-red-600">{msg}</p>}
      <ul className="divide-y divide-zinc-100 dark:divide-white/5">
        {list.map((r) => (
          <li
            key={r.grade}
            className="flex items-center justify-between gap-3 py-1.5"
          >
            <span className="min-w-0">
              <span className="font-semibold">{gradeName(r.grade)}</span>
              {r.officials !== r.standard && (
                <span className="ml-2 text-xs text-zinc-500">
                  standard {r.standard}
                  {r.setBy ? ` · set by ${r.setBy}` : ""}
                </span>
              )}
              {r.floor > 1 && (
                <span className="ml-2 text-xs text-zinc-500">
                  League minimum {r.floor}
                </span>
              )}
            </span>
            <span
              role="radiogroup"
              aria-label={`${gradeName(r.grade)} officials`}
              className="flex shrink-0 gap-1"
            >
              {Array.from({ length: MAX_CREW }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={r.officials === n}
                  disabled={!canEdit || busy || n < r.floor}
                  onClick={() => r.officials !== n && pick(r.grade, n)}
                  className={`size-8 rounded-full text-sm font-bold ring-1 transition ${
                    r.officials === n
                      ? "bg-scenic-navy text-white ring-scenic-navy dark:bg-white dark:text-scenic-navy"
                      : "text-zinc-600 ring-zinc-950/10 hover:bg-zinc-100 dark:text-zinc-300 dark:ring-white/15 dark:hover:bg-white/10"
                  } disabled:cursor-default disabled:opacity-60`}
                >
                  {n}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
