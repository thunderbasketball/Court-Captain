"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BirthdateWarning, WarningLines, useRosterWarning } from "../../../../RosterWarning";
import { Toast } from "../../../../client-ui";
import { addLabel, addable, pickedLine, type Choice, type ChoiceResult, type ProgramOption } from "@/lib/program-options";
import RegisterChoices from "../../programs/RegisterChoices";
import StripeInPage, { payInPage } from "../../../../StripeInPage";
import { addCartItem } from "../../../../cart/actions";
import { addDatesToLeagueTeam, addPlayerToLeagueTeam, editLeagueTeamStaff, removeLeagueTeamHeadCoach, removeLeagueTeamStaff, removePlayerFromLeagueTeam, saveLeagueTeamStaff } from "./actions";

const field =
  "w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-white/15 dark:bg-zinc-900";
const primary = "rounded-full bg-thunder-blue px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50";
const quiet = "rounded-full px-3 py-1 text-xs font-medium text-red-600 ring-1 ring-red-600/30 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10";

// A League team's roster: + Add player right in the card (first and last name, grade, jersey, birthdate). Checked on the
// server (its coach or Scenic City's Directors of Programs).
export function AddLeaguePlayer({ teamId }: { teamId: string }) {
  const router = useRouter();
  const blank = { first: "", last: "", grade: "", jersey: "", birthdate: "" };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(blank);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const warning = useRosterWarning({ kind: "league", teamId }, f);
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  if (!open)
    return (
      <div className="px-4 pb-2">
        <button type="button" onClick={() => setOpen(true)} className="text-sm font-medium text-thunder-blue dark:text-blue-400">
          + Add player
        </button>
        {msg && <Toast key={msg} message={msg} />}
      </div>
    );
  return (
    <form
      className="mx-4 mb-3 space-y-2 rounded-xl bg-zinc-50 p-3 dark:bg-white/5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          if (!(await warning.clear())) return;
          const r = await addPlayerToLeagueTeam(teamId, f);
          if (!r.ok) return setError(r.message);
          setMsg(`Added ${f.first} ${f.last}.`);
          setF(blank); // ready for the next one
          router.refresh();
        });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <input className={field} placeholder="First name" autoComplete="off" value={f.first} onChange={set("first")} />
        <input className={field} placeholder="Last name" autoComplete="off" value={f.last} onChange={set("last")} />
        <input className={field} placeholder="Grade (K–12)" value={f.grade} onChange={set("grade")} />
        <input className={field} placeholder="Jersey #" inputMode="numeric" maxLength={2} value={f.jersey} onChange={set("jersey")} />
        <input className={`${field} col-span-2`} placeholder="Birthdate (5/3/2014)" value={f.birthdate} onChange={set("birthdate")} />
      </div>
      <BirthdateWarning birthdate={f.birthdate} grade={f.grade} />
      <WarningLines lines={warning.lines} />
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className={primary}>
          {busy ? "Adding…" : warning.lines.length ? "Add anyway" : "Add player"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-zinc-500">
          Done
        </button>
      </div>
      {msg && <Toast key={msg} message={msg} />}
    </form>
  );
}

export function RemoveLeaguePlayer({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (!sure) return setSure(true);
          start(async () => {
            const r = await removePlayerFromLeagueTeam(id);
            if (!r.ok) return setError(r.message);
            router.refresh();
          });
        }}
        className={quiet}
      >
        {busy ? "Removing…" : sure ? `Yes, remove ${name}` : "Remove"}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}

const ROLES = [
  { key: "AsstCoach", label: "Assistant Coach" },
  { key: "Manager", label: "Manager" },
  { key: "TeamParent", label: "Team Parent" },
];

// A League team's other staff: + Add staff right in the Staff card (one per role, Kindergarten and 1st Grade 2 Assistant
// Coaches; adding one again replaces it, the server decides). An
// Assistant Coach gets a login with that cell.
export function AddLeagueStaff({ teamId }: { teamId: string }) {
  const router = useRouter();
  const blank = { role: "AsstCoach", first: "", last: "", cell: "", email: "" };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(blank);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  if (!open)
    return (
      <div className="px-4 pb-2">
        <button type="button" onClick={() => setOpen(true)} className="text-sm font-medium text-thunder-blue dark:text-blue-400">
          + Add staff
        </button>
        {msg && <Toast key={msg} message={msg} />}
      </div>
    );
  return (
    <form
      className="mx-4 mb-3 space-y-2 rounded-xl bg-zinc-50 p-3 dark:bg-white/5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await saveLeagueTeamStaff(teamId, f);
          if (!r.ok) return setError(r.message);
          setMsg(`Added ${f.first} ${f.last}.`);
          setF(blank);
          setOpen(false);
          router.refresh();
        });
      }}
    >
      <select className={field} value={f.role} onChange={set("role")} aria-label="Role">
        {ROLES.map((r) => (
          <option key={r.key} value={r.key}>
            {r.label}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <input className={field} placeholder="First name" autoComplete="off" value={f.first} onChange={set("first")} />
        <input className={field} placeholder="Last name" autoComplete="off" value={f.last} onChange={set("last")} />
        <input className={field} placeholder="Cell" type="tel" inputMode="tel" value={f.cell} onChange={set("cell")} />
        <input className={field} placeholder="Email (optional)" type="email" value={f.email} onChange={set("email")} />
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className={primary}>
          {busy ? "Saving…" : "Add staff"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-zinc-500">
          Cancel
        </button>
      </div>
    </form>
  );
}

// Edit one person on the staff (a wrong name, cell or email): opens right here, filled in. The same cell fixes that
// person; a new cell puts someone else in the spot. Remove (Head Coach too, for Scenic City's staff) is beside it.
export function EditLeagueStaff({
  teamId,
  role,
  first,
  last,
  cell,
  email,
  canRemove,
}: {
  teamId: string;
  role: string;
  first: string;
  last: string;
  cell: string | null;
  email: string | null;
  canRemove: boolean;
}) {
  const router = useRouter();
  const start0 = { first, last, cell: cell ?? "", email: email ?? "" };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(start0);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const set = (k: keyof typeof start0) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const name = `${first} ${last}`;
  if (!open)
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => (setF(start0), setOpen(true))} className={quiet}>
          Edit
        </button>
        {canRemove &&
          (role === "HeadCoach" ? <RemoveLeagueHeadCoach teamId={teamId} name={name} /> : <RemoveLeagueStaff teamId={teamId} role={role} name={name} cell={cell ?? undefined} />)}
      </span>
    );
  return (
    <form
      className="mt-2 w-full space-y-2 rounded-xl bg-zinc-50 p-3 text-left dark:bg-white/5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await editLeagueTeamStaff(teamId, { role, cell: cell ?? undefined }, f);
          if (!r.ok) return setError(r.message);
          setOpen(false);
          router.refresh();
        });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <input className={field} placeholder="First name" autoComplete="off" value={f.first} onChange={set("first")} />
        <input className={field} placeholder="Last name" autoComplete="off" value={f.last} onChange={set("last")} />
        <input className={field} placeholder="Cell" type="tel" inputMode="tel" value={f.cell} onChange={set("cell")} />
        <input className={field} placeholder="Email (optional)" type="email" value={f.email} onChange={set("email")} />
      </div>
      <p className="text-xs text-zinc-500">Same cell: fixes this person&apos;s details. A different cell: someone else takes this spot (their own login).</p>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className={primary}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-zinc-500">
          Cancel
        </button>
      </div>
    </form>
  );
}

function RemoveLeagueHeadCoach({ teamId, name }: { teamId: string; name: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (!sure) return setSure(true);
          start(async () => {
            const r = await removeLeagueTeamHeadCoach(teamId);
            if (!r.ok) return setError(r.message);
            router.refresh();
          });
        }}
        className={quiet}
      >
        {busy ? "Removing…" : sure ? `Yes, remove ${name} as Head Coach` : "Remove"}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}

export function RemoveLeagueStaff({ teamId, role, name, cell }: { teamId: string; role: string; name: string; cell?: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (!sure) return setSure(true);
          start(async () => {
            const r = await removeLeagueTeamStaff(teamId, role, cell);
            if (!r.ok) return setError(r.message);
            router.refresh();
          });
        }}
        className={quiet}
      >
        {busy ? "Removing…" : sure ? `Yes, remove ${name}` : "Remove"}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}

// Add dates: opens right here (no pop-up) to add Game Days the team isn't in, or the ★ 2nd Game on a date it plays
// (COMP teams). With a fee and the League taking cards: to Stripe, added once paid. Checked again on the server.
export function AddLeagueDates({
  programId,
  teamId,
  options,
  gameDates,
  today,
  entry,
  paid,
}: {
  programId: string;
  teamId: string;
  paid: boolean;
  options: ProgramOption[];
  gameDates: string[];
  today: string;
  entry: (Choice & ChoiceResult) | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [paying, setPaying] = useState<{ clientSecret: string; account: string; what: string } | null>(null);
  // Its words follow what's left to add (more dates, a 2nd Game, or both); nothing left: no button.
  const label = addLabel(addable(options, gameDates, entry ? { allSeason: entry.allSeason, days: entry.days } : { allSeason: false, days: [] }, today));
  if (!label && !open) return msg ? <Toast key={msg} message={msg} /> : null;
  return (
    <div className="pt-1">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="rounded-full px-3.5 py-1.5 text-sm font-semibold text-thunder-blue ring-1 ring-thunder-blue/40">
          + {label}
        </button>
      ) : (
        <div className="space-y-2 rounded-xl p-3 ring-1 ring-zinc-950/10 dark:ring-white/10">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">{label ?? "Add dates"}</p>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setPaying(null);
              }}
              className="text-sm text-zinc-500"
            >
              Close
            </button>
          </div>
          {paying && <StripeInPage pay={paying} what={paying.what} onCancel={() => setPaying(null)} />}
          <div className={paying ? "hidden" : ""}>
          <RegisterChoices
            options={options}
            gameDates={gameDates}
            today={today}
            entry={entry}
            paid={paid}
            saveLabel="Add to registration"
            save={async (choice) => {
              const r = await addDatesToLeagueTeam(programId, teamId, choice, payInPage);
              if (!r.ok) return r;
              if (r.payInPage) {
                setPaying({ ...r.payInPage, what: pickedLine(choice) }); // Stripe's form opens right here; added once it's paid
                return { ok: true as const };
              }
              if (r.pay) {
                window.location.href = r.pay; // to Stripe; added once it's paid
                return { ok: true as const };
              }
              setOpen(false);
              setMsg("unpaid" in r && r.unpaid ? `Booked: ${pickedLine(choice)}. The fee went up, so it shows Unpaid until it's paid.` : `Booked: ${pickedLine(choice)}.`);
              router.refresh();
              return { ok: true as const };
            }}
            cart={async (choice) => {
              const r = await addCartItem(programId, { teamId }, choice);
              if (!r.ok) return r;
              setOpen(false);
              setMsg(`${r.replaced ? "Your cart is updated" : "In your cart"}: ${pickedLine(choice)}. Nothing is booked until you pay.`);
              router.refresh();
              return { ok: true as const };
            }}
          />
          </div>
        </div>
      )}
      {msg && <Toast key={msg} message={msg} />}
    </div>
  );
}
