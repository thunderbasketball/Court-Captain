"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PlayerProgramFields } from "@/lib/player-programs";
import { kindLabel, whoLine, type ProgramKind } from "@/lib/program-kinds";
import Section from "./ProgramSection";
import { Alert } from "../client-ui";
import { primaryBtn } from "../ui";
import { changePlayerProgram, removePlayerProgram, type TryoutInput } from "./actions";
import TryoutsCard, { type TryoutSession } from "./TryoutsCard";
import type { TryoutSlot } from "@/lib/facilities";

const EMPTY = { name: "", regOpens: "", regCloses: "", payOpens: "", payCloses: "", seasonFrom: "", startsOn: "", endsOn: "", tryoutRegOpens: "", tryoutRegCloses: "" };

// The General card's choices (app/programs/ProgramForm.tsx): its name, type and that type's options.
export type PlayerGeneral = {
  name: string;
  kind: ProgramKind;
  tryouts: boolean;
  openGyms: boolean;
  scrimmages: boolean;
  sessions: string;
  teamLevels: string; // a Season's team levels, comma separated
  creditsFromDollars: boolean; // CourtCredit: teams' credits from registration dollars
  genders: string[]; // Boys and/or Girls
  boysGrades: string[]; // each gender's grades
  girlsGrades: string[];
  feeLevels: { name: string; fee: string; endsOn: string; boysGrades: string[]; girlsGrades: string[] }[]; // the Fees card
  // Its dates: a Season's from a team program (seasonFrom) or typed in; registration opens and (optionally) closes.
  dates: { seasonFrom: string; startsOn: string; endsOn: string; regOpens: string; regCloses: string };
};

// A player program's own card (Season, Training Session or Training Course), under the General (name, type, options,
// dates and registration) and Fees cards: (a Season with Tryouts) its tryouts; then Add program / Save. `program` to
// change one; without it, a new one. Its payment dates aren't asked any more (a program's earlier ones are kept).
export default function PlayerProgramForm({
  org,
  program,
  onDone,
  canDelete = false,
  facilities = [],
  tryoutSessions = [],
  slots = [],
  general,
  onSaved,
}: {
  general: PlayerGeneral;
  onSaved?: () => void; // a new program was added: the General card starts over
  facilities?: string[]; // the organization's gyms, for a tryout's Place
  tryoutSessions?: TryoutSession[]; // its tryouts already added (each under its gender and grades)
  slots?: TryoutSlot[]; // its gyms' tryout slots, to drag grades into
  canDelete?: boolean; // empty (no players, no Sessions): Delete shows
  org: string;
  program?: PlayerProgramFields;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [f, setF] = useState(program ?? EMPTY);
  // Its type and options come from the General card (they decide its Sessions, their grades, and its scrimmages).
  const { kind, tryouts, openGyms } = general;
  const { genders, boysGrades, girlsGrades } = general; // who it's for: the General card
  // Tryouts to add (each becomes one of the program's Tryouts sessions when it's saved), from the Tryouts card.
  const [tryoutList, setTryoutList] = useState<TryoutInput[]>([]);
  const [places, setPlaces] = useState(facilities); // grows when a facility is added here
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sure, setSure] = useState(false); // Delete asks right here first
  // Its line while it's closed.
  const who = whoLine({ genders, boysGrades, girlsGrades });
  const summary = [who, tryouts && kind === "Season" && tryoutList.length ? `${tryoutList.length} tryouts to add` : ""].filter(Boolean).join(" · ");
  const tone = kind === "Season" ? "violet" : kind === "Session" ? "emerald" : "amber";
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        const d = general.dates;
        const r = await changePlayerProgram(org, program?.id ?? null, {
          ...f, // its payment dates (kept as they were)
          name: general.name,
          seasonFrom: d.seasonFrom,
          startsOn: d.seasonFrom ? "" : d.startsOn,
          endsOn: d.seasonFrom ? "" : kind === "Session" ? d.startsOn : d.endsOn,
          regOpens: d.regOpens,
          regCloses: d.regCloses,
          tryoutRegOpens: "", // opens the day the program is added (kept when it's changed)
          kind,
          tryouts,
          openGyms,
          scrimmages: general.scrimmages,
          sessions: general.sessions,
          teamLevels: kind === "Season" ? general.teamLevels : undefined,
          creditsFromDollars: kind === "Season" ? general.creditsFromDollars : undefined,
          genders,
          boysGrades,
          girlsGrades,
          feeLevels: general.feeLevels,
        }, kind === "Season" && tryouts ? tryoutList : []);
        setBusy(false);
        if (!r.ok) return setMsg({ ok: false, text: r.message });
        const extra = "tryoutsAdded" in r && r.tryoutsAdded ? ` ${r.tryoutsAdded} tryout${r.tryoutsAdded === 1 ? "" : "s"} added.` : "";
        const problems = "problems" in r && r.problems?.length ? ` Not added: ${r.problems.join("; ")}` : "";
        setMsg({ ok: !problems, text: `Saved ✓${extra}${problems}` });
        setTryoutList([]);
        if (!program) {
          setF(EMPTY);
          onSaved?.();
        }
        if (problems) return; // keep the form open to read what wasn't added
        router.refresh();
        onDone?.();
      }}
    >
      {/* The type's own card: everything it needs. */}
      <Section n={3} tone={tone} title={kindLabel(kind)} summary={summary} open>
          {kind === "Season" && tryouts && (
            <TryoutsCard
              org={org}
              genders={genders}
              boysGrades={boysGrades}
              girlsGrades={girlsGrades}
              existing={tryoutSessions}
              slots={slots}
              pending={tryoutList}
              setPending={setTryoutList}
              places={places}
              setPlaces={setPlaces}
            />
          )}
      </Section>
      {msg && <Alert tone={msg.ok ? "green" : "red"}>{msg.text}</Alert>}
      <button type="submit" disabled={busy} className={`${primaryBtn} w-full`}>
        {busy ? "Saving…" : program ? "Save" : "Add program"}
      </button>
      {program && canDelete && (
        <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
          {sure ? (
            <>
              <span className="text-zinc-600 dark:text-zinc-300">Delete {program.name}?</span>
              <button type="button" onClick={() => setSure(false)} className="rounded-full px-3 py-1 ring-1 ring-zinc-950/10 dark:ring-white/15">
                Keep it
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const r = await removePlayerProgram(org, program.id);
                  setBusy(false);
                  if (!r.ok) return setMsg({ ok: false, text: r.message });
                  router.refresh();
                }}
                className="rounded-full bg-red-600 px-3 py-1 font-semibold text-white"
              >
                Delete
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setSure(true)} className="font-medium text-red-600 dark:text-red-400">
              Delete program
            </button>
          )}
        </div>
      )}
    </form>
  );
}
