"use client";

import WithdrawTryout from "../../WithdrawTryout";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { FamilyPlayer } from "@/lib/family-players";
import type { TryoutChoice, TryoutLevel } from "@/lib/tryout-signup";
import { WAIVERS } from "@/lib/waivers";
import { Alert } from "../../client-ui";
import { inputCls, primaryBtn } from "../../ui";
import WaiverItem from "../../WaiverItem";
import { registerFamilyPlayer } from "./actions";
import PlayerForm from "../../family/PlayerForm";

const COACH = [
  { key: "none", label: "No" },
  { key: "head", label: "Yes, as a Head Coach" },
  { key: "assistant", label: "Yes, as an Assistant Coach" },
];
const gradeName = (g: string) =>
  g === "K"
    ? "Kindergarten"
    : `${g}${g === "1" ? "st" : g === "2" ? "nd" : g === "3" ? "rd" : "th"} Grade`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const label = "block text-sm font-medium";
const fmtCell = (c: string) => c.replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3");

// The family's tryout page (Earl, Dec 21): their players (added here, or from TeamSnap), + Add a player, and each player's
// Register for tryouts (coaching, the tryout dates, the 2nd parent's cell, waivers and signatures). Checked on the server.
export default function FamilyTryouts({
  programId,
  org,
  tryouts,
  levels,
  orgName,
  parentFirst,
  players,
}: {
  programId: string;
  org: string;
  tryouts: TryoutChoice[];
  levels: TryoutLevel[];
  orgName: string;
  parentFirst: string;
  players: FamilyPlayer[];
}) {
  const [adding, setAdding] = useState(players.length === 0);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Hi {parentFirst}! Your players</h2>
          <p className="text-sm text-zinc-500">
            Add each child, then register them for tryouts.
          </p>
        </div>
        <button
          type="button"
          aria-label="Add a player"
          title="Add a player"
          onClick={() => setAdding((a) => !a)}
          className="grid size-9 shrink-0 place-items-center rounded-full bg-thunder-blue text-xl font-bold text-white shadow"
        >
          {adding ? "×" : "+"}
        </button>
      </div>
      {adding && (
        <div className="rounded-2xl p-3 ring-1 ring-thunder-blue/40">
          <p className="mb-2 font-semibold">Add a player</p>
          <PlayerForm org={org} onDone={() => setAdding(false)} />
        </div>
      )}
      {players.map((p) => (
        <PlayerCard
          key={p.id}
          p={p}
          programId={programId}
          org={org}
          tryouts={tryouts}
          levels={levels}
          orgName={orgName}
        />
      ))}
      {!players.length && !adding && (
        <p className="text-sm text-zinc-500">
          No players yet. Tap + to add one.
        </p>
      )}
    </div>
  );
}

function PlayerCard({
  p,
  programId,
  org,
  tryouts,
  levels,
  orgName,
}: {
  p: FamilyPlayer;
  programId: string;
  org: string;
  tryouts: TryoutChoice[];
  levels: TryoutLevel[];
  orgName: string;
}) {
  const [open, setOpen] = useState<"" | "edit" | "register">("");
  const girls = p.gender === "Girls";
  const ready =
    !p.id.startsWith("reg-") &&
    !!(p.school && p.street && p.city && p.state && p.zip && p.role && p.grade);
  const mine = tryouts.filter(
    (t) => t.genders.includes(p.gender) && t.grades.includes(p.grade),
  );
  return (
    <div
      className={`rounded-2xl ring-1 ${girls ? "bg-pink-50/60 ring-pink-300 dark:bg-pink-950/30 dark:ring-pink-800" : "bg-blue-50/60 ring-blue-300 dark:bg-blue-950/30 dark:ring-blue-800"}`}
    >
      <div className="flex items-start justify-between gap-2 p-3">
        <div className="min-w-0">
          <p className="font-bold">
            {p.first} {p.last}
          </p>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            {p.gender} · {p.grade ? gradeName(p.grade) : "grade?"}
            {p.school && ` · ${p.school}`}
          </p>
          {p.fromTeamSnap && !ready && (
            <p className="mt-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
              From Winter: check their details to register.
            </p>
          )}
          {p.tryout && (
            <p className="mt-1 text-sm font-semibold text-green-700 dark:text-green-400">
              ✓ Registered for tryouts: {p.tryout.dates.map(when).join(" and ")}
            </p>
          )}
          {p.tryout && !p.id.startsWith("reg-") && (
            <WithdrawTryout first={p.first} programId={programId} playerId={p.id} team={p.tryout.team} offer={p.tryout.offer} />
          )}
        </div>
        <button
          type="button"
          onClick={() => setOpen(open === "edit" ? "" : "edit")}
          className="shrink-0 text-sm font-semibold text-thunder-blue hover:underline"
        >
          {open === "edit" ? "Close" : ready ? "Edit" : "Check details"}
        </button>
      </div>
      {open === "edit" && (
        <div className="border-t border-black/5 p-3 dark:border-white/10">
          <PlayerForm
            org={org}
            player={p}
            onDone={() => setOpen(ready ? "" : "register")}
          />
        </div>
      )}
      {ready && open !== "edit" && (
        <div className="border-t border-black/5 p-3 dark:border-white/10">
          {open === "register" ? (
            mine.length ? (
              <RegisterPanel
                p={p}
                programId={programId}
                mine={mine}
                levels={levels.filter((l) => (p.gender === "Girls" ? l.girlsGrades : l.boysGrades).includes(p.grade))}
                orgName={orgName}
                onDone={() => setOpen("")}
              />
            ) : (
              <p className="text-sm text-zinc-600">
                No tryouts are open for {p.gender} {gradeName(p.grade)} right
                now.
              </p>
            )
          ) : (
            <button
              type="button"
              onClick={() => setOpen("register")}
              className={`${primaryBtn} w-full`}
            >
              {p.tryout
                ? "Update tryout registration"
                : "🏀 Register for tryouts"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function RegisterPanel({
  p,
  programId,
  mine,
  levels,
  orgName,
  onDone,
}: {
  p: FamilyPlayer;
  programId: string;
  mine: TryoutChoice[];
  levels: TryoutLevel[]; // the team levels this player can be on
  orgName: string;
  onDone: () => void;
}) {
  const router = useRouter();
  // Updating: start from what they already chose and signed (Earl, Dec 25); they change only what they need to.
  const was = p.tryout?.signed;
  const [coach, setCoach] = useState(p.tryout?.coach ?? "");
  const [parent2, setParent2] = useState(
    p.otherParents[0] ? fmtCell(p.otherParents[0]) : "",
  );
  const [agreed, setAgreed] = useState<string[]>(was?.waivers ?? []);
  const [interested, setInterested] = useState<string[]>(p.tryout?.interested ?? []);
  const [signature, setSignature] = useState(was?.name ?? "");
  const [playerSignature, setPlayerSignature] = useState(was?.player ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<
    { when: string; where: string | null }[] | null
  >(null);
  if (done)
    return (
      <div className="space-y-2 text-center">
        <p className="text-3xl">✅</p>
        <p className="font-semibold">
          {p.first} is registered for{" "}
          {done.length > 1 ? `all ${done.length} tryouts` : "tryouts"}!
        </p>
        <ul className="text-sm">
          {done.map((d) => (
            <li key={d.when}>
              {d.when}
              {d.where && ` at ${d.where}`}
            </li>
          ))}
        </ul>
        <p className="text-sm text-zinc-500">
          A confirmation email is on its way. Please arrive 15 minutes early to
          check in.
        </p>
        <button
          type="button"
          onClick={onDone}
          className="text-sm font-semibold text-thunder-blue hover:underline"
        >
          Close
        </button>
      </div>
    );
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const notYet = WAIVERS.filter((w) => !agreed.includes(w.key));
        if (notYet.length)
          return setError(
            `Open and agree to: ${notYet.map((w) => w.title).join(", ")}.`,
          );
        if (levels.length && !interested.length)
          return setError("Pick the teams your player is interested in.");
        setBusy(true);
        const r = await registerFamilyPlayer({
          interestedLevels: interested,
          programId,
          playerId: p.id,
          parent2Cell: parent2,
          coachInterest: coach,
          waivers: agreed,
          signature,
          playerSignature,
        });
        setBusy(false);
        if (!r.ok) return setError(r.message);
        setDone(r.dates);
        router.refresh();
      }}
    >
      {levels.length > 0 && (
        <fieldset className="space-y-2">
          <legend className={label}>Which teams is {p.first} interested in? Pick all that apply.</legend>
          <p className="text-xs text-zinc-600 dark:text-zinc-300">
            Teams are made by what each player can bring to the team, and we&apos;ll put each player in the right spot. We won&apos;t
            place a player on a team, or in a role, the team doesn&apos;t need. Checking a level doesn&apos;t promise a spot.
          </p>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            {p.first} is only considered for the levels you check. If a spot opens on a team at a level you didn&apos;t check (for
            example Local), {p.first} won&apos;t be considered for it.
          </p>
          {levels.map((l) => {
            const on = interested.includes(l.name);
            return (
              <label
                key={l.name}
                className={`flex cursor-pointer items-start gap-3 rounded-lg p-3 text-sm ring-1 ${on ? "bg-thunder-blue/5 ring-thunder-blue" : "bg-white ring-zinc-300 dark:bg-white/5 dark:ring-white/15"}`}
              >
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0"
                  checked={on}
                  onChange={(e) =>
                    setInterested((was) => (e.target.checked ? [...was, l.name] : was.filter((x) => x !== l.name)))
                  }
                />
                <span className="min-w-0">
                  <span className="block font-semibold">{l.name}</span>
                  {l.commitment && <span className="mt-0.5 block whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">{l.commitment}</span>}
                  {l.feeCents !== null && (
                    <span className="mt-1 block text-xs text-zinc-500">
                      Fee ${(l.feeCents / 100).toLocaleString("en-US")}
                      {l.payments > 1 ? `, or ${l.payments} monthly payments` : ""}, if offered a spot
                    </span>
                  )}
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      <label className={label}>
        Would a parent like to coach a team?
        <select
          className={`${inputCls} mt-1`}
          value={coach}
          onChange={(e) => setCoach(e.target.value)}
          required
        >
          <option value="">Pick one…</option>
          {COACH.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <div>
        <p className={label}>
          {mine.length > 1
            ? `Tryouts: ${p.first} attends all ${mine.length}`
            : "Tryout"}
        </p>
        <ul className="mt-1.5 space-y-1.5">
          {mine.map((t) => (
            <li
              key={t.id}
              className="rounded-lg bg-white p-2 text-sm ring-1 ring-thunder-blue/40 dark:bg-white/5"
            >
              <span className="font-semibold">{when(t.startsAt)}</span>
              {t.location && (
                <span className="text-zinc-500"> · {t.location}</span>
              )}
            </li>
          ))}
        </ul>
      </div>
      <label className={label}>
        2nd parent&apos;s cell{" "}
        <span className="font-normal text-zinc-500">
          (optional: they verify their email and sign their own parent waivers
          when they log in)
        </span>
        <input
          type="tel"
          inputMode="tel"
          className={`${inputCls} mt-1`}
          value={parent2}
          onChange={(e) => setParent2(e.target.value)}
        />
      </label>
      <fieldset className="space-y-3">
        <legend className={label}>Waivers</legend>
        {was?.at && was.waivers.length > 0 && (
          <p className="text-sm text-green-700 dark:text-green-400">
            ✓ Already signed by {was.name}, {new Date(was.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })}. Nothing to sign again
            {was.waivers.length < WAIVERS.length ? " except the ones not checked below" : ""}: change only what you need.
          </p>
        )}
        {(["player", "parent"] as const).map((kind) => (
          <div key={kind} className="space-y-2">
            <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              {kind === "player"
                ? `${p.first}'s waivers`
                : "Your parent waivers"}
            </p>
            {WAIVERS.filter((w) => w.kind === kind).map((w) => (
              <WaiverItem
                key={w.key}
                w={w}
                orgName={orgName}
                agreed={agreed.includes(w.key)}
                onAgree={(on) =>
                  setAgreed((a) =>
                    on ? [...a, w.key] : a.filter((k) => k !== w.key),
                  )
                }
              />
            ))}
          </div>
        ))}
        <label className={label}>
          Player signature{" "}
          <span className="font-normal text-zinc-500">
            ({p.first} types their own name, for the Player Expectations)
          </span>
          <input
            className={`${inputCls} mt-1`}
            value={playerSignature}
            onChange={(e) => setPlayerSignature(e.target.value)}
            required
            maxLength={80}
          />
        </label>
        <label className={label}>
          Parent signature{" "}
          <span className="font-normal text-zinc-500">
            (type your full name)
          </span>
          <input
            className={`${inputCls} mt-1`}
            value={signature}
            onChange={(e) => setSignature(e.target.value)}
            required
            maxLength={80}
            autoComplete="name"
          />
        </label>
      </fieldset>
      {error && <Alert tone="red">{error}</Alert>}
      <button type="submit" disabled={busy} className={`${primaryBtn} w-full`}>
        {busy
          ? "Registering…"
          : p.tryout
            ? "Update registration"
            : "Register for tryouts"}
      </button>
    </form>
  );
}
