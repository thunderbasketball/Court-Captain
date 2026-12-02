// Pictures for the Job Aids (lib/job-aids): what the coach will see, drawn with the same look as the real screens
// (app/checkin/CoachCheckin.tsx, app/WeekGamesPopup.tsx) and sample data. Nothing here does anything.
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

const SHOTS: Record<ShotKey, { label: string; body: React.ReactNode }> = {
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
