import { cache } from "react";
import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { activityLog, activityText, type Activity } from "@/lib/league-activity";
import { seesSchedule } from "@/lib/scenic-programs";
import SubCard from "../../../SubCard";

// 📋 Entries & sit-outs (Earl, Dec 14; lib/league-activity.ts, logged by the database): every registration, date added
// or dropped, sit-out (and undo), take-out and withdrawal, newest first. On the Scheduler, for this League: one card with
// a card per Game Day and one for the whole League; inside each Game Day, that day's own list. Who did it shows only to
// Owners and Admins (seesWho), as everywhere.
const log = cache(async (programId: string) => {
  const all = await activityLog(db, programId);
  const since = Date.now() - 7 * 86_400_000;
  return { all, week: all.filter((a) => new Date(a.at).getTime() > since).length };
});
const when = (t: string) =>
  new Date(t).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const dayTitle = (d: string) =>
  d === "brackets" ? "Brackets" : new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const TONE: Record<Activity["kind"], string> = {
  registered: "text-emerald-700 dark:text-emerald-300",
  put_back: "text-emerald-700 dark:text-emerald-300",
  date_added: "text-emerald-700 dark:text-emerald-300",
  sit_out_undone: "text-emerald-700 dark:text-emerald-300",
  sit_out: "text-red-700 dark:text-red-300",
  date_dropped: "text-red-700 dark:text-red-300",
  withdrew: "text-red-700 dark:text-red-300",
  taken_out: "text-red-700 dark:text-red-300",
};
const n = (x: number, w: string) => `${x} ${w}${x === 1 ? "" : "s"}`;

// "3 sit-outs · 2 added" for a list.
function counts(list: Activity[]): string {
  const c = (k: Activity["kind"]) => list.filter((a) => a.kind === k).length;
  const parts = [
    c("registered") && n(c("registered"), "registered"),
    c("date_added") && `${c("date_added")} added`,
    c("sit_out") && n(c("sit_out"), "sit-out"),
    c("date_dropped") && `${c("date_dropped")} dropped`,
    c("withdrew") + c("taken_out") && n(c("withdrew") + c("taken_out"), "withdrawal"),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : n(list.length, "change");
}

function List({ list, who, showDay }: { list: Activity[]; who: boolean; showDay: boolean }) {
  if (!list.length) return <p className="text-sm text-zinc-500">Nothing yet.</p>;
  return (
    <ul className="divide-y divide-zinc-950/5 text-sm dark:divide-white/10">
      {list.map((a) => (
        <li key={a.id} className="py-1.5">
          <p className="break-words">
            <span className="font-semibold">{a.team}</span>{" "}
            <span className={`font-medium ${TONE[a.kind]}`}>· {activityText(a, !showDay)}</span>
          </p>
          <p className="text-xs text-zinc-500">
            {when(a.at)}
            {who && a.by ? ` · by ${a.by}` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

// The League's card, near the top of its Scheduler.
export default async function ActivityLog({ programId, who }: { programId: string; who: boolean }) {
  const user = await currentUser();
  if (!user || !(await seesSchedule(db, user))) return null;
  const { all, week } = await log(programId);
  const days = [...new Set(all.flatMap((a) => (a.day ? [a.day] : [])))].sort((x, y) => (x === "brackets" ? 1 : y === "brackets" ? -1 : x.localeCompare(y)));
  const league = all.filter((a) => !a.day);
  return (
    <SubCard title="📋 Entries & sit-outs" count={week ? `${week} this week` : all.length ? n(all.length, "change") : "none yet"}>
      <p className="mb-2 text-xs text-zinc-500">
        Every registration, date added or dropped, Sit out (and undo), take-out and withdrawal, newest first. Before Dec 14 only what was still in place
        then is listed.
      </p>
      <div className="space-y-2">
        <SubCard title="Whole League" count={league.length ? counts(league) : "none"}>
          <List list={league} who={who} showDay />
        </SubCard>
        {days.map((d) => {
          const mine = all.filter((a) => a.day === d);
          return (
            <SubCard key={d} title={dayTitle(d)} count={counts(mine)}>
              <List list={mine} who={who} showDay={false} />
            </SubCard>
          );
        })}
      </div>
    </SubCard>
  );
}

// Inside a Game Day: that day's own list.
export async function DayActivity({ programId, day, who }: { programId: string; day: string; who: boolean }) {
  const mine = (await log(programId)).all.filter((a) => a.day === day);
  return (
    <SubCard title="📋 Entries & sit-outs" count={mine.length ? counts(mine) : "none"}>
      <List list={mine} who={who} showDay={false} />
    </SubCard>
  );
}
