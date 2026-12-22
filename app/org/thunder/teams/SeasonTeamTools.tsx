"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AddTeamPanel } from "../../../AddTeam";
import { Alert } from "../../../client-ui";
import { inputCls, pillCls, primaryBtn } from "../../../ui";
import { advanceTeam, createTeam } from "./actions";

type Person = Parameters<typeof AddTeamPanel>[0]["people"][number];
type Me = NonNullable<Parameters<typeof AddTeamPanel>[0]["me"]>;
export type WinterTeam = { id: string; name: string; gender: string; grades: string[]; level: string };

const GRADES = ["K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
const gradeWord = (g: string) => (g === "K" ? "K" : `${g}${g === "1" ? "st" : g === "2" ? "nd" : g === "3" ? "rd" : "th"}`);
// One grade, or two next to each other.
const GRADE_CHOICES = [...GRADES.map((g) => [g]), ...GRADES.slice(0, -1).map((g, i) => [g, GRADES[i + 1]])];
const label = "block text-sm font-medium";

// ＋ New team in a coming Season (Earl, Dec 21): as Add a team, its Level one of the Season's (its fee follows it); it
// starts at a Power Index of 500.
export function NewSeasonTeam({ season, seasonName, levels, people, me }: { season: string; seasonName: string; levels: string[]; people: Person[]; me: Me }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-zinc-500">
        A new {seasonName} team starts at a Power Index of 500. Its Level sets its players&apos; fee. Its roster comes from tryouts and registrations.
      </p>
      <AddTeamPanel me={me} people={people} levels={levels} create={(input) => createTeam({ ...input, season })} />
    </div>
  );
}

// ⤴ Advance a team (Earl, Dec 21): each current team not yet in this Season; it brings its name, staff and practice gyms
// and its Power Index, never its roster. Gender, grades and level are filled in from it and can change.
export function AdvanceTeams({ season, seasonName, levels, teams }: { season: string; seasonName: string; levels: string[]; teams: WinterTeam[] }) {
  if (!teams.length) return <p className="text-sm text-zinc-500">Every team is already advanced to {seasonName}.</p>;
  return (
    <div className="space-y-2">
      <p className="text-sm text-zinc-500">
        Brings the team&apos;s name, coaches and staff, practice gyms and its Power Index to {seasonName}. Never its roster: that comes from tryouts and
        registrations.
      </p>
      {teams.map((t) => (
        <AdvanceRow key={t.id} t={t} season={season} levels={levels} />
      ))}
    </div>
  );
}

function AdvanceRow({ t, season, levels }: { t: WinterTeam; season: string; levels: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [gender, setGender] = useState(t.gender);
  const [grades, setGrades] = useState(t.grades.join(","));
  // Its Winter level when Spring has it too; else picked (Local, Regional, National).
  const [level, setLevel] = useState(levels.find((l) => l.toLowerCase() === t.level.toLowerCase()) ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (done) return <Alert tone="green">⤴ {done} is advanced.</Alert>;
  return (
    <div className={`rounded-xl ring-1 ${t.gender === "Girls" ? "ring-pink-300 dark:ring-pink-800" : "ring-blue-300 dark:ring-blue-800"}`}>
      <div className="flex items-center justify-between gap-2 p-2.5">
        <span className="font-semibold">{t.name}</span>
        <button type="button" onClick={() => setOpen((o) => !o)} className="shrink-0 text-sm font-semibold text-thunder-blue hover:underline">
          {open ? "Close" : "⤴ Advance"}
        </button>
      </div>
      {open && (
        <form
          className="space-y-3 border-t border-black/5 p-3 dark:border-white/10"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const r = await advanceTeam({ from: t.id, season, gender, grades: grades.split(","), level });
            setBusy(false);
            if (!r.ok) return setError(r.message);
            setDone(r.name);
            router.refresh();
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <label className={label}>
              Gender
              <select className={`${inputCls} mt-1`} value={gender} onChange={(e) => setGender(e.target.value)}>
                <option>Boys</option>
                <option>Girls</option>
              </select>
            </label>
            <label className={label}>
              Grade
              <select className={`${inputCls} mt-1`} value={grades} onChange={(e) => setGrades(e.target.value)}>
                {GRADE_CHOICES.map((g) => (
                  <option key={g.join()} value={g.join()}>
                    {g.map(gradeWord).join("–")}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div>
            <span className={label}>
              Level <span className="font-normal text-zinc-500">(sets its players&apos; fee; it was {t.level})</span>
            </span>
            <div className="mt-1 flex flex-wrap gap-2">
              {levels.map((l) => (
                <button key={l} type="button" className={pillCls(level === l)} onClick={() => setLevel(l)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          {error && <Alert tone="red">{error}</Alert>}
          <button type="submit" disabled={busy || !level} className={`${primaryBtn} w-full`}>
            {busy ? "Advancing…" : `⤴ Advance ${t.name}`}
          </button>
        </form>
      )}
    </div>
  );
}
