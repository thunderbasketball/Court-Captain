"use client";

import { useEffect, useState, useTransition } from "react";
import type { GymCoach } from "@/lib/gym-texting";
import { ChatIcon, TextButtons } from "../../thunder/practice/TextCoaches";
import { gymCoachList } from "./actions";

// Under a gym on the Grid: the Head Coaches playing there that day, then "Text n Head Coaches" (the phone's Messages).
export function GymTextPanel({ day, gymKey, when }: { day: string; gymKey: string; when: string }) {
  const [list, setList] = useState<GymCoach[] | null>(null);
  const [gym, setGym] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, start] = useTransition();
  useEffect(() => {
    start(async () => {
      const r = await gymCoachList(day, gymKey);
      if (!r.ok) setError(r.message);
      else {
        setList(r.people);
        setGym(r.gym);
      }
    });
  }, [day, gymKey]);
  return (
    <div className="mx-3 mt-2 rounded-lg bg-sky-50 p-2.5 text-sm ring-1 ring-sky-200 dark:bg-sky-500/10 dark:ring-sky-500/30">
      {loading && <p className="text-xs text-zinc-500">Finding the Head Coaches…</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
      {list &&
        (list.length === 0 ? (
          <p className="text-xs text-zinc-500">No Head Coaches with games here {when}.</p>
        ) : (
          <>
            <ul className="mb-2 space-y-0.5 text-xs">
              {list.map((p) => (
                <li key={p.cell + p.name}>
                  <span className="font-semibold">{p.name}</span> <span className="text-zinc-500">· {p.teams.join(", ")}</span>
                </li>
              ))}
            </ul>
            <TextButtons cells={list.map((p) => p.cell)} body={`Games at ${gym} ${when}: `} noun={["Head Coach", "Head Coaches"]} />
          </>
        ))}
    </div>
  );
}

export { ChatIcon };
