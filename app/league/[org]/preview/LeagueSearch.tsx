"use client";

// Preview A's search, in the hero: a team, coach, grade or player ("Ava L."); results show as team cards right below,
// each opening in place to its next game and results.
import { useEffect, useState, useTransition } from "react";
import { searchLeagueAction, type SearchResult } from "./actions";
import TeamCard from "./TeamCard";

export default function LeagueSearch({
  org,
  programId,
  today,
}: {
  org: string;
  programId: string;
  today: string;
}) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ q: string; r: SearchResult | null } | null>(
    null,
  );
  const [open, setOpen] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const text = q.trim();
  // Asked a moment after typing stops.
  useEffect(() => {
    if (text.length < 2) return;
    const t = setTimeout(
      () =>
        start(async () =>
          setRes({
            q: text,
            r: await searchLeagueAction(org, programId, text),
          }),
        ),
      250,
    );
    return () => clearTimeout(t);
  }, [text, org, programId]);
  const shown = text.length >= 2 && res?.q === text ? res.r : null;
  return (
    <div>
      <div className="relative">
        <svg
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-zinc-400"
        >
          <path
            fillRule="evenodd"
            d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.45 4.39l3.08 3.08a.75.75 0 1 1-1.06 1.06l-3.08-3.08A7 7 0 0 1 2 9Z"
            clipRule="evenodd"
          />
        </svg>
        <input
          id="league-search"
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(null);
          }}
          placeholder="Find a team, coach or player"
          aria-label="Find a team, coach or player"
          maxLength={40}
          className="w-full rounded-2xl bg-white py-3.5 pr-4 pl-12 text-base text-zinc-900 shadow-lg outline-none placeholder:text-zinc-400 focus:ring-4 focus:ring-amber-300/60"
        />
      </div>
      {text.length >= 2 && (
        <div className="mt-3">
          {!shown ? (
            <p className="text-sm text-white/80">{busy ? "Searching…" : ""}</p>
          ) : !shown.teams.length ? (
            <p className="rounded-xl bg-white/10 px-4 py-3 text-sm text-white">
              No team or player matches &quot;{text}&quot;. Players are found by
              first name and last initial (e.g. &quot;Ava L&quot;).
            </p>
          ) : (
            <ul className="space-y-2 text-zinc-900 dark:text-white">
              {shown.teams.map((t) => (
                <TeamCard
                  key={t.id}
                  org={org}
                  t={t}
                  today={today}
                  players={shown.players[t.id]}
                  open={open === t.id || shown.teams.length === 1}
                  onToggle={() => setOpen(open === t.id ? null : t.id)}
                />
              ))}
              {shown.more && (
                <li className="px-1 text-xs text-white/80">
                  More match: type a bit more to narrow it down.
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
