import type { HomeKind, HomeScreenReport as Report } from "@/lib/home-screen";

// 📊 Reports → 📲 Home screen app (lib/home-screen.ts; CourtCaptain staff): how many phones saw the pop-up, what they
// chose, how many open CourtCaptain from the home screen icon, and each logged-in person's status.
const KIND: Record<HomeKind, string> = {
  iphone: "iPhone, Safari",
  "iphone-other": "iPhone, Chrome or another browser",
  "iphone-inapp": "iPhone, inside another app (Facebook, Gmail…)",
  android: "Android",
  other: "Other",
};
const CHOICE: Record<string, string> = { got_it: "Got it", not_now: "Not now", installed: "Installed" };
const day = (t: string) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

export default function HomeScreenReport({ r }: { r: Report }) {
  const tile = (n: number, label: string, tone = "") => (
    <div className="rounded-lg bg-zinc-50 px-3 py-2 text-center ring-1 ring-zinc-950/5 dark:bg-zinc-800/60 dark:ring-white/10">
      <p className={`text-xl font-bold tabular-nums ${tone}`}>{n}</p>
      <p className="text-xs text-zinc-500">{label}</p>
    </div>
  );
  if (!r.devices) return <p className="text-sm text-zinc-500">No phones have reported yet. Counting started when this went live.</p>;
  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tile(r.shown, "saw the pop-up")}
        {tile(r.usingApp, "open it from the home screen", "text-emerald-700 dark:text-emerald-300")}
        {tile(r.appWeek, "… in the last 7 days")}
        {tile(r.devices, "phones and tablets")}
      </div>
      <p className="text-zinc-600 dark:text-zinc-400">
        Last choice: <b>{r.gotIt}</b> Got it · <b>{r.notNow}</b> Not now · <b>{r.installed}</b> Installed (Android)
      </p>
      <table className="w-full text-left">
        <thead className="text-xs text-zinc-500">
          <tr>
            <th className="py-1 font-medium">Phone</th>
            <th className="py-1 text-right font-medium">Phones</th>
            <th className="py-1 text-right font-medium">From home screen</th>
          </tr>
        </thead>
        <tbody>
          {r.byKind.map((k) => (
            <tr key={k.kind} className="border-t border-zinc-950/5 dark:border-white/10">
              <td className="py-1">{KIND[k.kind]}</td>
              <td className="py-1 text-right tabular-nums">{k.devices}</td>
              <td className="py-1 text-right tabular-nums">{k.usingApp}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {r.people.length > 0 && (
        <details className="rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
          <summary className="cursor-pointer select-none px-3 py-2 font-semibold">People logged in on a phone ({r.people.length})</summary>
          <ul className="divide-y divide-zinc-950/5 px-3 pb-2 dark:divide-white/10">
            {r.people.map((p, i) => (
              <li key={i} className="flex items-baseline justify-between gap-2 py-1.5">
                <span className="min-w-0 break-words">
                  {p.name}
                  {p.devices > 1 && <span className="text-xs text-zinc-500"> · {p.devices} phones</span>}
                </span>
                {p.app ? (
                  <span className="shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-300">✓ Home screen{p.lastApp ? ` · ${day(p.lastApp)}` : ""}</span>
                ) : (
                  <span className="shrink-0 text-xs text-zinc-500">{p.choice ? CHOICE[p.choice] : "Saw it"} · browser</span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-xs text-zinc-500">
        Each phone counts once, logged in or not. &quot;From home screen&quot; means it was opened from the CourtCaptain icon at least once.
      </p>
    </div>
  );
}
