// Pictures for the Job Aids (lib/job-aids): what a coach or a hosting site will see, drawn with the same look as the real
// screens (app/checkin/CoachCheckin.tsx, app/WeekGamesPopup.tsx, app/GameDaysCard.tsx, app/checkin/GateCheckin.tsx,
// app/scores/ScoresList.tsx, the scoresheet print page) and sample data. Nothing here does anything.
import type { ShotKey } from "@/lib/job-aids";

const GAME = { time: "9:00 AM", home: "4G Thunder Epps", away: "5G EHYA Horne", gym: "East Hamilton High School · Main" };

function Frame({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <figure className="my-2 max-w-sm" role="img" aria-label={label}>
      <div className="pointer-events-none rounded-2xl bg-zinc-100 p-2 ring-1 ring-zinc-950/10 select-none dark:bg-zinc-800 dark:ring-white/10" aria-hidden>
        {children}
      </div>
      <figcaption className="mt-1 text-xs text-zinc-500">{label}</figcaption>
    </figure>
  );
}

function GameLine({ status }: { status: "none" | "in" }) {
  return (
    <div className="mt-3 flex items-start justify-between gap-2 text-sm">
      <span className="min-w-0">
        <span className="font-semibold">{GAME.time}</span> {GAME.home} vs {GAME.away}
        <span className="block text-xs text-zinc-500">{GAME.gym} · Head Coach</span>
      </span>
      {status === "in" ? (
        <span className="shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-400">✓ In 8:41 AM</span>
      ) : (
        <span className="shrink-0 text-xs text-zinc-500">Not checked in</span>
      )}
    </div>
  );
}

function CardHead({ button }: { button: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-base font-semibold">🏀 Game day check-in</p>
        <p className="text-xs text-zinc-600 dark:text-zinc-300">1 game today</p>
      </div>
      {button && <span className="shrink-0 rounded-full bg-emerald-600 px-5 py-2.5 text-base font-bold text-white shadow-sm">Check in</span>}
    </div>
  );
}

const pill = "rounded-full bg-white px-3 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 dark:bg-zinc-900 dark:text-blue-400";
const card = "rounded-2xl bg-white p-3 ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10";
const chk = (c: string) => <span className={`ml-1 inline-flex size-4 items-center justify-center rounded-full text-[10px] font-bold ${c}`}>✓</span>;
const green = "bg-emerald-600 text-white";

// The gate's list: who's waiting, with their code and the ✓.
function GateRow({ n, name, line, code }: { n: number; name: string; line: string; code: string }) {
  return (
    <li className="flex items-center gap-2 py-2">
      <span className="w-4 shrink-0 text-right text-xs text-zinc-400">{n}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{name}</span>
        <span className="block truncate text-xs text-zinc-500">{line}</span>
        <span className="block text-[11px] text-zinc-400">Arrived 8:4{n} AM</span>
      </span>
      <span className="shrink-0 rounded-lg bg-zinc-100 px-2 py-1 font-mono text-lg font-bold tracking-widest dark:bg-white/10">{code}</span>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full text-lg font-bold text-emerald-700 ring-2 ring-emerald-500 dark:text-emerald-300">✓</span>
    </li>
  );
}

const SHOTS: Record<ShotKey, { label: string; body: React.ReactNode }> = {
  "host-gameday": {
    label: "Home → Game Days, a date opened: print buttons on top, then At our gyms.",
    body: (
      <div className={`${card} space-y-2`}>
        <p className="flex items-center justify-between text-sm font-semibold">
          Sat, Dec 5 <span className="text-xs font-normal text-zinc-500">25 at our gyms</span>
        </p>
        <span className="flex flex-wrap gap-1.5">
          <span className={pill}>🖨 By facility</span>
          <span className={pill}>🖨 By division</span>
        </span>
        <div className="rounded-xl ring-1 ring-zinc-950/10 dark:ring-white/10">
          <p className="px-3 py-1.5 text-sm font-semibold">At our gyms (25)</p>
          <div className="space-y-1 px-2 pb-2 text-sm">
            <p className="rounded-lg bg-blue-50 px-2 py-1 dark:bg-blue-500/10">
              <span className="mr-2 font-medium">9:00 AM</span>5G EHYA Horne{chk(green)} <span className="text-zinc-500">at</span> 4G Thunder Epps{chk("bg-amber-400 text-zinc-950")}
              <span className="block text-xs text-zinc-500">4th Girls REC · East Hamilton High School, Aux</span>
            </p>
          </div>
        </div>
      </div>
    ),
  },
  "scoresheets-row": {
    label: "From the Friday before: the yellow Scoresheets row. Tap your gym.",
    body: (
      <div className={`${card} space-y-2`}>
        <p className="text-sm font-semibold">Sat, Dec 5</p>
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm dark:bg-amber-500/10">
          <span className="font-semibold">Scoresheets:</span>
          <span className={pill}>🖨 East Hamilton High School (25)</span>
        </div>
      </div>
    ),
  },
  "scoresheet-page": {
    label: "A scoresheet: filled in for that game, one page each. Tap Print.",
    body: (
      <div className="space-y-2">
        <div className="flex justify-end">
          <span className="rounded-full bg-thunder-blue px-4 py-1.5 text-xs font-semibold text-white">Print</span>
        </div>
        <div className="space-y-2 rounded bg-white p-3 text-[10px] leading-tight text-zinc-900 shadow ring-1 ring-zinc-300">
          <p className="text-center text-xs font-bold">Scenic City Winter League · Scoresheet</p>
          <p className="text-center">5th Boys COMP · Sat, Dec 5 · 9:55 AM · Christian Heritage School, Main · Game 2</p>
          <div className="grid grid-cols-7 border border-zinc-400 text-center">
            {["", "1", "2", "3", "4", "OT", "Final"].map((h) => (
              <span key={h} className="border-r border-zinc-300 font-semibold last:border-r-0">
                {h}
              </span>
            ))}
            {["Home", "", "", "", "", "", ""].map((h, i) => (
              <span key={`h${i}`} className="border-t border-r border-zinc-300 last:border-r-0">
                {h || " "}
              </span>
            ))}
            {["Away", "", "", "", "", "", ""].map((h, i) => (
              <span key={`a${i}`} className="border-t border-r border-zinc-300 last:border-r-0">
                {h || " "}
              </span>
            ))}
          </div>
          {[
            ["Home · 5B Lions Reed", ["3 Sam Carter", "7 Leo Hayes", "12 Max Ortiz"]],
            ["Away · 5B Smoke Allen", ["2 Eli Brooks", "11 Cam Hill", "14 Noah Price"]],
          ].map(([t, ps]) => (
            <div key={t as string}>
              <p className="font-semibold">{t as string}</p>
              {(ps as string[]).map((x) => (
                <p key={x} className="flex justify-between border-b border-zinc-200">
                  <span>{x}</span>
                  <span className="tracking-widest text-zinc-400">□□□□□</span>
                </p>
              ))}
            </div>
          ))}
          <p className="text-zinc-500">Referee ______ Referee ______ Scorekeeper ______</p>
        </div>
      </div>
    ),
  },
  "gate-list": {
    label: "Coaches check-in on Home: the coaches waiting, in the order they arrived, each with their code.",
    body: (
      <div className={card}>
        <p className="text-base font-semibold">Coaches check-in</p>
        <p className="mt-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">Waiting (2) · in order of arrival</p>
        <ol className="divide-y divide-zinc-100 dark:divide-white/5">
          <GateRow n={1} name="Chris Allen" line="Head Coach · 5B Smoke Allen · 9:55 AM · Christian Heritage School · Main" code="4827" />
          <GateRow n={2} name="Dan Moss" line="Asst Coach · 5B Smoke Allen · 9:55 AM · Christian Heritage School · Main" code="1593" />
        </ol>
      </div>
    ),
  },
  "gate-handed": {
    label: "Codes matched and ✓ tapped: give that coach their armband.",
    body: (
      <div className={`${card} space-y-2`}>
        <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">
          ✓ Chris Allen checked in: give them their armband.
        </p>
        <p className="rounded-xl bg-zinc-50 px-3 py-2 text-sm font-semibold text-emerald-700 ring-1 ring-zinc-950/10 dark:bg-white/5 dark:text-emerald-400">✓ Checked in (1)</p>
      </div>
    ),
  },
  "scores-enter": {
    label: "Home → Scores: type the Away and Home scores (or check Forfeit), then Save beside the time.",
    body: (
      <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p className="flex items-center justify-between px-3 py-2 text-sm font-semibold">
          <span>
            Sat, Dec 5 <span className="font-normal text-zinc-500">· today</span>
          </span>
          <span className="text-xs font-medium text-amber-700 dark:text-amber-300">3 to enter</span>
        </p>
        <div className="space-y-2 border-t border-zinc-100 px-3 py-2.5 text-sm dark:border-white/5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-zinc-500">9:55 AM · 5th Boys COMP · Christian Heritage School, Main</p>
            <span className="rounded-full bg-thunder-blue px-4 py-1.5 text-sm font-semibold text-white">Save</span>
          </div>
          <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-1.5">
            {([
              ["Away", "5B Smoke Allen", "32"],
              ["Home", "5B Lions Reed", "28"],
            ] as const).map(([side, name, pts]) => (
              <div key={side} className="contents">
                <span>
                  <span className="text-xs text-zinc-500">{side} · </span>
                  {name}
                </span>
                <span className="flex items-center gap-1 text-xs text-zinc-600 dark:text-zinc-300">
                  <span className="inline-block size-4 rounded border border-zinc-400" /> Forfeit
                </span>
                <span className="w-14 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-center dark:border-white/15 dark:bg-zinc-900">{pts}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
  },
  "scores-saved": {
    label: "Saved: the final, and who entered it. Tap it to change.",
    body: (
      <div className={`${card} text-sm`}>
        <p className="text-xs text-zinc-500">9:55 AM · 5th Boys COMP · Christian Heritage School, Main</p>
        <p className="mt-1 flex items-center justify-between gap-2">
          <span>
            <span className="font-medium">5B Smoke Allen</span> 32 <span className="text-zinc-500">at</span> <span className="font-medium">5B Lions Reed</span> 28
            <span className="block text-xs text-zinc-400">Final · entered by Pat Lee</span>
          </span>
          <span className="text-xs font-medium text-thunder-blue">Change</span>
        </p>
      </div>
    ),
  },
  "checkin-card": {
    label: "The Game day check-in card at the top of the app on Game Day.",
    body: (
      <section className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-300 dark:bg-amber-500/10 dark:ring-amber-400/30">
        <CardHead button />
        <GameLine status="none" />
      </section>
    ),
  },
  "checkin-code": {
    label: "After you tap Check in: your code and its countdown. Show it at the gate.",
    body: (
      <section className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-300 dark:bg-amber-500/10 dark:ring-amber-400/30">
        <CardHead button={false} />
        <div className="mt-3 rounded-xl bg-white p-3 text-center ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
          <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Show this code at the gate</p>
          <p className="my-1 font-mono text-5xl font-bold tracking-[0.3em] tabular-nums">4827</p>
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Get your coach&apos;s armband at the gate.</p>
          <p className="mt-1 text-xs text-zinc-500">Good for 52 seconds. Not checked in by then? Tap Check in again.</p>
        </div>
        <GameLine status="none" />
      </section>
    ),
  },
  "checkin-done": {
    label: "Checked in: the card shrinks to this green line for the rest of the day.",
    body: (
      <div className="rounded-xl bg-emerald-50 px-3 py-2 text-sm ring-1 ring-emerald-300 dark:bg-emerald-500/10 dark:ring-emerald-400/30">
        <span className="font-semibold text-emerald-800 dark:text-emerald-300">✓ Checked in for today · wear your armband</span>
      </div>
    ),
  },
  "week-confirm": {
    label: "Your games this week: check them, then tap the green check.",
    body: (
      <div className="rounded-2xl bg-white p-4 ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p className="text-base font-semibold">🏀 Your games this week</p>
        <p className="mt-2 text-sm font-semibold text-zinc-600 dark:text-zinc-300">Sat 12/5</p>
        <div className="mt-1 rounded-xl bg-zinc-50 p-3 text-sm ring-1 ring-zinc-950/5 dark:bg-zinc-800">
          <p className="font-semibold">{GAME.time}</p>
          <p>
            <span className="font-medium">{GAME.home}</span> vs {GAME.away} <span className="text-zinc-500">· Home</span>
          </p>
          <p className="text-xs text-zinc-500">{GAME.gym}</p>
        </div>
        <div className="mt-3 flex flex-col items-center gap-1">
          <span className="flex size-12 items-center justify-center rounded-full bg-emerald-500 text-2xl font-bold text-white ring-4 ring-emerald-200">✓</span>
          <span className="text-xs text-zinc-500">I&apos;ve seen my games</span>
        </div>
      </div>
    ),
  },
  "week-changed": {
    label: "A game that changed is outlined in amber and marked Changed.",
    body: (
      <div className="rounded-2xl bg-white p-4 ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p className="text-sm font-semibold text-zinc-600 dark:text-zinc-300">Sat 12/5</p>
        <div className="mt-1 rounded-xl bg-amber-50 p-3 text-sm ring-1 ring-amber-300 dark:bg-amber-950/40 dark:ring-amber-700">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-semibold">10:50 AM</span>
            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">Changed</span>
          </div>
          <p>
            <span className="font-medium">{GAME.home}</span> vs {GAME.away} <span className="text-zinc-500">· Home</span>
          </p>
          <p className="text-xs text-zinc-500">{GAME.gym}</p>
        </div>
      </div>
    ),
  },
  "confirm-checks": {
    label: "Green: confirmed. Yellow from Thursday morning, red from Friday morning while not.",
    body: (
      <div className="space-y-1 rounded-xl bg-white p-3 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        {(
          [
            ["9:00 AM", "5G EHYA Horne", "bg-emerald-600 text-white", "4G Thunder Epps", "bg-amber-400 text-zinc-950"],
            ["10:50 AM", "5G Valor Smith", "bg-red-600 text-white", "5G Thunder Norman", "bg-emerald-600 text-white"],
          ] as const
        ).map(([t, a, ac, h, hc]) => (
          <p key={t} className="flex flex-wrap items-center gap-x-1">
            <span className="w-16 font-medium">{t}</span>
            {a}
            <span className={`inline-flex size-4 items-center justify-center rounded-full text-[10px] font-bold ${ac}`}>✓</span>
            <span className="text-zinc-500">at</span> {h}
            <span className={`inline-flex size-4 items-center justify-center rounded-full text-[10px] font-bold ${hc}`}>✓</span>
          </p>
        ))}
      </div>
    ),
  },
};

export default function JobAidShot({ shot }: { shot: ShotKey }) {
  const s = SHOTS[shot];
  return <Frame label={s.label}>{s.body}</Frame>;
}
