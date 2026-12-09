// A team in search results: name, grade, record and place; tapped, its next game (Directions), results and Power Index.
// `players`: the public names that matched the search ("Ava L. #12"), shown under its name.
import { clock, dayLabel, tint, type FinderTeam } from "./parts";
import { card } from "../../../ui";
import { FollowStar } from "../../../FollowTeams";

export default function TeamCard({
  t,
  today,
  open,
  onToggle,
  players = [],
  org,
}: {
  t: FinderTeam;
  today: string;
  open: boolean;
  onToggle: () => void;
  players?: string[];
  org?: string;
}) {
  const next = t.games.find((g) => g.day >= today && !g.result);
  const played = t.games.filter((g) => g.result).reverse();
  const tt = tint(t.group);
  return (
    <li className={`${card} overflow-hidden`}>
      <div className="flex items-center">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left"
        >
          <span
            className={`h-10 w-1 shrink-0 rounded-full ${tt.bar}`}
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{t.name}</span>
            <span className="block text-xs text-zinc-500">{t.group}</span>
            {players.length > 0 && (
              <span className="block truncate text-xs font-semibold text-scenic-navy dark:text-sky-300">
                🏀 {players.join(", ")}
              </span>
            )}
          </span>
          <span className="shrink-0 text-right">
            <span className="block text-lg font-bold tabular-nums">
              {t.w}–{t.l}
            </span>
            <span className="text-[11px] text-zinc-500">
              {t.place} of {t.of}
            </span>
          </span>
        </button>
        <span className="px-2">
          {org && <FollowStar org={org} id={t.id} name={t.name} />}
        </span>
      </div>
      {open && (
        <div className={`space-y-3 px-4 pt-1 pb-4 ${tt.soft}`}>
          <div className="pt-3">
            <h4 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              Next game
            </h4>
            {next ? (
              <div className="mt-1 flex items-center justify-between gap-3">
                <span className="text-sm">
                  <span className="block font-semibold">
                    {dayLabel(next.day)} · {clock(next.starts)}
                  </span>
                  <span className="block">
                    {next.home ? "vs" : "at"} {next.opponent}
                  </span>
                  {next.gym && (
                    <span className="block text-xs text-zinc-500">
                      {next.gym}
                    </span>
                  )}
                </span>
                {next.map && (
                  <a
                    href={next.map}
                    target="_blank"
                    rel="noopener"
                    className="shrink-0 rounded-full bg-scenic-navy px-3.5 py-1.5 text-sm font-semibold text-white"
                  >
                    Directions
                  </a>
                )}
              </div>
            ) : (
              <p className="mt-1 text-sm text-zinc-500">
                Schedule coming soon.
              </p>
            )}
          </div>
          {played.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
                Results
              </h4>
              <ul className="mt-1 space-y-1 text-sm">
                {played.map((g, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      <span className="text-zinc-500">{dayLabel(g.day)}</span>{" "}
                      {g.home ? "vs" : "at"} {g.opponent}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {g.result}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-zinc-500">Power Index {t.pi}</p>
        </div>
      )}
    </li>
  );
}
