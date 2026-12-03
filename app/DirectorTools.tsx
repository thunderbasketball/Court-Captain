"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { addPerson, cancelOwnerRemoval, setAdmin, setAssigner, setDirectorAreas, setOwner } from "./org-admin/actions";
import { PopUp, useConfirm } from "./client-ui";
import { inputCls } from "./ui";
import { closeCardPanel, iconBtn } from "./CardIcons";
import { GearIcon } from "./OrgSettings";
import { STAFF_GROUPS, groupAreas, staffTitles } from "@/lib/staff-roles";

const AREAS_NOTE =
  "A Director covers every staff role under them; or give someone just one staff role (like Scorer). Owners have everything and choose everyone's roles.";

export type AreaOption = { key: string; name: string; covers: string };
export type Director = { id: string; name: string; owner: boolean; admin: boolean; areas: string[]; removal?: string | null; me?: boolean };
type Person = { id: string; name: string; me?: boolean }; // me: the person looking (listed first, as Myself)
// Given by name to anyone on staff, Owners and Admins too.
const NAMED_ROLES = ["officials", "scores", "scheduling"] as const;
export type NamedRole = (typeof NAMED_ROLES)[number];
const NAMED_ROLE: Record<NamedRole, string> = { officials: "Director of Officials", scores: "Scorer", scheduling: "Scheduler" };

// On an organization's Users page (SPEC.md section 14): Admins add Directors and change their areas; Owners also add and
// remove Admins (the CourtCaptain page manages Owners). The people are listed with everyone else on that page; these are
// the buttons beside the title and the role line in each Director's row.

// A Director's role in their row: "Owner · every area", "Admin · every area" or "Director of Programs · …", with Edit
// areas for Directors, and a gear at the top right with Remove Owner / Remove Admin (Owners only) and Make / Remove
// Director of Officials (Admins; CourtOfficials), each removal asking right there.
export function DirectorRole({
  org,
  orgName,
  person,
  areas,
  canManageAdmins,
}: {
  org: string;
  orgName: string;
  person: Director;
  areas: AreaOption[];
  canManageAdmins: boolean;
}) {
  const names = Object.fromEntries(areas.map((a) => [a.key, a.name]));
  // The Director of Officials and Scorer can be given to Owners and Admins too, by name.
  const offered = NAMED_ROLES.filter((n) => areas.some((a) => a.key === n));
  const named = offered.filter((n) => person.areas.includes(n)).map((n) => ` · ${NAMED_ROLE[n]}`).join("");
  const label = person.owner
    ? `Owner · every area${person.removal ? " · removal waiting for their approval" : ""}${named}`
    : person.admin
      ? `Admin · every area${named}`
      : person.areas.length
        ? staffTitles(person.areas, Object.keys(names)).join(" · ") || "Director · no areas yet"
        : "Director · no areas yet";
  // The row's gear (top right): Remove Owner, Remove Admin, Make / Remove Director of Officials, each asking right there.
  const actions: RoleAction[] = [
    ...(person.owner && canManageAdmins
      ? [
          {
            key: "owner",
            ...(person.removal
              ? { label: "Cancel removal", danger: false, ask: null, run: () => cancelOwnerRemoval(person.removal!) }
              : {
                  label: "Remove Owner",
                  danger: true,
                  ask: person.me
                    ? `Step down as Owner of ${orgName}? You keep any Director or staff roles you hold.`
                    : `Ask ${person.name} to be removed as Owner of ${orgName}? They're emailed, and stay an Owner until they approve it. Then they keep only the Director or staff roles they hold.`,
                  run: () => setOwner(org, person.id, false),
                }),
          },
        ]
      : []),
    ...(person.admin
      ? offered.map((n) =>
          person.areas.includes(n)
            ? {
                key: n,
                label: `Remove ${NAMED_ROLE[n]}`,
                danger: true,
                ask:
                  n === "officials"
                    ? `Remove ${person.name} as Director of Officials? They won't manage or schedule officials any more.`
                    : `Remove ${person.name} as ${NAMED_ROLE[n]}? As an ${person.owner ? "Owner" : "Admin"} they can still ${n === "scores" ? "enter scores" : "make the schedule"}.`,
                run: () => setAssigner(org, person.id, false, n),
              }
            : { key: n, label: `Make ${NAMED_ROLE[n]}`, danger: false, ask: null, run: () => setAssigner(org, person.id, true, n) },
        )
      : []),
  ];
  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-xs font-medium text-thunder-blue dark:text-blue-300">{label}</p>
          {!person.admin && (
            <PopUp label="Edit areas" title={`${person.name}: Director areas`} link note={AREAS_NOTE}>
              {(close) => <DirectorForm org={org} orgName={orgName} areas={areas} person={person} onDone={close} />}
            </PopUp>
          )}
        </div>
        {actions.length > 0 && <RoleGear name={person.name} actions={actions} />}
      </div>
    </div>
  );
}

type RoleAction = {
  key: string;
  label: string;
  danger: boolean;
  ask: string | null; // asked right there before it's done (null: done at once)
  run: () => Promise<{ ok: true } | { ok: false; message: string }>;
};

// A staff row's gear: opens right under it with the row's role changes; a removal asks "Are you sure?" in place (Keep /
// Remove) before it's done.
function RoleGear({ name, actions }: { name: string; actions: RoleAction[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const run = (a: RoleAction) =>
    start(async () => {
      setError(null);
      const r = await a.run();
      if (!r.ok) return setError(r.message);
      setAsking(null);
      setOpen(false);
      router.refresh();
    });
  return (
    <div className="flex shrink-0 flex-col items-end">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${name}: change roles`}
        onClick={() => (setOpen((o) => !o), setAsking(null), setError(null))}
        className={`${iconBtn} ${open ? "ring-thunder-blue" : ""}`}
      >
        <GearIcon className="size-5" />
      </button>
      {open && (
        <div className="mt-1 w-64 max-w-[80vw] space-y-1 rounded-xl bg-zinc-50 p-2 text-sm ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10">
          {actions.map((a) =>
            asking === a.key ? (
              <div key={a.key} className="space-y-2 rounded-lg bg-white p-2 dark:bg-zinc-900">
                <p className="text-xs">{a.ask}</p>
                <div className="flex justify-end gap-2 text-xs">
                  <button type="button" onClick={() => setAsking(null)} className="rounded-full px-2.5 py-1 ring-1 ring-zinc-950/10 dark:ring-white/15">
                    Keep
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(a)}
                    className="rounded-full bg-red-600 px-2.5 py-1 font-semibold text-white disabled:opacity-50"
                  >
                    {busy ? "Removing…" : "Remove"}
                  </button>
                </div>
              </div>
            ) : (
              <button
                key={a.key}
                type="button"
                disabled={busy}
                onClick={() => (a.ask ? setAsking(a.key) : run(a))}
                className={`block w-full rounded-lg px-2 py-1.5 text-left font-medium hover:bg-white dark:hover:bg-zinc-900 ${
                  a.danger ? "text-red-600 dark:text-red-400" : "text-thunder-blue dark:text-blue-300"
                }`}
              >
                {a.label}
              </button>
            ),
          )}
          {error && <p className="px-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
      )}
    </div>
  );
}


// Admins: pick a person (yourself, its staff, or someone new by name and cell) to make a Director of Officials or Director of
// Scores.
export function AssignerForm({ org, options, area, onDone }: { org: string; options: Person[]; area: NamedRole; onDone?: () => void }) {
  const router = useRouter();
  const [pick, setPick] = useState("");
  const [person, setPerson] = useState({ first: "", last: "", cell: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const id = await chosenId(org, pick, person, setError);
          if (!id) return;
          const r = await setAssigner(org, id, true, area);
          if (!r.ok) return setError(r.message);
          onDone?.();
          router.refresh();
        });
      }}
    >
      <PersonPicker
        options={options}
        pick={pick}
        setPick={setPick}
        person={person}
        setPerson={setPerson}
        prompt={`Pick a person to make a ${NAMED_ROLE[area]}…`}
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={busy || !pick}
          className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900"
        >
          Make {NAMED_ROLE[area]}
        </button>
        {onDone && (
          <button type="button" onClick={onDone} className="text-sm text-zinc-500">
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}




// Add (pick a person) or edit (a Director's areas). Saving with no areas removes the Director role.
function DirectorForm({
  org,
  orgName,
  areas,
  options,
  person,
  onDone,
}: {
  org: string;
  orgName?: string;
  areas: AreaOption[];
  options?: { id: string; name: string }[];
  person?: Director;
  onDone: () => void;
}) {
  const router = useRouter();
  const [pick, setPick] = useState(person?.id ?? "");
  const [newPerson, setNewPerson] = useState({ first: "", last: "", cell: "" });
  const [chosen, setChosen] = useState<string[]>(person?.areas ?? []);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [confirm, confirmDialog] = useConfirm();

  const save = (list: string[]) =>
    start(async () => {
      setError(null);
      const id = await chosenId(org, pick, newPerson, setError);
      if (!id) return;
      const r = await setDirectorAreas(org, id, list);
      if (!r.ok) return setError(r.message);
      onDone();
      router.refresh();
    });

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save(chosen);
      }}
    >
      {options && (
        <PersonPicker
          options={options}
          pick={pick}
          setPick={setPick}
          person={newPerson}
          setPerson={setNewPerson}
          prompt="Pick a person…"
        />
      )}
      <StaffRolePicker areas={areas} chosen={chosen} setChosen={setChosen} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy || !pick || !chosen.length}
          className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900"
        >
          Save
        </button>
        <button type="button" onClick={onDone} className="text-sm text-zinc-500">
          Cancel
        </button>
        {person && (
          <button
            type="button"
            disabled={busy}
            className="ml-auto text-sm font-medium text-red-600 hover:underline"
            onClick={async () => {
              if (
                await confirm({
                  title: `Remove ${person.name} as Director?`,
                  message: `${person.name} won't be a Director of ${orgName} any more (their other roles stay).`,
                  confirmLabel: "Remove",
                })
              )
                save([]);
            }}
          >
            Remove Director
          </button>
        )}
      </div>
      {confirmDialog}
    </form>
  );
}

export const NEW_PERSON = "new";
export type NewPerson = { first: string; last: string; cell: string };

// Pick someone from the list, or New person… (first, last, cell; their login is found by cell or made).
export function PersonPicker({
  options,
  pick,
  setPick,
  person,
  setPerson,
  prompt,
}: {
  options: Person[];
  pick: string;
  setPick: (v: string) => void;
  person: NewPerson;
  setPerson: (p: NewPerson) => void;
  prompt: string;
}) {
  return (
    <>
      <select className={`${inputCls} py-2`} value={pick} onChange={(e) => setPick(e.target.value)} autoFocus>
        <option value="" disabled>
          {prompt}
        </option>
        <option value={NEW_PERSON}>New person…</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.me ? `Myself (${o.name})` : o.name}
          </option>
        ))}
      </select>
      {pick === NEW_PERSON && (
        <div className="grid grid-cols-2 gap-2">
          <input
            className={inputCls}
            placeholder="First name"
            value={person.first}
            onChange={(e) => setPerson({ ...person, first: e.target.value })}
          />
          <input
            className={inputCls}
            placeholder="Last name"
            value={person.last}
            onChange={(e) => setPerson({ ...person, last: e.target.value })}
          />
          <input
            className={`${inputCls} col-span-2`}
            type="tel"
            inputMode="tel"
            placeholder="Cell (423) 555-0123"
            value={person.cell}
            onChange={(e) => setPerson({ ...person, cell: e.target.value })}
          />
        </div>
      )}
    </>
  );
}

// The person to give the role to: the one picked, or the new person (made first on the server).
async function chosenId(org: string, pick: string, person: NewPerson, onError: (m: string) => void): Promise<string | null> {
  if (pick !== NEW_PERSON) return pick;
  const r = await addPerson(org, person);
  if (!r.ok) {
    onError(r.message);
    return null;
  }
  return r.coachId;
}

// The roles, by Director (lib/staff-roles.ts): ticking a Director ticks every staff role under them; or tick just one.
// Only what the organization offers.
export function StaffRolePicker({ areas, chosen, setChosen }: { areas: AreaOption[]; chosen: string[]; setChosen: (f: (c: string[]) => string[]) => void }) {
  const offered = new Set(areas.map((a) => a.key));
  const covers = (k: string) => areas.find((a) => a.key === k)?.covers;
  const toggle = (keys: string[], on: boolean) => setChosen((c) => (on ? [...new Set([...c, ...keys])] : c.filter((x) => !keys.includes(x))));
  return (
    <fieldset className="grid gap-2.5">
      <legend className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Roles</legend>
      {STAFF_GROUPS.map((g) => {
        const keys = groupAreas(g).filter((k) => offered.has(k));
        if (!keys.length) return null;
        const roles = g.roles.map((r) => ({ ...r, keys: r.areas.filter((k) => offered.has(k)) })).filter((r) => r.keys.length);
        return (
          <div key={g.key} className="grid gap-1">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4" checked={keys.every((k) => chosen.includes(k))} onChange={(e) => toggle(keys, e.target.checked)} />
              <span>
                <span className="font-semibold">{g.director}</span>{" "}
                <span className="text-zinc-500">({roles.length ? "everything below" : covers(keys[0])})</span>
              </span>
            </label>
            {roles.length > 0 && (
              <div className="ml-2 grid gap-1 border-l border-zinc-200 pl-4 dark:border-white/10">
                {roles.map((r) => (
                  <label key={r.key} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-0.5 size-4" checked={r.keys.every((k) => chosen.includes(k))} onChange={(e) => toggle(r.keys, e.target.checked)} />
                    <span>
                      <span className="font-medium">{r.name}</span> <span className="text-zinc-500">({covers(r.keys[0])})</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}

// The Staff card's + (SPEC.md section 2, Staff roles): opens right in the card. Pick a person (or a new one), then Owner
// (Owners only: everything, choosing Owners too), Admin (everything but Owners and removing Admins), or the Directors and
// staff roles to give them.
export const STAFF_ADD = "staff-add";
export function StaffAddForm({
  org,
  areas,
  options,
  ownerOptions,
  canAddOwners,
  directorsOn = true,
  extra,
}: {
  org: string;
  areas: AreaOption[];
  options: Person[]; // who can be given roles (not its Owners)
  ownerOptions: Person[]; // who can be made an Owner
  canAddOwners: boolean;
  directorsOn?: boolean;
  extra?: ReactNode; // Thunder: New user (login only)
}) {
  const router = useRouter();
  const [owner, setOwnerOn] = useState(false);
  const [admin, setAdminOn] = useState(false);
  const [pick, setPick] = useState("");
  const [newPerson, setNewPerson] = useState({ first: "", last: "", cell: "" });
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const people = owner ? ownerOptions : options;
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const id = await chosenId(org, pick, newPerson, setError);
          if (!id) return;
          const r = owner ? await setOwner(org, id, true) : admin ? await setAdmin(org, id, true) : await setDirectorAreas(org, id, chosen);
          if (!r.ok) return setError(r.message);
          setPick("");
          setChosen([]);
          setOwnerOn(false);
          setAdminOn(false);
          closeCardPanel(STAFF_ADD);
          router.refresh();
        });
      }}
    >
      <PersonPicker options={people} pick={pick} setPick={setPick} person={newPerson} setPerson={setNewPerson} prompt="Pick a person…" />
      {canAddOwners && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" checked={owner} onChange={(e) => setOwnerOn(e.target.checked)} />
          <span>
            <span className="font-semibold">Owner</span> <span className="text-zinc-500">(everything, including choosing Owners)</span>
          </span>
        </label>
      )}
      {!owner && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" checked={admin} onChange={(e) => setAdminOn(e.target.checked)} />
          <span>
            <span className="font-semibold">Admin</span> <span className="text-zinc-500">(everything but adding or removing Owners and removing Admins)</span>
          </span>
        </label>
      )}
      {!owner && !admin && directorsOn && <StaffRolePicker areas={areas} chosen={chosen} setChosen={setChosen} />}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy || !pick || (!owner && !admin && !chosen.length)}
          className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900"
        >
          Save
        </button>
        <button type="button" onClick={() => closeCardPanel(STAFF_ADD)} className="text-sm text-zinc-500">
          Cancel
        </button>
        {extra && <span className="ml-auto">{extra}</span>}
      </div>
    </form>
  );
}
