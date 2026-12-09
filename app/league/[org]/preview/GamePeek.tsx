"use client";

// A game's line in a schedule: a tap on it (not on a team's name, which opens the team) opens its preview right under it:
// both teams' record, PI, points per game, point differential, streak and season record (the app's Game
// details, loaded when first opened so schedules stay fast). A game not published with both teams stays a plain line.
import { useState, type ReactNode } from "react";
import type { PublicGame } from "@/lib/public-league";
import type { GameDetails } from "@/lib/game-details";
import { TeamCard } from "../../../GameDetails";
import { loadGameDetails } from "../../../game-details/actions";
import { MineMark } from "./mine";

export default function GamePeek({
  g,
  className,
  children,
}: {
  g: PublicGame;
  className: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<GameDetails | null | "loading">(null);
  const id = g.details;
  const ids = [g.homeId, g.awayId];
  // A game already played (its score in) or not published with both teams: a plain line, no preview.
  if (!id || g.final)
    return (
      <MineMark ids={ids} className={className}>
        {children}
      </MineMark>
    );
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && data === null) {
      setData("loading");
      setData(await loadGameDetails(id));
    }
  };
  return (
    <li
      tabIndex={0}
      title={open ? "Tap to hide the game preview" : "Tap for the game preview"}
      className="cursor-pointer"
      onClick={(e) => {
        if (
          (e.target as HTMLElement).closest(
            "a, button, summary, input, [data-game-stats]",
          )
        )
          return;
        void toggle();
      }}
      onKeyDown={(e) => {
        if (
          (e.key === "Enter" || e.key === " ") &&
          e.target === e.currentTarget
        ) {
          e.preventDefault();
          void toggle();
        }
      }}
    >
      <MineMark
        as="div"
        ids={ids}
        className={`${className} ${open ? "bg-sky-50/70 dark:bg-sky-500/10" : ""}`}
      >
        {children}
        <span
          className={`shrink-0 text-lg text-zinc-300 transition ${open ? "rotate-90 text-zinc-500" : ""}`}
          aria-hidden
        >
          ›
        </span>
      </MineMark>
      {open && (
        <div
          data-game-stats
          className="animate-[arena-in_200ms_ease-out] cursor-default space-y-2 bg-zinc-50 px-3 pt-1 pb-3 text-zinc-900 dark:bg-white/[0.03] dark:text-white"
        >
          {data === "loading" && (
            <p className="py-2 text-xs text-zinc-500">Loading…</p>
          )}
          {data === null && (
            <p className="py-2 text-xs text-zinc-500">
              No preview for this game yet.
            </p>
          )}
          {data && data !== "loading" && (
            <div className="grid gap-2 sm:grid-cols-2">
              <TeamCard t={data.teams[0]} />
              <TeamCard t={data.teams[1]} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}
