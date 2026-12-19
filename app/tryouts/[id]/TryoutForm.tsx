"use client";

import { useState } from "react";
import type { TryoutChoice } from "@/lib/tryout-signup";
import { Alert } from "../../client-ui";
import { inputCls, primaryBtn } from "../../ui";
import { tryoutSignup } from "./actions";

const COACH = [
  { key: "none", label: "No" },
  { key: "head", label: "Yes, as a Head Coach" },
  { key: "assistant", label: "Yes, as an Assistant Coach" },
];
const gradeName = (g: string) => (g === "K" ? "Kindergarten" : `${g}${g === "1" ? "st" : g === "2" ? "nd" : g === "3" ? "rd" : "th"} Grade`);
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const ORDER = ["K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

// Pick Boys or Girls and the grade: that grade's tryouts show (picked when there's one); then the player's and parent's
// details, and Register. Checked again on the server.
export default function TryoutForm({ programId, tryouts }: { programId: string; tryouts: TryoutChoice[] }) {
  const [gender, setGender] = useState("");
  const [grade, setGrade] = useState("");
  const [eventId, setEventId] = useState("");
  const [f, setF] = useState({ firstName: "", lastName: "", birthdate: "", school: "", parentName: "", parentCell: "", parentEmail: "", medical: "", coachInterest: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ when: string; where: string | null; name: string } | null>(null);
  const genders = ["Boys", "Girls"].filter((g) => tryouts.some((t) => t.genders.includes(g)));
  const grades = ORDER.filter((g) => tryouts.some((t) => t.genders.includes(gender) && t.grades.includes(g)));
  const mine = tryouts.filter((t) => t.genders.includes(gender) && t.grades.includes(grade));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const label = "block text-sm font-medium";
  const pill = (on: boolean) =>
    `rounded-full px-4 py-1.5 text-sm font-semibold ring-1 ${on ? "bg-thunder-blue text-white ring-thunder-blue" : "ring-zinc-950/15 dark:ring-white/20"}`;

  if (done)
    return (
      <div className="space-y-2 text-center">
        <p className="text-3xl">✅</p>
        <p className="font-semibold">{done.name} is registered!</p>
        <p className="text-sm">
          {done.when}
          {done.where && ` at ${done.where}`}
        </p>
        <p className="text-sm text-zinc-500">A confirmation is on its way to {f.parentEmail}. Please arrive 15 minutes early to check in.</p>
        <button
          type="button"
          onClick={() => {
            setDone(null);
            setF((x) => ({ ...x, firstName: "", birthdate: "", medical: "" }));
            setGrade("");
            setEventId("");
          }}
          className="text-sm font-semibold text-thunder-blue hover:underline"
        >
          Register another player
        </button>
      </div>
    );

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await tryoutSignup({ programId, eventId, gender, grade, ...f });
        setBusy(false);
        if (!r.ok) return setError(r.message);
        setDone({ when: r.when, where: r.where, name: `${f.firstName} ${f.lastName}` });
      }}
    >
      <div>
        <p className={label}>Player is trying out for</p>
        <div className="mt-1.5 flex gap-2">
          {genders.map((g) => (
            <button
              key={g}
              type="button"
              className={pill(gender === g)}
              onClick={() => {
                setGender(g);
                setGrade("");
                setEventId("");
              }}
            >
              {g}
            </button>
          ))}
        </div>
      </div>
      {gender && (
        <label className={label}>
          Grade this school year
          <select
            className={`${inputCls} mt-1`}
            value={grade}
            onChange={(e) => {
              setGrade(e.target.value);
              const list = tryouts.filter((t) => t.genders.includes(gender) && t.grades.includes(e.target.value));
              setEventId(list.length === 1 ? list[0].id : "");
            }}
            required
          >
            <option value="">Pick a grade…</option>
            {grades.map((g) => (
              <option key={g} value={g}>
                {gradeName(g)}
              </option>
            ))}
          </select>
        </label>
      )}
      {grade && (
        <fieldset>
          <legend className={label}>Tryout</legend>
          <div className="mt-1.5 space-y-1.5">
            {mine.map((t) => (
              <label key={t.id} className={`flex items-center gap-2 rounded-lg p-2 text-sm ring-1 ${eventId === t.id ? "bg-blue-50 ring-thunder-blue dark:bg-blue-500/10" : "ring-zinc-950/10 dark:ring-white/10"}`}>
                <input type="radio" name="tryout" className="size-4" checked={eventId === t.id} onChange={() => setEventId(t.id)} required />
                <span>
                  <span className="font-semibold">{when(t.startsAt)}</span>
                  {t.location && <span className="text-zinc-500"> · {t.location}</span>}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {eventId && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              Player first name
              <input className={`${inputCls} mt-1`} value={f.firstName} onChange={set("firstName")} required maxLength={40} autoComplete="off" />
            </label>
            <label className={label}>
              Last name
              <input className={`${inputCls} mt-1`} value={f.lastName} onChange={set("lastName")} required maxLength={40} autoComplete="off" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              Birthdate
              <input type="date" className={`${inputCls} mt-1`} value={f.birthdate} onChange={set("birthdate")} required />
            </label>
            <label className={label}>
              School
              <input className={`${inputCls} mt-1`} value={f.school} onChange={set("school")} required maxLength={80} />
            </label>
          </div>
          <label className={label}>
            Parent or guardian name
            <input className={`${inputCls} mt-1`} value={f.parentName} onChange={set("parentName")} required maxLength={80} autoComplete="name" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              Parent cell
              <input type="tel" inputMode="tel" className={`${inputCls} mt-1`} value={f.parentCell} onChange={set("parentCell")} required autoComplete="tel" />
            </label>
            <label className={label}>
              Parent email
              <input type="email" className={`${inputCls} mt-1`} value={f.parentEmail} onChange={set("parentEmail")} required maxLength={120} autoComplete="email" />
            </label>
          </div>
          <label className={label}>
            Medical notes or allergies <span className="font-normal text-zinc-500">(optional)</span>
            <textarea className={`${inputCls} mt-1`} rows={2} value={f.medical} onChange={set("medical")} maxLength={400} />
          </label>
          <label className={label}>
            Would a parent like to coach a team?
            <select className={`${inputCls} mt-1`} value={f.coachInterest} onChange={set("coachInterest")} required>
              <option value="">Pick one…</option>
              {COACH.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {error && <Alert tone="red">{error}</Alert>}
          <button type="submit" disabled={busy} className={`${primaryBtn} w-full`}>
            {busy ? "Registering…" : "Register for tryouts"}
          </button>
        </>
      )}
    </form>
  );
}
