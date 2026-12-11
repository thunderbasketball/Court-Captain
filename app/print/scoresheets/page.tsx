import { redirect } from "next/navigation";
import { Suspense } from "react";
import { currentUser, devBypass } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { gymScoresheets, ineligibleLine, scrimmageScoresheet, type Scoresheet, type SheetSuspension, type SheetTeam } from "@/lib/scoresheets";
import PrintButton from "./PrintButton";
import FitOnePage from "./FitOnePage";

export default function Page({ searchParams }: PageProps<"/print/scoresheets">) {
  return (
    <Suspense fallback={<p className="p-4 text-zinc-500">Loading…</p>}>
      <Sheets searchParams={searchParams} />
    </Suspense>
  );
}

const PRINT_CSS = `
        @page { size: letter; margin: 0.35in; }
        .scoresheets { color-scheme: light; }
        .sheet { break-after: page; break-inside: avoid; }
        .sheet-inner { width: 7.8in; }
        .sheet:last-child { break-after: auto; }
        .sheet table { border-collapse: collapse; width: 100%; }
        .sheet th, .sheet td { border: 1px solid #000; }
        @media print { .scoresheets * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
      `;
const BLANK: Scoresheet = { id: "blank", league: "", division: "", date: "", starts: "", minutes: 0, gym: "", court: "", address: null, home: null, away: null, officials: [] };
// A line to write on, where a blank scoresheet has nothing.
const Line = ({ w = "w-28" }: { w?: string }) => <span className={`inline-block ${w} border-b border-black align-bottom`}>&nbsp;</span>;

const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const longDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });

// Scoresheets for one gym on one Game Day (from the Scheduler's Grid, 🖨 on a gym): a Letter page per game, ready to
// print or save as a PDF. Always black on white, whatever the screen's theme.
async function Sheets({ searchParams }: { searchParams: PageProps<"/print/scoresheets">["searchParams"] }) {
  const user = await currentUser();
  if (!user) redirect(devBypass ? "/dev-login" : "/login");
  const sp = await searchParams;
  // A blank scoresheet (Documents card): everything to write in.
  if (sp.blank === "1")
    return (
      <div className="scoresheets bg-zinc-100 text-black print:bg-white">
        <style>{PRINT_CSS}</style>
        <FitOnePage />
        <div className="mx-auto flex max-w-[8.5in] items-center justify-between gap-3 px-4 py-4 print:hidden">
          <p className="font-semibold">Blank scoresheet</p>
          <PrintButton count={1} />
        </div>
        <Sheet s={BLANK} n={null} />
      </div>
    );
  // Every scrimmage at a place on a day (🖨 Scoresheets on that place in a program's Scrimmages): a page each, by time.
  if (typeof sp.scrimmages === "string") {
    const ids = [...new Set(sp.scrimmages.split(",").filter((x) => /^\d{1,18}$/.test(x)))].slice(0, 40);
    const sheets = (await Promise.all(ids.map((id) => scrimmageScoresheet({ pool: db }, user, id))))
      .filter((x): x is Scoresheet => !!x)
      .sort((a, b) => `${a.date} ${a.starts}`.localeCompare(`${b.date} ${b.starts}`));
    if (!sheets.length)
      return <p className="p-6 text-sm">These scoresheets are for the organization&apos;s Directors, the teams&apos; Head Coaches and its officials group.</p>;
    return (
      <div className="scoresheets bg-zinc-100 text-black print:bg-white">
        <style>{PRINT_CSS}</style>
        <FitOnePage />
        <div className="mx-auto flex max-w-[8.5in] flex-wrap items-center justify-between gap-3 px-4 py-4 print:hidden">
          <div>
            <p className="font-semibold">
              {sheets[0].gym} · {longDate(sheets[0].date)}
            </p>
            <p className="text-sm text-zinc-600">
              {sheets.length} scrimmage{sheets.length === 1 ? "" : "s"}, one page each
            </p>
          </div>
          <PrintButton count={sheets.length} />
        </div>
        {sheets.map((x, i) => (
          <Sheet key={x.id} s={x} n={i + 1} />
        ))}
      </div>
    );
  }
  // One scrimmage's sheet (🖨 on a program's scrimmage), branded with its organization.
  if (typeof sp.scrimmage === "string") {
    const sheet = await scrimmageScoresheet({ pool: db }, user, sp.scrimmage);
    if (!sheet)
      return <p className="p-6 text-sm">This scoresheet is for the organization&apos;s Directors, the teams&apos; Head Coaches and its officials group.</p>;
    return (
      <div className="scoresheets bg-zinc-100 text-black print:bg-white">
        <style>{PRINT_CSS}</style>
        <FitOnePage />
        <div className="mx-auto flex max-w-[8.5in] items-center justify-between gap-3 px-4 py-4 print:hidden">
          <p className="font-semibold">
            {sheet.home?.name ?? "TBD"} vs {sheet.away?.name ?? "TBD"} · {longDate(sheet.date)}
          </p>
          <PrintButton count={1} />
        </div>
        <Sheet s={sheet} n={0} />
      </div>
    );
  }
  const data = await gymScoresheets({ pool: db }, user, sp.day, sp.gym);
  if (!data)
    return <p className="p-6 text-sm">Scoresheets are for the Scheduler, and for the gym&apos;s own Admins and Directors of Events.</p>;
  return (
    <div className="scoresheets bg-zinc-100 text-black print:bg-white">
      <style>{PRINT_CSS}</style>
        <FitOnePage />
      <div className="mx-auto flex max-w-[8.5in] flex-wrap items-center justify-between gap-3 px-4 py-4 print:hidden">
        <div>
          <p className="font-semibold">
            {data.gym} · {longDate(data.date)}
          </p>
          <p className="text-sm text-zinc-600">
            {data.host} · {data.sheets.length} game{data.sheets.length === 1 ? "" : "s"}, one page each
          </p>
        </div>
        {data.sheets.length > 0 && <PrintButton count={data.sheets.length} />}
      </div>
      {!data.sheets.length && <p className="px-4 pb-6 text-sm print:hidden">No games are placed at this gym that day yet.</p>}
      {data.sheets.map((s, i) => (
        <Sheet key={s.id} s={s} n={i + 1} />
      ))}
    </div>
  );
}

function Sheet({ s, n }: { s: Scoresheet; n: number | null }) {
  const blank = n === null;
  return (
    <section className="sheet mx-auto mb-6 w-full max-w-[8.5in] overflow-x-auto bg-white p-[0.35in] text-[11px] leading-tight shadow print:mb-0 print:max-w-none print:overflow-visible print:p-0 print:shadow-none">
      <div className="sheet-inner">
      <header className="mb-2 flex items-start justify-between gap-4 border-b-2 border-black pb-1.5">
        <div className="flex items-center gap-3">
          {s.brand?.logo && (
            // eslint-disable-next-line @next/next/no-img-element -- the organization's logo, printed
            <img src={s.brand.logo} alt="" className="size-12 object-contain" />
          )}
          <div>
          {s.brand && <p className="text-[13px] font-bold">{s.brand.name}</p>}
          <p className="text-lg font-bold">{s.brand ? "Scrimmage Scoresheet" : "Official Scoresheet"}</p>
          <p className="text-[12px]">
            {blank ? (
              <>
                League <Line w="w-40" /> Division <Line w="w-28" />
              </>
            ) : (
              `${s.league} · ${s.division}`
            )}
          </p>
          </div>
        </div>
        <div className="text-right text-[12px]">
          <p className="font-semibold">
            {blank ? (
              <>
                Date <Line w="w-28" /> Time <Line w="w-16" />
              </>
            ) : (
              `${longDate(s.date)} · ${clock(s.starts)}`
            )}
          </p>
          <p className={blank ? "mt-1.5" : ""}>
            {blank ? (
              <>
                Gym <Line w="w-32" /> Court <Line w="w-14" />
              </>
            ) : (
              [s.gym, s.court, n ? `Game ${n}` : ""].filter(Boolean).join(" · ")
            )}
          </p>
          {s.address && <p className="text-[10px]">{s.address}</p>}
        </div>
      </header>
      <ScoreByPeriod home={s.home} away={s.away} />
      {(() => {
        const f = fitRows(s.home?.players.length ?? 0, s.away?.players.length ?? 0);
        return (
          <>
            <TeamBlock side="Home" team={s.home} blank={blank} rows={f.home} px={f.px} out={(s.suspended ?? []).filter((x) => x.side === "home")} />
            <TeamBlock side="Away" team={s.away} blank={blank} rows={f.away} px={f.px} out={(s.suspended ?? []).filter((x) => x.side === "away")} />
          </>
        );
      })()}
      {/* The game's assigned referees printed on their lines (when it has them), then the table crew. */}
      <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3">
        {[
          ["Referee", s.officials[0] ?? null],
          ["Referee", s.officials[1] ?? null],
          ["Scorekeeper", null],
          ["Timekeeper", null],
        ].map(([r, name], i) => (
          <p key={i} className="flex items-end gap-2">
            <span className="shrink-0">{r}:</span>
            {name && <span className="shrink-0 font-semibold">{name}</span>}
            <span className="flex-1 border-b border-black" />
          </p>
        ))}
      </div>
      </div>
    </section>
  );
}

// At the top: the score by period, with the winner and final score beside it.
// REC or COMP before a team's name (Earl, Dec 6): REC black text in a black outlined box; COMP white text on a black box.
function Level({ level }: { level?: "REC" | "COMP" | null }) {
  if (!level) return null;
  return (
    <span
      className={`mr-1.5 inline-block border border-black px-1 align-middle text-[10px] font-bold leading-tight tracking-wide ${level === "COMP" ? "bg-black text-white" : "bg-white text-black"}`}
    >
      {level}
    </span>
  );
}
const TeamName = ({ team, fallback }: { team: SheetTeam | null; fallback: string }) => (
  <>
    <Level level={team?.level} />
    {team?.name ?? fallback}
  </>
);

function ScoreByPeriod({ home, away }: { home: SheetTeam | null; away: SheetTeam | null }) {
  return (
    <div className="mb-2 grid grid-cols-[1fr_11rem] gap-3">
      <table>
        <thead>
          <tr className="bg-zinc-100">
            <th className="px-1 py-0.5 text-left">Score by period</th>
            {["1", "2", "3", "4", "OT", "Final"].map((p) => (
              <th key={p} className="w-20 py-0.5">
                {p}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[home, away].map((t, i) => (
            <tr key={i} className="h-5">
              <td className="px-1">
                <TeamName team={t} fallback={i ? "Away" : "Home"} />
              </td>
              {[0, 1, 2, 3, 4, 5].map((c) => (
                <td key={c} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="space-y-2.5 pt-1">
        <p className="flex items-end gap-2">
          Winner: <span className="flex-1 border-b border-black" />
        </p>
        <p>
          Final score: <span className="inline-block w-12 border-b border-black" /> to <span className="inline-block w-12 border-b border-black" />
        </p>
      </div>
    </div>
  );
}

// Always one page (Earl, Nov 30): both teams' tables share FIT roster lines. Every player gets a line, the blank lines
// left over are split between the two teams; rosters longer than that together make the lines (and their text) shorter.
const FIT = 30;
const ROW_PX = 16;
const fitRows = (home: number, away: number) => {
  const extra = Math.max(0, FIT - home - away);
  return { home: home + Math.ceil(extra / 2), away: away + Math.floor(extra / 2), px: Math.floor((ROW_PX * FIT) / Math.max(FIT, home + away)) };
};
// out: its players or coaches suspended for this game (by name, with the rule), and a suspended player's row marked.
const bare = (n: string) => n.replace(/^#\S+\s+/, "").trim().toLowerCase();
function TeamBlock({
  side,
  team,
  blank = false,
  rows,
  px,
  out = [],
}: {
  side: "Home" | "Away";
  team: SheetTeam | null;
  blank?: boolean;
  rows: number;
  px: number;
  out?: SheetSuspension[];
}) {
  const players = team?.players ?? [];
  const sitting = new Set(out.filter((x) => x.who === "player").map((x) => bare(x.name)));
  const small = px < ROW_PX ? { fontSize: Math.max(7, px - 4), lineHeight: 1 } : {};
  return (
    <div className="mb-2">
      <p className="mb-0.5 text-[13px] font-bold">
        {side}: {team ? <TeamName team={team} fallback="TBD" /> : blank ? <Line w="w-56" /> : "TBD"}
      </p>
      {out.map((x, i) => (
        <p key={i} className="mb-0.5 border-2 border-black px-1 py-0.5 text-[11px] font-bold">
          ⛔ {x.line}
        </p>
      ))}
      {ineligibleLine(team) && <p className="mb-0.5 border-2 border-black px-1 py-0.5 text-[11px] font-bold">⛔ {ineligibleLine(team)}</p>}
      <RunningScore />
      <table>
        <thead>
          <tr className="bg-zinc-100">
            <th className="w-8 py-0.5">#</th>
            <th className="px-1 py-0.5 text-left">Player</th>
            <th className="w-[86px] py-0.5" colSpan={5}>
              Fouls
            </th>
            {["1", "2", "3", "4", "OT"].map((q) => (
              <th key={q} className="w-[72px] py-0.5">
                {q}
              </th>
            ))}
            <th className="w-11 py-0.5">Pts</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, i) => {
            const p = players[i];
            return (
              <tr key={i} style={{ height: px, ...small }}>
                <td className="text-center font-semibold">{p?.jersey ?? ""}</td>
                <td className="px-1">
                  {p?.name ?? ""}
                  {p && sitting.has(bare(p.name)) && <span className="ml-1 font-bold">⛔ SUSPENDED</span>}
                  {p?.ineligible && <span className="ml-1 font-bold">⛔ INELIGIBLE</span>}
                </td>
                {[1, 2, 3, 4, 5].map((f) => (
                  <td key={f} className="w-[17px] text-center text-[8px] text-zinc-400">
                    {f}
                  </td>
                ))}
                {[0, 1, 2, 3, 4, 5].map((c) => (
                  <td key={c} />
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1">
        <Boxes label="Timeouts" n={2} />
        <span className="font-semibold">Team fouls:</span>
        {/* 5 per period. */}
        {[1, 2, 3, 4].map((p) => (
          <Boxes key={p} label={`P${p}`} n={5} />
        ))}
      </div>
    </div>
  );
}

function Boxes({ label, n }: { label: string; n: number }) {
  return (
    <span className="flex items-center gap-1">
      <span>{label}</span>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="inline-flex size-3.5 items-center justify-center border border-black text-[7px] text-zinc-400">
          {i + 1}
        </span>
      ))}
    </span>
  );
}

// Running score (above each team's roster): cross off each point as it's scored (write the player's number beside it), 1–100.
function RunningScore() {
  return (
    <div className="mb-1 flex items-stretch gap-1">
      <span className="w-14 shrink-0 pt-0.5 text-[10px] font-semibold">Running score</span>
      <div className="grid flex-1 grid-cols-[repeat(25,minmax(0,1fr))] border-t border-l border-black">
        {Array.from({ length: 100 }, (_, i) => (
          <span key={i} className="h-3.5 border-r border-b border-black text-center text-[7px] leading-[14px] text-zinc-500">
            {i + 1}
          </span>
        ))}
      </div>
    </div>
  );
}
