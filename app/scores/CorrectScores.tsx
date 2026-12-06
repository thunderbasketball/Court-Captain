"use client";

import { useState, type ReactNode } from "react";
import type { ScoreGame } from "@/lib/scores";
import ScoresList from "./ScoresList";

// ✏️ Correct scores (Earl, Dec 6): on a played Game Day in the Game Days card, beside 🖨 By facility and 🖨 By division,
// for those who enter scores there (lib/scores scoreGames: the gym's or the League's Scorers, Owners, Admins, a Center's).
// Opens that day's games in place, as on Scores: fix a score or forfeit, and note or take off technicals and ejections.
// The server checks every save (who may score it, and records who changed it).
export default function CorrectScores({
  games,
  today,
  viewOnly,
  btnClass,
  children,
}: {
  games: ScoreGame[];
  today: string;
  viewOnly: boolean;
  btnClass: string;
  children: ReactNode; // the row's other buttons (🖨 By facility, 🖨 By division…)
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <span className="flex flex-wrap gap-1.5">
        {children}
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={btnClass}>
          {open ? "Close" : "✏️ Correct scores"}
        </button>
      </span>
      {open && (
        <div className="w-full">
          <ScoresList games={games} today={today} viewOnly={viewOnly} />
        </div>
      )}
    </>
  );
}
