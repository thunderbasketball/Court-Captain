import { NO_ORG, type CoachReach, type WeekStaff, type WeekTeam } from "@/lib/game-confirm";
import { confirmAllText } from "@/lib/confirm-text";
import { TextIcon } from "./CardIcons";
import SubCard from "./SubCard";

// At a Glance (Earl, Dec 10): this week's teams by whether they've confirmed their games. Not confirmed first (by first
// game), each with 💬 Text team staff, opening to its staff and when each was last in the app; then the confirmed teams,
// each with when it confirmed. Each grouped by organization, A to Z (Earl, Dec 11), with a 💬 for an organization's teams
// not confirmed.
const ROLE: Record<string, string> = { HeadCoach: "Head Coach", AsstCoach: "Assistant Coach", AsstCoach2: "Assistant Coach", Manager: "Team Manager", TeamParent: "Team Parent" };

// How the app last reached this coach, a line each, in order: first posted, a real change since (their ✓ is on its own line), the last
// email, the next one.
function Reach({ r }: { r: CoachReach }) {
  // The pop-up: said on the change's line when there's one, else on the posted line.
  const popup = !r.up
    ? ` · pop-up starts ${r.asks ?? r.posted}`
    : r.opened
      ? " · opened the app since, not confirmed"
      : r.asks && !r.changed
        ? ` · hasn't opened the app since the pop-up started ${r.asks}`
        : " · hasn't opened the app since";
  return (
    <span className="mt-0.5 block space-y-0.5 text-zinc-600 dark:text-zinc-300">
      {r.posted && (
        <span className="block">
          📱 Posted in the app {r.posted}
          {!r.changed && popup}
        </span>
      )}
      {r.changed && (
        <span className="block break-words">
          <span className="font-semibold text-amber-800 dark:text-amber-300">
            🔁 Changed{r.changed.at ? ` ${r.changed.at}` : " since it was posted"}: {r.changed.what.join("; ")}
          </span>
          {popup}
        </span>
      )}
      <span className="block break-words">
        ✉️{" "}
        {!r.email ? (
          <span className="font-semibold text-red-700 dark:text-red-300">No email address</span>
        ) : r.emailedAt ? (
          `Emailed ${r.email} ${r.emailedAt}${r.emailedBefore ? " (before the change)" : ""}`
        ) : (
          `Not emailed yet: ${r.email}`
        )}
      </span>
      <span className="block">
        ⏭ Next attempt:{" "}
        {r.next
          ? `email ${r.next}`
          : !r.email
            ? `${r.posted ? "only in the app" : "none"} (no email address)`
            : !r.emailsOn
              ? "no email (Confirm your schedule is off)"
              : "no more emails before their game"}
      </span>
    </span>
  );
}

function Staff({ list }: { list: WeekStaff[] }) {
  if (!list.length) return <p className="px-3 pb-2 text-xs text-zinc-500">No staff on this team.</p>;
  return (
    <ul className="space-y-1 px-3 pb-2 text-xs">
      {list.map((s, i) => (
        <li key={i}>
          <span className="font-semibold">{s.name}</span>
          <span className="text-zinc-500"> · {ROLE[s.role] ?? s.role}</span>
          {/* When they confirmed (Earl, Dec 12): a coach's or Team Manager's latest ✓ on this week's games. */}
          {s.confirmed !== undefined && (
            <span
              className={`block font-semibold ${s.confirmed?.now ? "text-emerald-700 dark:text-emerald-300" : s.confirmed ? "text-amber-800 dark:text-amber-300" : "text-zinc-500"}`}
            >
              {s.confirmed ? `✓ Confirmed ${s.confirmed.at}${s.confirmed.now ? "" : " (before a game changed)"}` : "Not confirmed yet"}
            </span>
          )}
          <span className={`block ${s.lastIn ? "text-zinc-500" : "font-semibold text-red-700 dark:text-red-300"}`}>
            {s.lastIn ? `Last in the app ${s.lastIn}` : "Never in the app"}
          </span>
          {s.reach && <Reach r={s.reach} />}
        </li>
      ))}
    </ul>
  );
}

function Team({ t }: { t: WeekTeam }) {
  return (
    <li className="flex items-start gap-2">
      <details
        className={`group min-w-0 flex-1 rounded-lg ring-1 ${t.confirmed ? "bg-emerald-50 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/30" : "bg-red-50 ring-red-200 dark:bg-red-500/10 dark:ring-red-500/30"}`}
      >
        <summary className="block cursor-pointer list-none px-3 py-2 [&::-webkit-details-marker]:hidden">
          <span className="text-sm font-semibold">
            <span className="mr-1 inline-block text-zinc-400 transition group-open:rotate-90">›</span>
            {t.team}
          </span>
          {t.confirmed ? (
            <span className="ml-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">✓ confirmed {t.confirmedAt}</span>
          ) : null}
          <span className="block pl-3 text-xs text-zinc-500">
            {t.posted ? `Posted ${t.posted} · ` : ""}1st game {t.firstGame}
          </span>
        </summary>
        <Staff list={t.staff} />
      </details>
      <TextIcon cells={t.staff.map((s) => s.cell)} label={`Text ${t.team} staff`} body={t.text} />
    </li>
  );
}

// The teams by organization, A to Z (no organization last), keeping each organization's teams in the order given.
function byOrg(teams: readonly WeekTeam[]): [string, WeekTeam[]][] {
  const m = new Map<string, WeekTeam[]>();
  for (const t of teams) (m.get(t.org) ?? m.set(t.org, []).get(t.org)!).push(t);
  return [...m].sort(([a], [b]) => Number(a === NO_ORG) - Number(b === NO_ORG) || a.localeCompare(b)); // no organization last
}

function OrgGroups({ teams, open, text }: { teams: readonly WeekTeam[]; open: boolean; text: boolean }) {
  return (
    <div className="space-y-2">
      {byOrg(teams).map(([org, list]) => (
        <div key={org} className="flex items-start gap-2">
          <details open={open} className="group/org min-w-0 flex-1">
            <summary className="cursor-pointer list-none py-1 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <span className="mr-1 inline-block text-zinc-400 transition group-open/org:rotate-90">›</span>
              {org} <span className="font-normal text-zinc-500">({list.length})</span>
            </summary>
            <ul className="mt-1 space-y-1.5">
              {list.map((t) => (
                <Team key={t.teamId} t={t} />
              ))}
            </ul>
          </details>
          {text && (
            <TextIcon
              cells={list.flatMap((t) => t.staff.map((s) => s.cell))}
              label={`Text the staff of ${org}'s teams not confirmed`}
              body={confirmAllText(list.map((t) => t.link))}
            />
          )}
        </div>
      ))}
    </div>
  );
}

export const confirmCount = (teams: readonly WeekTeam[]) => {
  const waiting = teams.filter((t) => !t.confirmed).length;
  return waiting ? `${waiting} not confirmed · ${teams.length - waiting} of ${teams.length}` : `all ${teams.length} confirmed`;
};

// In At a Glance, once every team has confirmed (until then it's Home's top card, for all the organization's staff).
export default function WeekConfirmations({ teams }: { teams: WeekTeam[] }) {
  return (
    <SubCard title="📅 Game confirmations this week" count={confirmCount(teams)}>
      <WeekConfirmationsBody teams={teams} />
    </SubCard>
  );
}

export function WeekConfirmationsBody({ teams }: { teams: WeekTeam[] }) {
  const waiting = teams.filter((t) => !t.confirmed);
  const done = teams.filter((t) => t.confirmed).sort((a, b) => a.team.localeCompare(b.team));
  return (
    <div className="space-y-3">
        <p className="text-xs text-zinc-500">
          Teams with a published game in the next 7 days. A team confirms when one of its coaches taps the green ✓ on their games pop-up; a changed game asks
          again. Grouped by organization. Tap a team for its staff and when the app last reached each coach; 💬 texts its staff, with their games and the link to log in already written.
        </p>
        {waiting.length > 0 && (
          <section>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-red-700 dark:text-red-300">⚠ Not confirmed ({waiting.length})</p>
              <span className="flex items-center gap-1.5 text-xs text-zinc-500">
                Text all their staff
                <TextIcon
                  cells={waiting.flatMap((t) => t.staff.map((s) => s.cell))}
                  label="Text the staff of every team not confirmed"
                  body={confirmAllText(waiting.map((t) => t.link))}
                />
              </span>
            </div>
            <OrgGroups teams={waiting} open text />
          </section>
        )}
        {done.length > 0 && (
          <details className="group/done">
            <summary className="cursor-pointer list-none text-sm font-semibold text-emerald-700 dark:text-emerald-300 [&::-webkit-details-marker]:hidden">
              <span className="mr-1 inline-block transition group-open/done:rotate-90">›</span>✓ Confirmed ({done.length})
            </summary>
            <div className="mt-1.5">
              <OrgGroups teams={done} open={false} text={false} />
            </div>
          </details>
        )}
      </div>
  );
}
