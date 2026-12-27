"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AddIcon, CardPanel, closeCardPanel } from "@/app/CardIcons";
import SubCard from "@/app/SubCard";
import type { DiscountGroup, DiscountSettings, DiscountTier } from "@/lib/registration-discounts";
import { addMemberAction, removeGroupAction, removeMemberAction, removeTierAction, saveGroupAction, saveTierAction } from "./actions";

// Home → Discounts (Earl, Dec 26): team-count tiers and Discount Groups, each a card with a round + that expands its form.
const btn = "rounded-full bg-thunder-blue px-3 py-1 text-xs font-semibold text-white disabled:opacity-50";
const quiet = "px-1 text-xs font-medium text-zinc-500 hover:text-zinc-800 disabled:opacity-50 dark:hover:text-zinc-200";
const field = "rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-white/15 dark:bg-zinc-900";
const panel = "rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10";
const when = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

function useAct() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<{ ok: boolean; message?: string }>, done?: () => void) => {
    setBusy(true);
    setError(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) setError(r.message ?? "Please try again.");
    else {
      done?.();
      router.refresh();
    }
  };
  return { busy, error, act };
}

const Err = ({ e }: { e: string | null }) => (e ? <p className="text-xs font-medium text-red-600">{e}</p> : null);

export default function DiscountsList({
  org,
  settings,
  viewOnly,
  tierAdd,
  groupAdd,
}: {
  org: string;
  settings: DiscountSettings;
  viewOnly: boolean;
  tierAdd: string;
  groupAdd: string;
}) {
  const { tiers, groups, orgChoices } = settings;
  return (
    <div className="space-y-3">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Discounts on team registrations, for every League and Tournament. When both a team-count tier and a group fit, the better one is used, never both.
      </p>

      <SubCard title="Team-count discounts" count={tiers.length || undefined} open action={viewOnly ? undefined : <AddIcon id={tierAdd} label="Add a team-count discount" />}>
        <div className="space-y-2 px-4 pb-3">
          {!viewOnly && (
            <CardPanel id={tierAdd} className="pb-1">
              <TierForm org={org} onDone={() => closeCardPanel(tierAdd)} />
            </CardPanel>
          )}
          <p className="text-xs text-zinc-500">Counts the teams paid in one checkout. The highest tier reached applies to every team in it.</p>
          {tiers.length === 0 ? (
            <p className="text-sm text-zinc-500">None yet.{viewOnly ? "" : " Tap + to add one."}</p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-white/5">
              {tiers.map((t) => (
                <TierRow key={t.id} org={org} t={t} viewOnly={viewOnly} />
              ))}
            </ul>
          )}
        </div>
      </SubCard>

      <SubCard title="Discount Groups" count={groups.length || undefined} open action={viewOnly ? undefined : <AddIcon id={groupAdd} label="Add a Discount Group" />}>
        <div className="space-y-2 px-4 pb-3">
          {!viewOnly && (
            <CardPanel id={groupAdd} className="pb-1">
              <GroupForm org={org} onDone={() => closeCardPanel(groupAdd)} />
            </CardPanel>
          )}
          <p className="text-xs text-zinc-500">A percent off every registration for the organizations in the group. Each organization is in one group at most.</p>
          {groups.length === 0 ? (
            <p className="text-sm text-zinc-500">None yet.{viewOnly ? "" : " Tap + to add one."}</p>
          ) : (
            groups.map((g) => <GroupCard key={g.id} org={org} g={g} choices={orgChoices} viewOnly={viewOnly} />)
          )}
        </div>
      </SubCard>
    </div>
  );
}

function TierForm({ org, onDone }: { org: string; onDone: () => void }) {
  const [teams, setTeams] = useState("");
  const [percent, setPercent] = useState("");
  const { busy, error, act } = useAct();
  return (
    <form
      className={`${panel} space-y-2`}
      onSubmit={(e) => {
        e.preventDefault();
        act(
          () => saveTierAction(org, teams, percent),
          () => {
            setTeams("");
            setPercent("");
            onDone();
          },
        );
      }}
    >
      <p className="text-sm font-semibold">Add a team-count discount</p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input className={`${field} w-16`} inputMode="numeric" aria-label="Teams" placeholder="3" value={teams} onChange={(e) => setTeams(e.target.value)} />
        <span>or more teams →</span>
        <input className={`${field} w-16`} inputMode="numeric" aria-label="Percent off" placeholder="10" value={percent} onChange={(e) => setPercent(e.target.value)} />
        <span>% off</span>
      </div>
      <Err e={error} />
      <button type="submit" className={btn} disabled={busy || !teams || !percent}>
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

function TierRow({ org, t, viewOnly }: { org: string; t: DiscountTier; viewOnly: boolean }) {
  const { busy, error, act } = useAct();
  return (
    <li className="py-2">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">
            {t.minTeams}+ teams: {t.percent}% off
          </p>
          <p className="text-xs text-zinc-500">
            Set by {t.setBy} · {when(t.setAt)}
          </p>
        </div>
        {!viewOnly && (
          <button
            type="button"
            className={quiet}
            disabled={busy}
            onClick={() => confirm(`Remove the ${t.minTeams}+ teams discount?`) && act(() => removeTierAction(org, t.id))}
          >
            Remove
          </button>
        )}
      </div>
      <Err e={error} />
    </li>
  );
}

function GroupForm({ org, g, onDone }: { org: string; g?: DiscountGroup; onDone: () => void }) {
  const [name, setName] = useState(g?.name ?? "");
  const [percent, setPercent] = useState(g ? String(g.percent) : "");
  const { busy, error, act } = useAct();
  return (
    <form
      className={`${panel} space-y-2`}
      onSubmit={(e) => {
        e.preventDefault();
        act(
          () => saveGroupAction(org, g?.id ?? null, name, percent),
          () => {
            if (!g) {
              setName("");
              setPercent("");
            }
            onDone();
          },
        );
      }}
    >
      <p className="text-sm font-semibold">{g ? `Change ${g.name}` : "Add a Discount Group"}</p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input className={`${field} min-w-0 flex-1`} maxLength={60} aria-label="Group name" placeholder="Partner clubs" value={name} onChange={(e) => setName(e.target.value)} />
        <input className={`${field} w-16`} inputMode="numeric" aria-label="Percent off" placeholder="20" value={percent} onChange={(e) => setPercent(e.target.value)} />
        <span>% off</span>
      </div>
      <Err e={error} />
      <div className="flex items-center gap-3">
        <button type="submit" className={btn} disabled={busy || !name.trim() || !percent}>
          {busy ? "Saving…" : "Save"}
        </button>
        {g && (
          <button type="button" className={quiet} onClick={onDone}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function GroupCard({ org, g, choices, viewOnly }: { org: string; g: DiscountGroup; choices: { slug: string; name: string }[]; viewOnly: boolean }) {
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState("");
  const { busy, error, act } = useAct();
  return (
    <details className="overflow-hidden rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
        <span className="text-sm font-semibold">
          {g.name}: {g.percent}% off
        </span>
        <span className="text-xs text-zinc-500">
          {g.members.length} organization{g.members.length === 1 ? "" : "s"}
        </span>
      </summary>
      <div className="space-y-2 border-t border-zinc-100 px-3 py-2 dark:border-white/5">
        {editing ? (
          <GroupForm org={org} g={g} onDone={() => setEditing(false)} />
        ) : (
          <p className="text-xs text-zinc-500">
            Set by {g.setBy} · {when(g.setAt)}
          </p>
        )}
        {g.members.length === 0 ? (
          <p className="text-sm text-zinc-500">No organizations yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-white/5">
            {g.members.map((m) => (
              <li key={m.org} className="flex items-center justify-between gap-2 py-1.5">
                <div>
                  <p className="text-sm">{m.name}</p>
                  <p className="text-xs text-zinc-500">
                    Added by {m.addedBy} · {when(m.addedAt)}
                  </p>
                </div>
                {!viewOnly && (
                  <button
                    type="button"
                    className={quiet}
                    disabled={busy}
                    onClick={() => confirm(`Take ${m.name} out of ${g.name}?`) && act(() => removeMemberAction(org, m.org))}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!viewOnly && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select className={`${field} min-w-0 flex-1`} aria-label="Organization to add" value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Add an organization…</option>
                {choices.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button type="button" className={btn} disabled={busy || !pick} onClick={() => act(() => addMemberAction(org, g.id, pick), () => setPick(""))}>
                Add
              </button>
            </div>
            <div className="flex items-center gap-3">
              {!editing && (
                <button type="button" className={quiet} onClick={() => setEditing(true)}>
                  Change name or percent
                </button>
              )}
              <button
                type="button"
                className={quiet}
                disabled={busy}
                onClick={() => confirm(`Remove the ${g.name} group? Its organizations go back to regular prices.`) && act(() => removeGroupAction(org, g.id))}
              >
                Remove group
              </button>
            </div>
          </>
        )}
        <Err e={error} />
      </div>
    </details>
  );
}
