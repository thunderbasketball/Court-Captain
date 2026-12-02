"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { CenterGym, CenterTeam, CentersView } from "@/lib/centers";
import { CENTER_ROLES, centerAddTeam, centerGear, type CenterRole } from "@/lib/center-names";
import {
  addCenter,
  addCenterDirector,
  addCenterStaff,
  placeTeamsByName,
  removeCenter,
  removeCenterDirector,
  removeCenterStaff,
  renameCenter,
  setCenterGym,
  setTeamCenter,
} from "./org/[slug]/centers/actions";
import { NEW_PERSON, PersonPicker, type NewPerson } from "./DirectorTools";
import { AddIcon, CardPanel, PanelIcon, closeCardPanel, iconBtn } from "./CardIcons";
import { GearIcon } from "./OrgSettings";
import { ViewAsButton } from "./ViewAsButton";
import { ResetLoginButton } from "./ResetLoginButton";
import SubCard from "./SubCard";
import { genderTint, inputCls } from "./ui";

// The Centers card on Home (lib/centers.ts; Director of Centers and Owners, with CourtCenters): + on the card's title adds
// a Center; each Center opens to its teams, each with a Center picker to move it; its gear renames or removes it. Teams
// in no Center come first, with Place by name. Each Center lists its gym(s), its Center Directors (they run only its
// teams), and its Scorer and Gate Staff (Game Day at its gym): + adds one. A Center Director sees only their Center,
// and adds its Scorer and Gate Staff.
export const CENTER_ADD = "center-add";
const small = "rounded-lg bg-thunder-blue px-3 py-1.5 text-sm font-semibold text-white hover:bg-thunder-blue-dark disabled:opacity-40";
const ghost =
  "rounded-lg px-3 py-1.5 text-sm font-semibold text-zinc-600 ring-1 ring-zinc-950/10 hover:bg-zinc-50 disabled:opacity-40 dark:text-zinc-300 dark:ring-white/15 dark:hover:bg-white/5";

// `rows`: each Center's teams (key: its id; "" for No Center) as on the Teams card, built on the server; a Center left out
// shows the plain list.
// `adds`: the Centers whose Teams get a + (Add a team, into that Center). `alerts`: those with a team warning (red).
export default function CentersCard({
  org,
  view,
  seesWho,
  rows = {},
  adds = [],
  alerts = [],
  viewAs = null,
  resets = [],
  flat = false,
}: {
  org: string;
  view: CentersView;
  seesWho: boolean;
  rows?: Record<string, ReactNode>;
  adds?: string[];
  alerts?: string[];
  viewAs?: string | null; // Owners and Admins (their own coach id): 👁 View As on each person
  resets?: string[]; // the people the viewer may Reset (their login; lib/login-reset)
  flat?: boolean; // one Center as its own Home card (a Center Director's): no Center card around it
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; message?: string }>, done: string | ((r: Record<string, unknown>) => string), after?: () => void) =>
    start(async () => {
      const r = (await fn()) as { ok: boolean; message?: string } & Record<string, unknown>;
      setMsg(r.ok ? { ok: true, text: typeof done === "string" ? done : done(r) } : { ok: false, text: r.message ?? "Something went wrong." });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  const placed = (r: Record<string, unknown>) => (r.placed ? ` ${r.placed} team${r.placed === 1 ? "" : "s"} placed by name.` : "");
  const options = view.centers.map((c) => ({ id: c.id, name: c.name }));
  const total = view.centers.reduce((n, c) => n + c.teams.length, 0) + view.unplaced.length;
  const manage = view.manage;

  return (
    <div className="space-y-2">
      {manage && (
        <CardPanel id={CENTER_ADD} className="pb-1">
          <AddForm
            pending={pending}
            onAdd={(name) =>
              run(
                () => addCenter(org, name),
                (r) => `${name} added.${placed(r)}`,
                () => closeCardPanel(CENTER_ADD),
              )
            }
          />
        </CardPanel>
      )}
      {!flat && (
        <p className="text-xs text-zinc-500">
          {view.centers.length} Center{view.centers.length === 1 ? "" : "s"} · {total} team{total === 1 ? "" : "s"}.
          {manage ? " To move a team, open it (↗) → Edit team → Center." : " Add your Center's Scorer and Gate Staff for Game Days at its gym."}
        </p>
      )}
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{msg.text}</p>}
      {view.unplaced.length > 0 && (
        <SubCard title="No Center" count={view.unplaced.length} warn open>
          {manage && view.centers.length > 0 && (
            <button
              type="button"
              className={`${ghost} mb-2`}
              disabled={pending}
              onClick={() =>
                run(
                  () => placeTeamsByName(org),
                  (r) => `Placed by name.${placed(r) || " No team names matched a Center."}`,
                )
              }
            >
              Place by name
            </button>
          )}
          {rows[""] ?? (
            <Teams
              teams={view.unplaced}
              seesWho={seesWho}
              options={options}
              current=""
              pending={pending}
              onMove={(t, c) => run(() => setTeamCenter(org, t.id, c), `${t.name} moved.`)}
            />
          )}
        </SubCard>
      )}
      {view.centers.map((c) => {
        const missing = centerMissing(c);
        const body = (
          <>
            {/* The gear (Director of Centers, top right): its gym, rename and remove. */}
            {manage && (
              <CardPanel id={centerGear(c.id)} className="mb-3 space-y-3 rounded-xl bg-zinc-50 p-3 dark:bg-white/5">
                {
                  <div>
                    <Gyms
                      gyms={c.gyms}
                      choices={manage ? view.gymChoices.filter((g) => !c.gyms.some((x) => x.id === g.id)) : null}
                      pending={pending}
                      onAdd={(g) => run(() => setCenterGym(org, c.id, g.id, true), `${g.name} is now ${c.name}'s gym.`)}
                      onRemove={(g) => run(() => setCenterGym(org, c.id, g.id, false), `${g.name} is no longer ${c.name}'s gym.`)}
                    />
                  </div>
                }
                {
                  <CenterGear
                    name={c.name}
                    empty={!c.teams.length}
                    pending={pending}
                    onRename={(name) => run(() => renameCenter(org, c.id, name), `Renamed ${name}.`)}
                    onRemove={() => run(() => removeCenter(org, c.id), `${c.name} removed.`)}
                  />
                }
              </CardPanel>
            )}
            {/* Staff: its Center Directors, Scorer and Gate Staff. */}
            <div className="mb-2">
              <SubCard
                title="Staff"
                count={c.directors.length + c.staff.length}
                alert={!c.directors.length}
                warn={!c.directors.length || !c.staff.some((x) => x.role === "scores") || !c.staff.some((x) => x.role === "gate")}
              >
                <div className="space-y-3">
                  <People
                    title="Center Director"
                    center={c.name}
                    list={c.directors}
                    people={c.people}
                    seesWho={seesWho}
                    viewAs={viewAs}
                    resets={resets}
                    org={org}
                    editable={manage}
                    pending={pending}
                    onAdd={(person, done) =>
                      run(
                        () => addCenterDirector(org, c.id, person),
                        (r) => `${String(r.name)} is now a Director of ${c.name}.`,
                        done,
                      )
                    }
                    onRemove={(d) => run(() => removeCenterDirector(org, c.id, d.id), `${d.name} is no longer a Director of ${c.name}.`)}
                  />
                  {(["scores", "gate"] as CenterRole[]).map((role) => (
                    <People
                      key={role}
                      title={CENTER_ROLES[role]}
                      center={c.name}
                      list={c.staff.filter((s) => s.role === role)}
                      people={c.people}
                      seesWho={seesWho}
                      viewAs={viewAs}
                    resets={resets}
                    org={org}
                      editable={view.staffing}
                      pending={pending}
                      onAdd={(person, done) =>
                        run(
                          () => addCenterStaff(org, c.id, role, person),
                          (r) => `${String(r.name)} is now ${c.name}'s ${CENTER_ROLES[role]}.`,
                          done,
                        )
                      }
                      onRemove={(d) => run(() => removeCenterStaff(org, c.id, role, d.id), `${d.name} is no longer ${c.name}'s ${CENTER_ROLES[role]}.`)}
                    />
                  ))}
                  {!c.gyms.length && c.staff.length > 0 && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      No gym yet: its Scorer and Gate Staff start once the Director of Centers links its gym.
                    </p>
                  )}
                </div>
              </SubCard>
            </div>
            <SubCard
              title="Teams"
              count={c.teams.length}
              alert={alerts.includes(c.id)}
              warn={!c.teams.length}
              actionWhenOpen
              action={adds.includes(c.id) ? <AddIcon id={centerAddTeam(c.id)} label={`Add a team to ${c.name}`} /> : undefined}
            >
              {rows[c.id] ? (
                rows[c.id]
              ) : c.teams.length ? (
                manage ? (
                  <Teams
                    teams={c.teams}
                    seesWho={seesWho}
                    options={options}
                    current={c.id}
                    pending={pending}
                    onMove={(t, to) => run(() => setTeamCenter(org, t.id, to), `${t.name} moved.`)}
                  />
                ) : (
                  <ul className="space-y-1.5">
                    {c.teams.map((t) => (
                      <li
                        key={t.id}
                        className={`rounded-lg px-3 py-2 text-sm font-medium ring-1 ${genderTint(t.gender) ?? "ring-zinc-950/10 dark:ring-white/10"}`}
                      >
                        {t.name}
                      </li>
                    ))}
                  </ul>
                )
              ) : (
                <p className="text-sm text-zinc-500">{manage ? "No teams yet. Pick this Center on a team to move it here." : "No teams yet."}</p>
              )}
            </SubCard>
          </>
        );
        // A Center Director's own Center is its own Home card: its contents right there, no Center card around them.
        if (flat) return <div key={c.id}>{body}</div>;
        return (
          <SubCard
            key={c.id}
            title={c.name}
            count={c.teams.length}
            alert={alerts.includes(c.id) || !c.directors.length}
            warn={missing.length > 0}
            open={!manage && view.centers.length === 1}
            actionWhenOpen
            action={manage ? <CenterGearIcon id={c.id} name={c.name} /> : undefined}
          >
            {body}
          </SubCard>
        );
      })}
      {!view.centers.length && <p className="text-sm text-zinc-500">No Centers yet. Tap + to add your first.</p>}
    </div>
  );
}

// What a Center still needs (it shows amber until it has them all): a Center Director, a Scorer, Gate Staff and teams.
function centerMissing(c: CentersView["centers"][number]): string[] {
  return [
    !c.directors.length && "Center Director",
    !c.staff.some((s) => s.role === "scores") && "Scorer",
    !c.staff.some((s) => s.role === "gate") && "Gate Staff",
    !c.teams.length && "Teams",
  ].filter((x): x is string => !!x);
}

function AddForm({ pending, onAdd }: { pending: boolean; onAdd: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <form
      className="flex gap-2 pt-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onAdd(name.trim());
      }}
    >
      <input
        className={inputCls}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Center name, e.g. Tyner Community Center"
        maxLength={60}
        aria-label="Center name"
        autoFocus
      />
      <button type="submit" className={small} disabled={pending || name.trim().length < 2}>
        Add
      </button>
    </form>
  );
}

// The Center's gear (its title row): rename, or remove (asks first; its teams go to No Center).
function CenterGear({
  name,
  empty,
  pending,
  onRename,
  onRemove,
}: {
  name: string;
  empty: boolean;
  pending: boolean;
  onRename: (n: string) => void;
  onRemove: () => void;
}) {
  const [value, setValue] = useState(name);
  const [sure, setSure] = useState(false);
  return (
    <div className="space-y-2 border-t border-zinc-200 pt-3 dark:border-white/10">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim() && value.trim() !== name) onRename(value.trim());
        }}
      >
        <input className={inputCls} value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} aria-label="Center name" />
        <button type="submit" className={small} disabled={pending || value.trim().length < 2 || value.trim() === name}>
          Rename
        </button>
      </form>
      {sure ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          Remove {name}?{empty ? "" : " Its teams go to No Center."}
          <button
            type="button"
            className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700"
            disabled={pending}
            onClick={onRemove}
          >
            Remove
          </button>
          <button type="button" className={ghost} onClick={() => setSure(false)}>
            Keep
          </button>
        </p>
      ) : (
        <button type="button" className="text-sm font-semibold text-red-600 hover:underline dark:text-red-400" onClick={() => setSure(true)}>
          Remove this Center
        </button>
      )}
    </div>
  );
}

function Teams({
  teams,
  seesWho,
  options,
  current,
  pending,
  onMove,
}: {
  teams: CenterTeam[];
  seesWho: boolean;
  options: { id: string; name: string }[];
  current: string;
  pending: boolean;
  onMove: (t: CenterTeam, center: string) => void;
}) {
  return (
    <ul className="space-y-1.5">
      {teams.map((t) => (
        <li
          key={t.id}
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 ring-1 ${genderTint(t.gender) ?? "ring-zinc-950/10 dark:ring-white/10"}`}
        >
          <span className="min-w-0 text-sm font-medium">
            {t.name}
            {seesWho && t.by && <span className="block text-xs font-normal text-zinc-500">Placed by {t.by}</span>}
          </span>
          <select
            className="rounded-lg bg-white px-2 py-1.5 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/15"
            value={current}
            disabled={pending}
            aria-label={`Center for ${t.name}`}
            onChange={(e) => onMove(t, e.target.value)}
          >
            <option value="">No Center</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </li>
      ))}
    </ul>
  );
}

// A list of people with one job at a Center (its Directors, Scorer or Gate Staff): × removes one (asks first); + opens a
// picker right here: someone here, or a new person by name and cell (their login is made if new). `editable` false: names only.
type Person = { id: string; name: string; by: string };
function People({
  title,
  center,
  list,
  people,
  seesWho,
  viewAs = null,
  resets = [],
  org,
  editable,
  pending,
  onAdd,
  onRemove,
}: {
  viewAs?: string | null;
  resets?: string[];
  org: string;
  title: string;
  center: string;
  list: Person[];
  people: { id: string; name: string }[];
  seesWho: boolean;
  editable: boolean;
  pending: boolean;
  onAdd: (person: string | NewPerson, done: () => void) => void;
  onRemove: (d: Person) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState("");
  const [person, setPerson] = useState<NewPerson>({
    first: "",
    last: "",
    cell: "",
  });
  const [removing, setRemoving] = useState<string | null>(null);
  const ready = pick === NEW_PERSON ? !!(person.first.trim() && person.last.trim() && person.cell.trim()) : !!pick;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">
          {title}
          {list.length > 1 && !title.endsWith("Staff") ? "s" : ""}
        </span>
        {list.map((d) =>
          removing === d.id ? (
            <span key={d.id} className="flex flex-wrap items-center gap-2 text-sm">
              Remove {d.name}?
              <button
                type="button"
                className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
                disabled={pending}
                onClick={() => onRemove(d)}
              >
                Remove
              </button>
              <button type="button" className="text-xs text-zinc-500" onClick={() => setRemoving(null)}>
                Keep
              </button>
            </span>
          ) : (
            <span key={d.id} className="flex items-center gap-1">
              <span
                className="flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/15"
                title={seesWho ? `Added by ${d.by}` : undefined}
              >
                {d.name}
                {editable && (
                  <button
                    type="button"
                    aria-label={`Remove ${d.name} as ${title} of ${center}`}
                    className="text-zinc-400 hover:text-red-600"
                    onClick={() => setRemoving(d.id)}
                  >
                    ×
                  </button>
                )}
              </span>
              {viewAs && d.id !== viewAs && <ViewAsButton coachId={d.id} name={d.name} />}
              {resets.includes(d.id) && <ResetLoginButton org={org} coachId={d.id} name={d.name} />}
            </span>
          ),
        )}
        {!list.length && <span className="text-xs text-zinc-500">None yet</span>}
        {editable && (
          <button type="button" className="ml-auto text-xs font-semibold text-thunder-blue hover:underline" onClick={() => setAdding((a) => !a)}>
            {adding ? "Cancel" : `＋ ${title}`}
          </button>
        )}
      </div>
      {adding && (
        <form
          className="mt-2 grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            onAdd(pick === NEW_PERSON ? person : pick, () => {
              setAdding(false);
              setPick("");
              setPerson({ first: "", last: "", cell: "" });
            });
          }}
        >
          <PersonPicker options={people} pick={pick} setPick={setPick} person={person} setPerson={setPerson} prompt={`Pick ${center}'s ${title}…`} />
          <button type="submit" className={`${small} justify-self-start`} disabled={pending || !ready}>
            Add {title}
          </button>
        </form>
      )}
    </div>
  );
}

// A Center's gym(s), where its Scorer and Gate Staff work Game Days. `choices` (Director of Centers): the gyms to link;
// null: names only.
function Gyms({
  gyms,
  choices,
  pending,
  onAdd,
  onRemove,
}: {
  gyms: CenterGym[];
  choices: CenterGym[] | null;
  pending: boolean;
  onAdd: (g: CenterGym) => void;
  onRemove: (g: CenterGym) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-semibold">Gym{gyms.length > 1 ? "s" : ""}</span>
      {gyms.map((g) => (
        <span
          key={g.id}
          className="flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/15"
        >
          {g.name}
          {choices && (
            <button type="button" aria-label={`Unlink ${g.name}`} className="text-zinc-400 hover:text-red-600" disabled={pending} onClick={() => onRemove(g)}>
              ×
            </button>
          )}
        </span>
      ))}
      {!gyms.length && <span className="text-xs text-zinc-500">None yet</span>}
      {choices && choices.length > 0 && !gyms.length && (
        <select
          className="ml-auto rounded-lg bg-white px-2 py-1 text-xs ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/15"
          value=""
          disabled={pending}
          aria-label="Link a gym"
          onChange={(e) => {
            const g = choices.find((x) => x.id === e.target.value);
            if (g) onAdd(g);
          }}
        >
          <option value="">＋ Gym…</option>
          {choices.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

// Add a Center from the + menu on the Centers card's title line (when it stands in for the Teams card).
export function AddCenterPanel({ org }: { org: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="space-y-2">
      <AddForm
        pending={pending}
        onAdd={(name) =>
          start(async () => {
            const r = await addCenter(org, name);
            setMsg(
              r.ok
                ? { ok: true, text: `${name} added.${r.placed ? ` ${r.placed} team${r.placed === 1 ? "" : "s"} placed by name.` : ""}` }
                : { ok: false, text: r.message },
            );
            if (r.ok) router.refresh();
          })
        }
      />
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{msg.text}</p>}
    </div>
  );
}

// A Center's gear (Director of Centers): its gym, rename and remove.
export function CenterGearIcon({ id, name }: { id: string; name: string }) {
  return (
    <PanelIcon id={centerGear(id)} label={`${name}: gym, rename or remove`} className={iconBtn}>
      <GearIcon className="size-5" />
    </PanelIcon>
  );
}
