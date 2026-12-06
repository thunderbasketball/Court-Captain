import { redirect } from "next/navigation";
import { Suspense } from "react";
import { currentUser, devBypass } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { orgHasArea } from "@/lib/org-admin";
import { orgGameDays, type DayGame } from "@/lib/org-game-days";
import { orgInfo } from "@/lib/org-registry";
import { isOrgSlug } from "@/lib/orgs";
import PrintNow from "./PrintNow";

export default function Page({ searchParams }: PageProps<"/print/schedule">) {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">Loading…</p>}>
      <Schedule searchParams={searchParams} />
    </Suspense>
  );
}

const CSS = `
  @page { size: 8.5in 11in; margin: 0.5in; }
  .sched { color-scheme: light; }
  .sched .page { width: 8.5in; min-height: 11in; padding: 0.5in; box-sizing: border-box; }
  .sched .block { break-inside: avoid; page-break-inside: avoid; }
  .sched table { border-collapse: collapse; width: 100%; }
  .sched th, .sched td { border-bottom: 1px solid #d4d4d8; padding: 4px 6px; text-align: left; vertical-align: top; }
  .sched thead th { border-bottom: 1.5px solid #000; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
  .sched tr { break-inside: avoid; }
  @media print {
    .sched .page { width: auto; min-height: 0; padding: 0; box-shadow: none; margin: 0; }
    .sched * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;
const clock = (t: string | null) => {
  if (!t) return "TBA";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const byTime = (a: DayGame, b: DayGame) => (a.starts ?? "99").localeCompare(b.starts ?? "99") || (a.court ?? "").localeCompare(b.court ?? "");
const RANK = ["Coed", "Boys", "Girls"];

// A Game Day's schedule to print (Home's Game Days card: 🖨 By facility, 🖨 By division), one 8.5 × 11 in page after
// another, black on white. By facility: each gym's games by time (court, division, home, away); by division: each
// division's games by time (grade and level, home, away, gym and court). A gym or division is kept on one page when it
// fits (it moves to the next page rather than splitting). Published games only. An organization: its gyms and its teams;
// the League: every game. The same people as the card.
async function Schedule({ searchParams }: { searchParams: PageProps<"/print/schedule">["searchParams"] }) {
  const user = await currentUser();
  if (!user) redirect(devBypass ? "/dev-login" : "/login");
  const sp = await searchParams;
  const org = typeof sp.org === "string" ? sp.org : "";
  const day = typeof sp.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : "";
  const view = sp.view === "facility" ? "facility" : "division";
  if (!isOrgSlug(org) || !day || !(await orgHasArea(db, user.coachId, org, "teams", "facilities", "programs", "scheduling")))
    return <p className="p-6 text-sm text-zinc-600">This schedule isn&apos;t available to you.</p>;
  const [info, d] = await Promise.all([orgInfo(db, org), orgGameDays(db, org, new Date(), true)]);
  const g = d?.days.find((x) => x.day === day);
  if (!d || !g) return <p className="p-6 text-sm text-zinc-600">No games on that day.</p>;
  const games = view === "facility" ? g.atGyms : g.ours;
  const blocks =
    view === "facility"
      ? [...new Set(games.map((x) => x.gym ?? "Gym to be set"))].sort().map((k) => ({ key: k, title: k, list: games.filter((x) => (x.gym ?? "Gym to be set") === k).sort(byTime) }))
      : [...new Set(games.map((x) => x.division))]
          .sort((a, b) => {
            const x = games.find((y) => y.division === a)!;
            const y = games.find((z) => z.division === b)!;
            return x.low - y.low || RANK.indexOf(x.gender) - RANK.indexOf(y.gender);
          })
          .map((k) => ({ key: k, title: k, list: games.filter((x) => x.division === k).sort(byTime) }));
  const what = view === "facility" ? (d.league ? "All games by facility" : "Games at our gyms") : d.league ? "All games by division" : "Our teams by division";
  return (
    <div className="sched min-h-dvh bg-zinc-100 text-black print:bg-white">
      <style>{CSS}</style>
      <div className="mx-auto flex w-[8.5in] max-w-full items-center justify-between gap-3 px-1 py-4 print:hidden">
        <p className="text-sm text-zinc-600">
          {view === "facility" ? "By facility" : "By division"} ·{" "}
          <a href={`?org=${encodeURIComponent(org)}&day=${day}&view=${view === "facility" ? "division" : "facility"}`} className="font-semibold text-thunder-blue underline">
            switch to {view === "facility" ? "by division" : "by facility"}
          </a>
        </p>
        <PrintNow />
      </div>
      {/* 8.5 × 11 in sheets on screen (0.5 in margins), the same on paper. */}
      <main className="page mx-auto mb-8 bg-white shadow">
        <header className="mb-4 border-b-2 border-black pb-2">
          <p className="text-[11px] font-semibold tracking-wide text-zinc-600 uppercase">{g.leagues.join(" · ")}</p>
          <h1 className="text-xl font-bold">
            {info?.name ?? org}: {longDate(day)}
          </h1>
          <p className="text-sm font-medium">
            {what} · {games.length} game{games.length === 1 ? "" : "s"}
          </p>
        </header>
        {!games.length && <p className="text-sm">No published games yet for this Game Day.</p>}
        <div className="space-y-4">
          {blocks.map((b) => (
            <section key={b.key} className="block">
              <h2 className="mb-1 text-base font-bold">
                {b.title} <span className="text-xs font-normal text-zinc-600">({b.list.length})</span>
              </h2>
              <table className="text-[13px]">
                <thead>
                  {view === "facility" ? (
                    <tr>
                      <th className="w-[0.8in]">Time</th>
                      <th className="w-[1in]">Court</th>
                      <th>Home</th>
                      <th>Away</th>
                      <th className="w-[1.25in]">Division</th>
                    </tr>
                  ) : (
                    <tr>
                      <th className="w-[0.8in]">Time</th>
                      <th className="w-[0.9in]">Grade</th>
                      <th>Home</th>
                      <th>Away</th>
                      <th className="w-[1.8in]">Gym · Court</th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {b.list.map((x) => (
                    <tr key={x.id}>
                      <td className="font-semibold whitespace-nowrap tabular-nums">{clock(x.starts)}</td>
                      <td className="text-xs">{view === "facility" ? (x.court ?? "") : x.group.replace(` ${x.gender}`, "")}</td>
                      <td>{x.home}</td>
                      <td>{x.away}</td>
                      <td className="text-xs">{view === "facility" ? x.group : x.gym ? `${x.gym}${x.court ? ` · ${x.court}` : ""}` : "TBA"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
        <footer className="mt-5 border-t border-zinc-300 pt-2 text-[10px] text-zinc-600">
          Published games only{g.waiting ? ` · ${g.waiting} game${g.waiting === 1 ? "" : "s"} not published yet` : ""} · Printed{" "}
          {new Date().toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · CourtCaptain
        </footer>
      </main>
    </div>
  );
}
