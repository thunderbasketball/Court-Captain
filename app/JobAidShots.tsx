// Pictures for the Job Aids (lib/job-aids): what a coach or a hosting site will see, drawn with the same look as the real
// screens (app/checkin/CoachCheckin.tsx, app/WeekGamesPopup.tsx, app/GameDaysCard.tsx, app/checkin/GateCheckin.tsx,
// app/scores/ScoresList.tsx, the scoresheet print page) and sample data. Nothing here does anything.
import type { ShotKey } from "@/lib/job-aids";

const GAME = { time: "9:00 AM", home: "4G Thunder Epps", away: "5G EHYA Horne", gym: "East Hamilton High School · Main" };
// Made-up sample names for the newer pictures.
const X = { time: "9:00 AM", home: "5B Hawks Lane", away: "5B Rockets Ford", gym: "Riverside Rec Center, Main", gymName: "Riverside Rec Center" };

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
    label: "From the Friday before: the Scoresheets card at the top of Home. Tap your gym.",
    body: (
      <div className={`${card} space-y-2`}>
        <p className="flex justify-between text-sm font-semibold">
          Scoresheets <span className="font-normal text-zinc-500">25 games</span>
        </p>
        <p className="text-xs text-zinc-500">Saturday, Dec 5: print a scoresheet for every game at your gyms.</p>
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
  "scores-locked": {
    label: "Before 45 minutes: grayed out with the time scores open. Forfeit can be checked any time.",
    body: (
      <div className="space-y-2 rounded-2xl bg-zinc-50 p-3 text-sm opacity-70 ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-zinc-500">{X.time} · 5th Boys REC · {X.gym}</p>
          <span className="rounded-full bg-thunder-blue px-4 py-1.5 text-sm font-semibold text-white opacity-40">Save</span>
        </div>
        <p className="text-xs text-zinc-500">Scores open at 9:45 AM (45 minutes after the start). A forfeit can be checked any time.</p>
        {([
          ["Away", X.away],
          ["Home", X.home],
        ] as const).map(([side, name]) => (
          <div key={side} className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate">
              <span className="text-xs text-zinc-500">{side} · </span>
              {name}
            </span>
            <span className="flex items-center gap-1 text-xs">
              <span className="inline-block size-4 rounded border border-zinc-400" /> Forfeit
            </span>
            <span className="h-8 w-14 rounded-lg border border-zinc-300 bg-zinc-100 dark:border-white/15 dark:bg-white/5" />
          </div>
        ))}
      </div>
    ),
  },
  "rate-officials": {
    label: "Tap 1 (worst) to 5 (best) for each game, then Save ratings.",
    body: (
      <div className="rounded-2xl bg-white p-4 ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p className="text-base font-semibold">🦓 Rate the officiating</p>
        <p className="text-xs text-zinc-500">How was the officiating in this game? 1 is the worst, 5 the best.</p>
        <div className="mt-2 rounded-xl bg-zinc-50 p-3 text-sm ring-1 ring-zinc-950/5 dark:bg-zinc-800 dark:ring-white/10">
          <p className="text-xs text-zinc-500">Sat, Dec 5 · {X.time} · {X.gymName}</p>
          <p className="font-medium">
            {X.home} vs {X.away}
          </p>
          <div className="mt-2 grid grid-cols-5 gap-1">
            {["Worst", "Poor", "OK", "Good", "Best"].map((w, i) => (
              <span key={w} className={`rounded-lg py-1 text-center ring-1 ${i === 3 ? "bg-thunder-blue text-white ring-thunder-blue" : "bg-white ring-zinc-300 dark:bg-zinc-900 dark:ring-white/15"}`}>
                <span className="block font-semibold">{i + 1}</span>
                <span className={`block text-[9px] ${i === 3 ? "text-white/80" : "text-zinc-500"}`}>{w}</span>
              </span>
            ))}
          </div>
        </div>
        <span className="mt-3 block rounded-full bg-thunder-blue py-1.5 text-center text-sm font-semibold text-white">Save ratings</span>
      </div>
    ),
  },
  "officials-card": {
    label: "Home → Officials (under Scores): each official, how to reach them, their games and what you owe.",
    body: (
      <div className="space-y-2 rounded-2xl bg-white p-3 ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p className="flex justify-between text-sm font-semibold">
          Officials <span className="font-normal text-zinc-500">2 · $110 owed</span>
        </p>
        {(
          [
            ["Casey Hale", "Certified", "(423) 555-0141", "$60", [["9:00 AM", "✓", ""], ["9:55 AM", "", ""]]],
            ["Jordan Pike", "Student", "(423) 555-0187", "$50", [["9:00 AM", "", ""], ["9:55 AM", "", "no"]]],
          ] as const
        ).map(([n, lvl, cell, owed, games]) => (
          <div key={n} className="rounded-lg bg-zinc-50 p-2 text-sm ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
            <div className="flex items-baseline justify-between">
              <span className="font-semibold">
                {n} <span className="text-xs font-normal text-zinc-500">· {lvl}</span>
              </span>
              <span className="text-right font-semibold text-emerald-700 dark:text-emerald-400">
                {owed}
                <span className="block text-[10px] font-normal text-zinc-500">owed</span>
              </span>
            </div>
            <p className="text-xs text-thunder-blue">{cell}</p>
            {games.map(([t, ok, no]) => (
              <p key={t} className={`text-xs ${no ? "text-red-600 line-through" : ""}`}>
                {t} · {X.away} at {X.home} {ok && <span className="text-emerald-700">✓</span>} {no && <span>(can&apos;t make it)</span>}
              </p>
            ))}
          </div>
        ))}
      </div>
    ),
  },
  "pay-editor": {
    label: "The League's gear → Officials → 💵 Officials' pay: a rate per game for each Level.",
    body: (
      <div className="space-y-2 rounded-2xl bg-white p-3 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p className="text-xs text-zinc-500">Pay per game for each Level. The hosting site pays. Recruits don&apos;t officiate.</p>
        {(
          [
            ["Certified", "30"],
            ["Experienced", "25"],
            ["Student", "20"],
          ] as const
        ).map(([l, v]) => (
          <p key={l} className="flex items-center justify-between">
            <span className="font-medium">{l}</span>
            <span className="flex items-center gap-1">
              $<span className="w-16 rounded-lg border border-zinc-300 px-2 py-1 text-right dark:border-white/15">{v}</span>
              <span className="text-xs text-zinc-500">/ game</span>
            </span>
          </p>
        ))}
        <span className="block rounded-full bg-scenic-navy py-1.5 text-center font-semibold text-white">Save pay</span>
      </div>
    ),
  },
  "grid-conflicts": {
    label: "Tap any game (published too): the Conflicts box lists everything about it.",
    body: (
      <div className="rounded-lg bg-white p-2 text-xs shadow-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p className="flex justify-between font-semibold">
          <span>
            Conflicts: {X.home} vs {X.away} · 10:50 AM · Published
          </span>
          <span className="text-red-700">1 to fix</span>
        </p>
        {(
          [
            ["bg-red-600", "text-red-700", "Same coach at the same time: 10:50 AM, 6B Hawks Lane vs 6B Comets Ray (Northside Gym)"],
            ["bg-yellow-500", "text-yellow-800", "Same team, one game's break at another gym: 1:35 PM"],
            ["bg-zinc-400", "text-zinc-500", "Same team, no conflict: 3:25 PM, 5B Hawks Lane vs 5B Jets Moss (Riverside Rec Center)"],
          ] as const
        ).map(([dot, tone, t]) => (
          <p key={t} className={`mt-0.5 flex items-start gap-1.5 ${tone}`}>
            <span className={`mt-1 size-2 shrink-0 rounded-full ${dot}`} />
            {t}
          </p>
        ))}
      </div>
    ),
  },
  "no-home-gym": {
    label: "Each gym's card: No home gym games suggested for it, then every other one still to place.",
    body: (
      <div className="rounded-lg bg-amber-50/50 p-2 text-xs ring-1 ring-zinc-950/10 dark:bg-amber-500/5 dark:ring-white/10">
        <p className="flex justify-between text-sm font-semibold">
          Home games: Riverside Rec <span className="text-xs font-normal text-zinc-500">1 to place</span>
        </p>
        <p className="mt-1.5 font-semibold">No home gym: suggested here (1)</p>
        <p className="mt-1 rounded-md bg-sky-50 px-2 py-1 ring-1 ring-sky-300 dark:bg-sky-500/15">5B Jets Moss vs 5B Rockets Ford</p>
        <p className="px-1 text-[10px] text-zinc-500">A coach or team of this game plays here too</p>
        <p className="mt-1.5 font-semibold">› No home gym: not suggested here (2)</p>
        <p className="mt-1 rounded-md bg-pink-50 px-2 py-1 ring-1 ring-pink-300 dark:bg-pink-500/15">4G Stars Hale vs 4G Flash Dunn</p>
        <p className="px-1 text-[10px] text-zinc-500">Suggested at Northside Gym</p>
      </div>
    ),
  },
  "reftown-preview": {
    label: "⬇ RefTown: a preview first. Questions are flagged; ✕ takes a row out of the file.",
    body: (
      <div className="rounded-2xl bg-white p-3 text-[11px] ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p className="text-sm font-semibold">RefTown export · Sat, Dec 5</p>
        <div className="mt-1 grid grid-cols-[1.2rem_3.5rem_1fr_2.5rem] gap-x-1 gap-y-0.5">
          {(
            [
              ["9:00 AM", "Riverside Rec · Main", "2", ""],
              ["9:55 AM", "Northside Gym · Main", "1", "1st Grade: 1-person"],
              ["10:50 AM", "Riverside Rec · Main", "2", "TBD opponent"],
            ] as const
          ).map(([t, g, crew, q]) => (
            <div key={t} className={`contents ${q.startsWith("TBD") ? "text-amber-800" : ""}`}>
              <span className="text-red-600">✕</span>
              <span>{t}</span>
              <span>
                {g}
                {q && <span className="block text-[10px] text-amber-700">⚠ {q}</span>}
              </span>
              <span>{crew}-person</span>
            </div>
          ))}
        </div>
        <span className="mt-2 block rounded-full bg-scenic-navy py-1 text-center text-xs font-semibold text-white">⬇ Download .xlsx</span>
      </div>
    ),
  },
  "metrics-drill": {
    label: "Tap the tile, then an organization, then a team: who did it (✓ with when) and who hasn't.",
    body: (
      <div className="rounded-xl bg-white p-3 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p>
          <span className="text-xl font-semibold text-amber-600">56%</span> of coaches confirmed their week&apos;s games
        </p>
        <p className="mt-2 font-medium">› Riverside Rec <span className="float-right text-amber-600">50% (2 of 4)</span></p>
        <div className="ml-3 border-l-2 border-zinc-100 pl-2 dark:border-white/10">
          <p className="mt-1">› 5B Hawks Lane <span className="float-right text-amber-600">50% (1 of 2)</span></p>
          <p className="ml-3 flex justify-between text-xs">
            <span>
              <span className="text-emerald-600">✓</span> Sam Lane
            </span>
            <span className="text-zinc-500">Thu, Dec 3, 6:42 PM</span>
          </p>
          <p className="ml-3 flex justify-between text-xs text-red-600">
            <span>✗ Robin Cole</span>
            <span className="text-zinc-500">Not yet</span>
          </p>
        </div>
      </div>
    ),
  },
  "officials-search": {
    label: "Type part of a name, cell, email or User ID: only the matches show.",
    body: (
      <div className="space-y-2 rounded-2xl bg-white p-3 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p className="flex items-center gap-2">
          <span className="flex-1 rounded-lg border border-zinc-300 px-2 py-1.5 dark:border-white/15">hale</span>
          <span className="text-xs text-zinc-500">2 found</span>
        </p>
        <p className="flex justify-between font-semibold">
          Certified <span className="text-xs font-normal text-zinc-500">1</span>
        </p>
        <p className="flex justify-between rounded-lg bg-zinc-50 px-2 py-1 dark:bg-white/5">
          Casey Hale <span className="text-xs text-zinc-500">Winter</span>
        </p>
        <p className="flex justify-between font-semibold">
          Inactive <span className="text-xs font-normal text-zinc-500">1</span>
        </p>
        <p className="flex justify-between rounded-lg bg-zinc-50 px-2 py-1 opacity-50 dark:bg-white/5">
          Drew Hale <span className="text-xs text-zinc-500">Inactive</span>
        </p>
      </div>
    ),
  },
  "tbd-name": {
    label: "Added with TBD? The first time they open the app, they're asked for it.",
    body: (
      <div className="space-y-2 rounded-2xl bg-white p-4 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
        <p className="text-base font-semibold">What&apos;s your name?</p>
        <p className="text-xs text-zinc-500">You were added without your full name. Please fill it in.</p>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <span className="rounded-lg border border-zinc-300 bg-zinc-100 px-2 py-1.5 dark:border-white/15 dark:bg-white/5">Quinn (Snow)</span>
          <span className="rounded-lg border border-thunder-blue px-2 py-1.5">Carter</span>
        </div>
        <span className="block rounded-full bg-thunder-blue py-1.5 text-center font-semibold text-white">Save</span>
      </div>
    ),
  },
};

export default function JobAidShot({ shot }: { shot: ShotKey }) {
  const s = SHOTS[shot];
  return <Frame label={s.label}>{s.body}</Frame>;
}
