import { cache } from "react";
import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { platformHealth } from "@/lib/platform-health";
import TodoList from "./TodoList";
import PeopleList from "./PeopleList";
import { KINDS, people } from "@/lib/platform-people";

// Read once per page however many of its cards are open (each card loads only when opened).
const health = cache((user: SessionUser) => platformHealth({ pool: db, now: () => new Date() }, user));
const n = (x: number) => x.toLocaleString("en-US");
const tone = (p: number) => (p >= 70 ? "text-emerald-700 dark:text-emerald-400" : p >= 40 ? "text-amber-700 dark:text-amber-400" : "text-red-600 dark:text-red-400");

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-xl bg-zinc-50 px-3 py-2 dark:bg-white/5">
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-zinc-500">{label}</p>
    </div>
  );
}

// How the app is used: everyone, then each organization (busiest this week first).
export async function AnalyticsBody({ user }: { user: SessionUser }) {
  const h = await health(user);
  if (!h) return null;
  const a = h.analytics;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Tile value={`${n(a.active7)} of ${n(a.users)}`} label="people on the app in 7 days" />
        <Tile value={n(a.active30)} label="on it in 30 days" />
        <Tile value={n(a.new7)} label="new logins in 7 days" />
        <Tile value={n(a.views7)} label="page views in 7 days" />
        <Tile value={`${a.coachesNoEmail.none} of ${a.coachesNoEmail.total}`} label="coaches with no email" />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <thead className="text-left text-xs text-zinc-500">
            <tr>
              <th className="py-1.5 pr-2 font-medium">Organization (busiest first)</th>
              <th className="px-2 text-right font-medium">People</th>
              <th className="px-2 text-right font-medium">On it 7 days</th>
              <th className="px-2 text-right font-medium">30 days</th>
              <th className="px-2 text-right font-medium">Views 7 days</th>
              <th className="px-2 text-right font-medium">Coaches using</th>
              <th className="pl-2 text-right font-medium">Rosters complete</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 tabular-nums dark:divide-white/5">
            {a.orgs.map((o) => (
              <tr key={o.slug}>
                <td className="py-1.5 pr-2 font-medium">{o.name}</td>
                <td className="px-2 text-right">{o.people}</td>
                <td className="px-2 text-right">{o.active7}</td>
                <td className="px-2 text-right">{o.active30}</td>
                <td className="px-2 text-right">{n(o.views7)}</td>
                <td className="px-2 text-right">
                  {o.coaches ? (
                    <>
                      <span className={`font-semibold ${tone(o.coaches.percent)}`}>{o.coaches.percent}%</span> <span className="text-xs text-zinc-500">({o.coaches.using}/{o.coaches.total})</span>
                    </>
                  ) : (
                    "–"
                  )}
                </td>
                <td className="pl-2 text-right">
                  {o.rosters ? (
                    <>
                      <span className={`font-semibold ${tone(o.rosters.percent)}`}>{o.rosters.percent}%</span> <span className="text-xs text-zinc-500">({o.rosters.done}/{o.rosters.total})</span>
                    </>
                  ) : (
                    "–"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-zinc-500">People: active logins with a role there. On it: opened its pages. Coaches using: Head and Assistant Coaches on the app in the last 7 days.</p>
    </div>
  );
}

// Where things are stuck, most pressing first, each with what to do.
export async function BottlenecksBody({ user }: { user: SessionUser }) {
  const h = await health(user);
  if (!h) return null;
  if (!h.bottlenecks.length) return <p className="text-sm text-zinc-500">Nothing stuck right now.</p>;
  return (
    <ul className="space-y-2">
      {h.bottlenecks.map((b) => (
        <li key={b.key} className={`rounded-xl border-l-4 bg-zinc-50 px-3 py-2 dark:bg-white/5 ${b.tone === "red" ? "border-red-500" : "border-amber-500"}`}>
          <p className="text-sm font-semibold">{b.title}</p>
          {b.lines.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs text-zinc-600 dark:text-zinc-400">
              {b.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
          <p className="mt-1.5 text-sm text-thunder-blue dark:text-blue-400">→ {b.action}</p>
        </li>
      ))}
    </ul>
  );
}

// What to do next: each bottleneck's fix (most pressing first), then the top of the To do list.
export async function NextStepsBody({ user }: { user: SessionUser }) {
  const h = await health(user);
  if (!h) return null;
  if (!h.next.length) return <p className="text-sm text-zinc-500">Nothing waiting.</p>;
  return (
    <ol className="space-y-2">
      {h.next.map((s, i) => (
        <li key={i} className="flex gap-3">
          <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${s.tone === "red" ? "bg-red-600" : s.tone === "amber" ? "bg-amber-500" : "bg-zinc-400"}`}>{i + 1}</span>
          <span className="min-w-0 text-sm">
            <span className="font-medium">{s.text}</span>
            <span className="block text-xs text-zinc-500">{s.why}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export async function TodoBody({ user }: { user: SessionUser }) {
  const h = await health(user);
  if (!h) return null;
  return <TodoList items={h.todos} />;
}

// Every login with its type and its organizations' features (lib/platform-people.ts).
export async function PeopleBody({ user }: { user: SessionUser }) {
  const list = await people(db, user);
  if (!list) return null;
  return <PeopleList list={list} kinds={KINDS} me={user.coachId} />;
}
