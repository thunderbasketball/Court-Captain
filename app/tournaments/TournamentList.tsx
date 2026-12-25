"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CardPanel } from "@/app/CardIcons";
import { ordinal } from "@/lib/grades";
import { GRADES, LEVELS, creditsLabel, type Tournament, type TournamentInput } from "@/lib/tournament-rules";
import { addTournamentAction, approveTournamentAction, removeTournamentAction, updateTournamentAction } from "./actions";

// The Tournaments card (CourtCredit, Dec 25): the + on its title row opens the add form here; the list is by weekend.
const LEVEL_TINT: Record<string, string> = {
  Local: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300",
  Regional: "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300",
  National: "bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-300",
};
const btn = "rounded-full bg-thunder-blue px-3 py-1 text-xs font-semibold text-white disabled:opacity-50";
const quiet = "px-1 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200";
const field = "w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-white/15 dark:bg-zinc-900";

const day = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
function dates(a: string, b: string) {
  if (a === b) return day(a, { weekday: "short", month: "short", day: "numeric" });
  const sameMonth = a.slice(0, 7) === b.slice(0, 7);
  return `${day(a, { month: "short", day: "numeric" })}–${sameMonth ? day(b, { day: "numeric" }) : day(b, { month: "short", day: "numeric" })}`;
}
// The weekend a tournament belongs to: the Saturday nearest its start.
function weekendOf(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  const shift = [-1, -2, -3, 3, 2, 1, 0][d.getUTCDay()];
  return new Date(d.getTime() + shift * 86_400_000).toISOString().slice(0, 10);
}
// "3rd–8th", or "K, 2nd, 4th" when they skip.
function gradeText(g: string[]) {
  if (!g.length) return "";
  const idx = g.map((x) => GRADES.indexOf(x as never));
  const runs: string[] = [];
  let start = 0;
  for (let i = 1; i <= idx.length; i++) {
    if (i < idx.length && idx[i] === idx[i - 1] + 1) continue;
    runs.push(i - 1 === start ? ordinal(g[start]) : `${ordinal(g[start])}–${ordinal(g[i - 1])}`);
    start = i;
  }
  return runs.join(", ");
}
const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0 })}`;

export default function TournamentList({
  org,
  role,
  list,
  seesWho,
  viewOnly,
  addId,
}: {
  org: string;
  role: "manage" | "suggest";
  list: Tournament[];
  seesWho: boolean;
  viewOnly: boolean;
  addId: string;
}) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const [showPast, setShowPast] = useState(false);
  const waiting = list.filter((t) => t.status === "pending");
  const approved = list.filter((t) => t.status === "approved");
  const past = approved.filter((t) => t.endsOn < today);
  const shown = approved.filter((t) => showPast || t.endsOn >= today);
  const groups = new Map<string, Tournament[]>();
  for (const t of shown) groups.set(weekendOf(t.startsOn), [...(groups.get(weekendOf(t.startsOn)) ?? []), t]);

  return (
    <div className="space-y-3">
      {!viewOnly && (
        <CardPanel id={addId} className="pb-1">
          <div className="rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10">
            <p className="mb-2 text-sm font-semibold">{role === "manage" ? "Add a tournament" : "Suggest a tournament"}</p>
            {role === "suggest" && <p className="mb-2 text-xs text-zinc-500">The organization&apos;s staff approve it before teams can pick it.</p>}
            <TournamentForm org={org} />
          </div>
        </CardPanel>
      )}

      {waiting.length > 0 && (
        <div className="space-y-2 rounded-lg bg-amber-50 p-3 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30">
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            {role === "manage" ? `Waiting for approval (${waiting.length})` : `Your suggestions waiting (${waiting.length})`}
          </p>
          {waiting.map((t) => (
            <Row key={t.id} t={t} org={org} role={role} seesWho={seesWho} viewOnly={viewOnly} past={false} />
          ))}
        </div>
      )}

      {!approved.length && !waiting.length && (
        <p className="text-sm text-zinc-500">
          No tournaments yet. {viewOnly ? "" : role === "manage" ? "Tap + to add one." : "Tap + to suggest one."}
        </p>
      )}

      {[...groups].map(([sat, ts]) => (
        <div key={sat} className="overflow-hidden rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
          <div className="flex items-center justify-between bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white">
            <span>Weekend of {day(sat, { weekday: "short", month: "short", day: "numeric" })}</span>
            <span className="text-white/70">
              {ts.length} event{ts.length === 1 ? "" : "s"}
            </span>
          </div>
          <div className="divide-y divide-zinc-100 dark:divide-white/5">
            {ts.map((t) => (
              <Row key={t.id} t={t} org={org} role={role} seesWho={seesWho} viewOnly={viewOnly} past={t.endsOn < today} />
            ))}
          </div>
        </div>
      ))}

      {past.length > 0 && (
        <button type="button" className={quiet} onClick={() => setShowPast((v) => !v)}>
          {showPast ? "Hide past tournaments" : `Show past tournaments (${past.length})`}
        </button>
      )}
    </div>
  );
}

function Row({ t, org, role, seesWho, viewOnly, past }: { t: Tournament; org: string; role: "manage" | "suggest"; seesWho: boolean; viewOnly: boolean; past: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<{ ok: boolean; message?: string }>) => {
    setBusy(true);
    setError(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) setError(r.message ?? "Please try again.");
    else router.refresh();
  };
  if (editing)
    return (
      <div className="bg-white p-3 dark:bg-transparent">
        <TournamentForm org={org} edit={t} onDone={() => setEditing(false)} />
      </div>
    );
  const canEdit = !viewOnly && role === "manage";
  const canRemove = !viewOnly && (role === "manage" || (t.mine && t.status === "pending"));
  return (
    <div className={`bg-white px-3 py-2 text-sm dark:bg-transparent ${past ? "opacity-60" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold">{t.name}</span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${LEVEL_TINT[t.level]}`}>{t.level}</span>
            {t.link && (
              <a href={t.link} target="_blank" rel="noreferrer" className="text-xs font-medium text-thunder-blue dark:text-blue-400">
                Website ↗
              </a>
            )}
          </p>
          <p className="text-xs text-zinc-600 dark:text-zinc-300">
            {dates(t.startsOn, t.endsOn)} · 📍 {t.location}
          </p>
          <p className="flex flex-wrap gap-1.5 text-xs">
            {t.boysGrades.length > 0 && (
              <span className="rounded bg-blue-50 px-1.5 py-0.5 font-medium text-blue-800 dark:bg-blue-500/15 dark:text-blue-300">Boys {gradeText(t.boysGrades)}</span>
            )}
            {t.girlsGrades.length > 0 && (
              <span className="rounded bg-pink-50 px-1.5 py-0.5 font-medium text-pink-800 dark:bg-pink-500/15 dark:text-pink-300">Girls {gradeText(t.girlsGrades)}</span>
            )}
            <span className="font-semibold">
              {creditsLabel(t.credits)} credit{t.credits === 1 ? "" : "s"}
            </span>
            <span className="text-zinc-500">({money(t.feeCents)})</span>
          </p>
          {(seesWho || t.status === "pending") && (
            <p className="text-[11px] text-zinc-500">
              {t.status === "pending" ? "Suggested" : "Added"} by {t.addedBy}
              {t.approvedBy && t.approvedBy !== t.addedBy ? ` · approved by ${t.approvedBy}` : ""}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {!viewOnly && role === "manage" && t.status === "pending" && (
            <button type="button" disabled={busy} className={btn} onClick={() => act(() => approveTournamentAction(org, t.id))}>
              Approve
            </button>
          )}
          {canEdit && (
            <button type="button" className={quiet} aria-label={`Change ${t.name}`} onClick={() => setEditing(true)}>
              ✎
            </button>
          )}
          {canRemove && (
            <button
              type="button"
              disabled={busy}
              className={quiet}
              aria-label={`Remove ${t.name}`}
              onClick={() => {
                if (confirm(role === "manage" ? `Remove ${t.name} from the list?` : `Take back your suggestion of ${t.name}?`)) act(() => removeTournamentAction(org, t.id));
              }}
            >
              ✕
            </button>
          )}
        </div>
      </div>
      {error && <p className="mt-1 text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}

function GradePicks({ label, tint, value, onChange }: { label: string; tint: string; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold">{label} grades</p>
      <div className="flex flex-wrap gap-1">
        {GRADES.map((g) => {
          const on = value.includes(g);
          return (
            <button
              key={g}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((x) => x !== g) : [...value, g])}
              className={`min-w-8 rounded-full px-2 py-1 text-xs font-semibold ring-1 ${on ? tint : "bg-white text-zinc-600 ring-zinc-300 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-white/15"}`}
            >
              {g}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TournamentForm({ org, edit, onDone }: { org: string; edit?: Tournament; onDone?: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(edit?.name ?? "");
  const [startsOn, setStartsOn] = useState(edit?.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(edit?.endsOn ?? "");
  const [location, setLocation] = useState(edit?.location ?? "");
  const [level, setLevel] = useState<string>(edit?.level ?? "Local");
  const [boys, setBoys] = useState<string[]>(edit?.boysGrades ?? []);
  const [girls, setGirls] = useState<string[]>(edit?.girlsGrades ?? []);
  const [fee, setFee] = useState(edit ? String(edit.feeCents / 100) : "");
  const [link, setLink] = useState(edit?.link ?? "");
  const [similar, setSimilar] = useState<string | null>(null);
  const [different, setDifferent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const onStart = (v: string) => {
    setStartsOn(v);
    setSimilar(null);
    setDifferent(false);
    if (v && (!endsOn || endsOn < v)) setEndsOn(new Date(Date.parse(`${v}T12:00:00Z`) + 2 * 86_400_000).toISOString().slice(0, 10));
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    const input: TournamentInput = { name, startsOn, endsOn, location, level, boysGrades: boys, girlsGrades: girls, fee, link, confirmDifferent: different };
    const r = edit ? await updateTournamentAction(org, edit.id, input) : await addTournamentAction(org, input);
    setBusy(false);
    if (!r.ok) {
      if (r.similar) setSimilar(r.similar);
      setError(r.similar && !different ? null : r.message);
      return;
    }
    router.refresh();
    if (edit) return onDone?.();
    setDone(r.status === "pending" ? `${name} sent for approval.` : `${name} added.`);
    setName("");
    setStartsOn("");
    setEndsOn("");
    setLocation("");
    setLevel("Local");
    setBoys([]);
    setGirls([]);
    setFee("");
    setLink("");
    setSimilar(null);
    setDifferent(false);
  };

  return (
    <div className="space-y-2 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-xs font-semibold">Start date</span>
          <input type="date" value={startsOn} onChange={(e) => onStart(e.target.value)} className={field} />
        </label>
        <label className="block">
          <span className="text-xs font-semibold">End date</span>
          <input type="date" value={endsOn} min={startsOn || undefined} onChange={(e) => setEndsOn(e.target.value)} className={field} />
          <span className="text-[10px] text-zinc-500">Set to 2 days after the start</span>
        </label>
      </div>
      <label className="block">
        <span className="text-xs font-semibold">Tournament name</span>
        <input
          value={name}
          maxLength={120}
          onChange={(e) => {
            setName(e.target.value);
            setSimilar(null);
            setDifferent(false);
          }}
          placeholder="Apache Memorial"
          className={field}
        />
      </label>
      <div className="grid grid-cols-[7rem_1fr] gap-2">
        <label className="block">
          <span className="text-xs font-semibold">Entry fee ($)</span>
          <input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="300" className={field} />
        </label>
        <label className="block">
          <span className="text-xs font-semibold">Location</span>
          <input value={location} maxLength={120} onChange={(e) => setLocation(e.target.value)} placeholder="Atlanta, GA" className={field} />
        </label>
      </div>
      {/^\d+(\.\d+)?$/.test(fee.replace(/[$,\s]/g, "")) && (
        <p className="text-xs text-zinc-500">= {creditsLabel(Math.round(Number(fee.replace(/[$,\s]/g, "")) * 100) / 100)} credits (entry fee ÷ 100)</p>
      )}
      <div>
        <p className="mb-1 text-xs font-semibold">Level</p>
        <div className="flex gap-1">
          {LEVELS.map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={level === l}
              onClick={() => setLevel(l)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${level === l ? `${LEVEL_TINT[l]} ring-transparent` : "bg-white text-zinc-600 ring-zinc-300 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-white/15"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-zinc-500">National teams can play every level, Regional teams Regional and Local, Local teams Local.</p>
      </div>
      <GradePicks label="Boys" tint="bg-blue-600 text-white ring-blue-600" value={boys} onChange={setBoys} />
      <GradePicks label="Girls" tint="bg-pink-600 text-white ring-pink-600" value={girls} onChange={setGirls} />
      <label className="block">
        <span className="text-xs font-semibold">Website link (optional)</span>
        <input type="url" value={link} maxLength={300} onChange={(e) => setLink(e.target.value)} placeholder="https://" className={field} />
      </label>
      {similar && (
        <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
          <input type="checkbox" checked={different} onChange={(e) => setDifferent(e.target.checked)} className="mt-0.5" />
          <span>
            {similar} is that weekend too. I confirm this is a different event.
          </span>
        </label>
      )}
      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
      {done && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">✓ {done}</p>}
      <div className="flex items-center gap-2">
        <button type="button" disabled={busy || (!!similar && !different)} className={btn} onClick={save}>
          {busy ? "Saving…" : edit ? "Save changes" : "Save tournament"}
        </button>
        {edit && (
          <button type="button" className={quiet} onClick={onDone}>
            Never mind
          </button>
        )}
      </div>
    </div>
  );
}
