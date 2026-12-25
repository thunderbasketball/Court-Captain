"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import WithdrawTryout from "../WithdrawTryout";
import type { FamilyPlayer } from "@/lib/family-players";
import { PARENT_ROLES } from "@/lib/waivers";
import { Alert } from "../client-ui";
import { inputCls, primaryBtn } from "../ui";
import { addMyParent } from "./actions";
import PlayerForm, { gradeName } from "./PlayerForm";

const fmtCell = (c: string) => c.replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3");
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

// 👪 My family (Earl, Dec 21): a family's players, each a card that opens in place (details, Edit, the parents on them,
// + Add a parent, their tryouts), and the round + on the title row to add a player.
export default function MyFamily({
  org,
  players,
  tryouts,
}: {
  org: string;
  players: FamilyPlayer[];
  tryouts: { id: string; name: string } | null; // the Season whose tryout registration is open
}) {
  const [adding, setAdding] = useState(false);
  return (
    <details
      className="group rounded-2xl bg-white text-zinc-900 shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-white/10"
      open
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4">
        <span className="text-base font-bold">
          👪 My family · {players.length}
        </span>
        <button
          type="button"
          aria-label="Add a player"
          title="Add a player"
          onClick={(e) => {
            e.preventDefault();
            setAdding((a) => !a);
          }}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-thunder-blue text-lg font-bold text-white shadow"
        >
          {adding ? "×" : "+"}
        </button>
      </summary>
      <div className="space-y-3 px-4 pb-4">
        {adding && (
          <div className="rounded-2xl p-3 ring-1 ring-thunder-blue/40">
            <p className="mb-2 font-semibold">Add a player</p>
            <PlayerForm org={org} onDone={() => setAdding(false)} />
          </div>
        )}
        {!players.length && !adding && (
          <p className="text-sm text-zinc-500">
            No players yet. Tap + to add your children.
          </p>
        )}
        {players.map((p) => (
          <Player key={p.id} p={p} org={org} tryouts={tryouts} />
        ))}
      </div>
    </details>
  );
}

function Player({
  p,
  org,
  tryouts,
}: {
  p: FamilyPlayer;
  org: string;
  tryouts: { id: string; name: string } | null;
}) {
  const [edit, setEdit] = useState(false);
  const saved = !p.id.startsWith("reg-");
  const girls = p.gender === "Girls";
  return (
    <details
      className={`rounded-xl ring-1 ${girls ? "bg-pink-50/60 ring-pink-300 dark:bg-pink-950/30 dark:ring-pink-800" : "bg-blue-50/60 ring-blue-300 dark:bg-blue-950/30 dark:ring-blue-800"}`}
    >
      <summary className="cursor-pointer list-none p-3">
        <span className="font-bold">
          {p.first} {p.last}
        </span>{" "}
        <span className="text-sm text-zinc-600 dark:text-zinc-300">
          · {p.gender} · {p.grade ? gradeName(p.grade) : "grade?"}
        </span>
        {p.tryout && (
          <span className="ml-1 text-xs font-semibold text-green-700 dark:text-green-400">
            ✓ Tryouts
          </span>
        )}
        {!saved && (
          <span className="ml-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
            · check details
          </span>
        )}
      </summary>
      <div className="space-y-3 border-t border-black/5 p-3 text-sm dark:border-white/10">
        {edit ? (
          <PlayerForm org={org} player={p} onDone={() => setEdit(false)} />
        ) : (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
              <dt className="text-zinc-500">Birthdate</dt>
              <dd>
                {new Date(`${p.birthdate}T12:00:00Z`).toLocaleDateString(
                  "en-US",
                  {
                    timeZone: "UTC",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  },
                )}
              </dd>
              <dt className="text-zinc-500">School</dt>
              <dd>{p.school ?? "—"}</dd>
              <dt className="text-zinc-500">Address</dt>
              <dd>
                {p.street ? `${p.street}, ${p.city}, ${p.state} ${p.zip}` : "—"}
              </dd>
              {p.medical && (
                <>
                  <dt className="text-zinc-500">Medical</dt>
                  <dd>{p.medical}</dd>
                </>
              )}
              <dt className="text-zinc-500">You</dt>
              <dd>{p.role ?? "—"}</dd>
            </dl>
            <button
              type="button"
              onClick={() => setEdit(true)}
              className="font-semibold text-thunder-blue hover:underline"
            >
              {saved ? "Edit details" : "Check details (from Winter)"}
            </button>
          </>
        )}
        {saved && <Parents p={p} org={org} />}
        {tryouts && (
          <div className="rounded-lg bg-white p-2 ring-1 ring-black/5 dark:bg-white/5 dark:ring-white/10">
            {p.tryout ? (
              <p>
                <span className="font-semibold text-green-700 dark:text-green-400">
                  ✓ {tryouts.name} tryouts:
                </span>{" "}
                {p.tryout.dates.map(when).join(" and ")}
                {!p.id.startsWith("reg-") && (
                  <span className="mt-1 block">
                    <WithdrawTryout first={p.first} season={tryouts.name} programId={tryouts.id} playerId={p.id} team={p.tryout.team} offer={p.tryout.offer} />
                  </span>
                )}
              </p>
            ) : (
              <Link
                href={`/tryouts/${tryouts.id}`}
                className="font-semibold text-thunder-blue hover:underline"
              >
                🏀 Register {p.first} for {tryouts.name} tryouts →
              </Link>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

function Parents({ p, org }: { p: FamilyPlayer; org: string }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [cell, setCell] = useState("");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <div className="flex items-center justify-between">
        <p className="font-semibold">Parents</p>
        <button
          type="button"
          aria-label="Add a parent"
          title="Add a parent"
          onClick={() => setAdding((a) => !a)}
          className="grid size-7 place-items-center rounded-full bg-thunder-blue text-base font-bold text-white"
        >
          {adding ? "×" : "+"}
        </button>
      </div>
      <ul className="mt-1 space-y-0.5">
        <li>You{p.role && ` (${p.role})`}</li>
        {p.parents.map((x) => (
          <li key={x.cell}>
            {x.name ?? "Not logged in yet"}
            {x.role && ` (${x.role})`} · {fmtCell(x.cell)}
          </li>
        ))}
      </ul>
      {adding && (
        <form
          className="mt-2 space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const r = await addMyParent(org, p.id, cell, role);
            setBusy(false);
            if (!r.ok) return setError(r.message);
            setAdding(false);
            setCell("");
            setRole("");
            router.refresh();
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <input
              type="tel"
              inputMode="tel"
              className={inputCls}
              placeholder="Their cell"
              value={cell}
              onChange={(e) => setCell(e.target.value)}
              required
            />
            <select
              className={inputCls}
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="">Relationship…</option>
              {PARENT_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-zinc-500">
            They log in with that cell to see {p.first}, check their email and
            sign their parent waivers.
          </p>
          {error && <Alert tone="red">{error}</Alert>}
          <button
            type="submit"
            disabled={busy}
            className={`${primaryBtn} w-full`}
          >
            {busy ? "Adding…" : "Add parent"}
          </button>
        </form>
      )}
    </div>
  );
}
