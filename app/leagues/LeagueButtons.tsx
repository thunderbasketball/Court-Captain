"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { registerAll, registerTeam, setDayOff, undoRegisterAll, withdrawTeam } from "./actions";
import { registerAllScenicTeams } from "../org/scenic-city/actions";
import { PopUp, Toast, useConfirm } from "../client-ui";
import RegisterChoices from "../org/scenic-city/programs/RegisterChoices";
import StripeInPage, { payInPage } from "../StripeInPage";
import { addCartItem, addCartItems, myCartedTeams } from "../cart/actions";
import { addLabel, addable, closedReason, optionsFor, pickedLine, planChoice, shortDate, type Choice, type ChoiceResult, type ProgramOption } from "@/lib/program-options";
import type { BatchResult, BatchTeam } from "@/lib/scenic-programs";
import type { LastBatch } from "@/lib/register-batches";
import TeamsIncluded from "../TeamsIncluded";
import StepGuide from "../StepGuide";
import { cardFee } from "@/lib/stripe/card-fee";
import { discounted, pickDiscount } from "@/lib/discount-rules";

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

const btn = "shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50";

// Register all of the organization's unregistered teams into a program at once. It first shows what will happen (each
// team, its division and the dates it plays; who is skipped and why) and registers only on OK; then Undo takes them all
// back out. Scenic City (its own program page): the teams it can register there. `allSeason`: a League.
export function RegisterAllButton({
  org,
  programId,
  program,
  count,
  compact = false,
  pick = false,
  preselect,
}: {
  org: string;
  programId: string;
  program: string;
  count: number;
  compact?: boolean; // just "Register ALL", beside the program's line (Home's Register ALL Teams)
  pick?: boolean; // the event's link (Earl, Dec 26): "Pick teams", none checked at first, every grade open
  preselect?: string; // One team (Earl, Dec 27): this team checked at first
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState<(BatchResult & { at: number }) | null>(null);
  return (
    <div className={compact && !msg && !done ? "shrink-0" : "w-full space-y-2 sm:w-auto"}>
      <PopUp
        label={compact ? "Register teams" : pick ? "Pick teams" : `Register ALL unregistered (${count})`}
        title={pick ? `Register teams in ${program}` : `Register ALL in ${program}`}
        className={`${btn} bg-thunder-blue text-white`}
      >
        {(close) => (
          <RegisterAllPreview
            org={org}
            programId={programId}
            program={program}
            pick={pick}
            preselect={preselect}
            close={close}
            done={(r) => {
              setDone({ ...r, at: Date.now() });
              setMsg(`${r.registered.length} registered in ${program}.`);
            }}
            say={setMsg}
          />
        )}
      </PopUp>
      {done && (
        <div className="space-y-1 text-xs">
          {done.teams.map((t) => (
            <p key={t.id} className="text-emerald-700 dark:text-emerald-400">
              ✓ {t.name}: {t.division}
            </p>
          ))}
          {done.skipped.map((x) => (
            <p key={x} className="text-red-600 dark:text-red-400">
              Skipped: {x}
            </p>
          ))}
          {done.batchId && (
            <UndoRegisterAll
              batchId={done.batchId}
              program={program}
              teams={done.teams.length}
              onUndone={(m) => {
                setDone(null);
                setMsg(m);
              }}
            />
          )}
        </div>
      )}
      {msg && <Toast key={msg} message={msg} />}
    </div>
  );
}

// Inside Register all's pop-up: the preview (nothing registered yet), the teams grouped by grade (collapsed; a group's
// check box takes all its teams in or out, expand it to uncheck single teams to leave out this time). A League: each team
// starts as ALL Season (or must pick its dates when that's closed) and can change to its own dates and 2nd Games; the checked
// ones can be changed together. Then Register (and pay) the checked ones, or put them in the cart.
// The event's page (Earl, Dec 27): "Register <organization> Teams", a card that opens straight to its teams with their
// checkboxes (grouped by grade and gender), then Register. Opens only when tapped (`open`: already open).
export function RegisterTeamsCard({
  org,
  name,
  programId,
  program,
  preselect,
  open: startOpen = false,
  add,
  teamsKey,
}: {
  org: string;
  name: string;
  programId: string;
  program: string;
  preselect?: string;
  open?: boolean;
  add?: ReactNode; // its staff: + Add a team (the usual form), right in the card (Earl, Dec 27)
  teamsKey?: string; // changes when a team is added: the list loads again with it
}) {
  const [open, setOpen] = useState(startOpen);
  const [adding, setAdding] = useState(false);
  const [round, setRound] = useState(0); // a fresh list after registering (or adding a team)
  // A team added (the page reloads with a new teamsKey): close the form and load the list again.
  const [seenKey, setSeenKey] = useState(teamsKey);
  if (teamsKey !== seenKey) {
    setSeenKey(teamsKey);
    setAdding(false);
    setOpen(true);
    setRound((n) => n + 1);
  }
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState<BatchResult | null>(null);
  return (
    <section className="rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-900 dark:ring-white/10">
      <div className="flex items-center gap-2 px-5 py-4">
        <button type="button" aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpen(!open)}>
          <span className="font-semibold">Register {name} Teams</span>
          <span aria-hidden className={`text-zinc-400 transition ${open ? "rotate-90" : ""}`}>
            ›
          </span>
        </button>
      </div>
      {open && adding && (
        <div className="space-y-2 px-5 pb-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">Add new team</p>
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="rounded-full px-3 py-1 text-sm font-medium text-zinc-600 ring-1 ring-zinc-950/10 dark:text-zinc-300 dark:ring-white/15"
            >
              ← Back to teams
            </button>
          </div>
          {add}
        </div>
      )}
      {open && !adding && (
        <div className="space-y-3 px-5 pb-5">
          {msg && <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{msg}</p>}
          {done?.teams.map((t) => (
            <p key={t.id} className="text-xs text-emerald-700 dark:text-emerald-400">
              ✓ {t.name}: {t.division}
            </p>
          ))}
          <RegisterAllPreview
            key={round}
            org={org}
            programId={programId}
            program={program}
            pick
            preselect={preselect}
            close={() => setRound((n) => n + 1)}
            done={(r) => {
              setDone(r);
              setMsg(`${r.registered.length} registered in ${program}.`);
            }}
            say={setMsg}
            onAdd={add ? () => setAdding(true) : undefined}
            cartOnly
          />
        </div>
      )}
    </section>
  );
}

function RegisterAllPreview({
  org,
  programId,
  program,
  pick = false,
  preselect,
  close,
  done,
  say,
  onAdd,
  cartOnly = false,
}: {
  org: string;
  programId: string;
  program: string;
  pick?: boolean;
  preselect?: string;
  close: () => void;
  done: (r: BatchResult) => void;
  say: (message: string) => void;
  onAdd?: () => void; // + Add a team, at the left of Cancel and Register (Earl, Dec 27)
  cartOnly?: boolean; // an event's page: only Add to cart; it's all paid from the cart there (Earl, Dec 27)
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [plan, setPlan] = useState<BatchResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [left, setLeft] = useState<Set<string>>(new Set()); // unchecked: left out
  const [carted, setCarted] = useState<string[]>([]); // already in their cart: not listed
  const [open, setOpen] = useState<Set<string>>(new Set()); // grade groups expanded (all collapsed at first)
  const [paying, setPaying] = useState<{ clientSecret: string; account: string } | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({}); // changed from what each starts as
  const [editing, setEditing] = useState<string | null>(null); // whose choice is open ("all": the checked ones together)
  const call = (preview: boolean, only?: string[], mode?: "card" | "later", picks?: Record<string, Choice>) =>
    org === "scenic-city" ? registerAllScenicTeams(programId, preview, only, picks) : registerAll(org, programId, preview, only, mode, payInPage, picks);
  useEffect(() => {
    let live = true;
    Promise.all([call(true), org === "scenic-city" ? Promise.resolve([] as string[]) : myCartedTeams(programId, org)]).then(([full, inCart]) => {
      if (!live) return;
      // Already in their cart: left off the list (named above it), so it can't go in twice (Earl, Dec 27).
      const r = full.ok && inCart.length ? { ...full, teams: full.teams.filter((t) => !inCart.includes(t.id)) } : full;
      if (full.ok && inCart.length) setCarted(full.teams.filter((t) => inCart.includes(t.id)).map((t) => t.name));
      if (r.ok) {
        setPlan(r);
        // Picking: nothing checked yet, every grade open to tick the teams wanted.
        if (pick) {
          setLeft(new Set(r.teams.map((t) => t.id).filter((id) => id !== preselect)));
          setOpen(new Set(groupByGrade(r.teams).map((g) => g.label)));
        }
      } else setErr(r.message);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the pop-up opens
  }, []);
  // Paying: Stripe's form right here; registered once it's paid. Cancel: back to the teams, nothing registered.
  if (paying) return <StripeInPage pay={paying} onCancel={() => setPaying(null)} />;
  if (!plan) return <p className={`text-sm ${err ? "text-red-600 dark:text-red-400" : "text-zinc-500"}`}>{err ?? "Checking your teams…"}</p>;
  const picked = plan.teams.filter((t) => !left.has(t.id));
  const terms = plan.terms ?? null;
  // What each team registers for: what was changed here, else what it starts as (null: it must pick its dates).
  const choiceOf = (t: BatchTeam): Choice | null => choices[t.id] ?? t.choice;
  const optionsOf = (t: BatchTeam) => optionsFor(terms?.options ?? [], t.level); // REC: ALL Season only
  const NONE: Choice = { allSeason: false, days: [] };
  // Its price, and why it can't register as picked (checked again on the server).
  const costOf = (t: BatchTeam): { cents: number; problem: string | null } => {
    if (!terms) return { cents: t.fullCents ?? t.cents ?? 0, problem: null }; // its price before any discount
    const c = choiceOf(t);
    if (!c) return { cents: 0, problem: "Pick its dates." };
    const p = planChoice(optionsOf(t), terms.gameDates, NONE, c);
    if ("error" in p) return { cents: 0, problem: p.error };
    return { cents: p.newFeeCents, problem: closedReason(optionsOf(t), terms.gameDates, NONE, c, terms.today) };
  };
  const full = picked.reduce((n, t) => n + costOf(t).cents, 0);
  // Registration discounts for the teams left checked (the better of the team-count tier and the group; the server works
  // it out again on registering).
  const discount = pickDiscount(plan.discountRules, picked.filter((t) => costOf(t).cents > 0).length);
  const saved = discount ? picked.reduce((n, t) => n + costOf(t).cents - discounted(costOf(t).cents, discount.percent), 0) : 0;
  const sub = full - saved;
  const problems = picked.filter((t) => costOf(t).problem).length;
  const changed = Object.fromEntries(picked.flatMap((t) => (choiceOf(t) && terms ? [[t.id, choiceOf(t)!] as const] : [])));
  const comp = picked.filter((t) => t.level !== "REC");
  const cartable = sub > 0 && org !== "scenic-city"; // any organization (Thunder too), any event (Earl, Dec 27)
  const toCart = cartOnly && cartable; // only Add to cart: paid from the cart
  const setChoice = (ids: string[], c: Choice) =>
    setChoices((s) => ({
      ...s,
      ...Object.fromEntries(
        plan.teams
          .filter((t) => ids.includes(t.id) && t.level !== "REC") // REC: ALL Season only
          .map((t) => [t.id, c]),
      ),
    }));
  const payLaterOk = "payLaterOk" in plan && plan.payLaterOk === true; // a Pay later organization may also pay later
  const payTotal = sub + (plan.payer === "team" ? cardFee(sub) : 0);
  const flip = (id: string) =>
    setLeft((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  // The dates: shown once when every team plays the same ones (ALL Season), else under each team.
  const key = (t: BatchTeam) => `${t.dates.join(",")}|${t.bracket}`;
  const same = plan.teams.length > 0 && plan.teams.every((t) => key(t) === key(plan.teams[0]));
  const dates = (t: BatchTeam) => (
    <span className="flex flex-wrap gap-1">
      {t.dates.map((d) => (
        <span key={d} className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          {shortDate(d)}
        </span>
      ))}
      {t.bracket && (
        <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800 dark:bg-violet-500/15 dark:text-violet-300">
          Brackets
        </span>
      )}
    </span>
  );
  return (
    <div className="space-y-3 text-sm">
      {plan.teams.length > 0 && (
        <StepGuide name="register-all" step={1} total={plan.payer && !toCart ? 2 : 1} title="Pick your teams">
          {pick ? "Check each team that will play" : "Every team that can register is checked. Uncheck any to leave out"}{terms ? ", change what a COMP team registers for (REC teams are ALL Season; they can sit out dates in Schedule requests)" : ""}, then tap{" "}
          {toCart ? "Add to cart at the bottom. Pay for everything from Your cart." : <>Register{cartable ? " (or Add to cart)" : ""} at the bottom.</>}
          {plan.payer && !toCart ? ` Pay${payLaterOk ? " now" : ""} opens Stripe's secure card page (step 2).` : ""}
          {payLaterOk && plan.payer && !toCart ? " Pay later registers them now and emails the invoice." : ""}
        </StepGuide>
      )}
      {plan.teams.length ? (
        <p>
          <span className="font-semibold">
            {plan.teams.length} team{plan.teams.length === 1 ? "" : "s"}
          </span>{" "}
          can be registered in {program}.{" "}
          {pick
            ? "Check the teams you want to register (or a grade's box for all its teams)."
            : "Uncheck a grade, or tap it to uncheck single teams, to leave them out this time."}{" "}
          {toCart ? "Nothing is registered until it's paid from your cart." : "Nothing is registered until you tap Register."}
        </p>
      ) : (
        <p>{carted.length ? "No other teams can be registered." : "No teams can be registered."}</p>
      )}
      {carted.length > 0 && (
        <p className="text-xs text-zinc-500">
          Already in your cart (pay for {carted.length === 1 ? "it" : "them"} there): {carted.join(", ")}.
        </p>
      )}
      {/* The checked COMP teams together: the same picks for all of them. */}
      {terms && comp.length > 1 && (
        <div className="rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
          <button
            type="button"
            aria-expanded={editing === "all"}
            onClick={() => setEditing(editing === "all" ? null : "all")}
            className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium text-thunder-blue dark:text-blue-400"
          >
            Change what the {comp.length} checked COMP teams register for
            <span className={`text-zinc-400 transition-transform ${editing === "all" ? "rotate-90" : ""}`}>›</span>
          </button>
          {editing === "all" && (
            <div className="px-3 pb-3">
              <RegisterChoices options={terms.options} gameDates={terms.gameDates} today={terms.today} entry={null} onChange={(c) => setChoice(comp.map((t) => t.id), c)} />
            </div>
          )}
        </div>
      )}
      {!terms && same && (plan.teams[0].dates.length > 0 || plan.teams[0].bracket) && (
        <div>
          <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">They play</p>
          {dates(plan.teams[0])}
        </div>
      )}
      {plan.teams.length > 1 && (
        <label className="flex items-center gap-2 px-3 text-xs font-medium text-zinc-600 dark:text-zinc-300">
          <input
            type="checkbox"
            className="size-4 accent-thunder-blue"
            checked={left.size === 0}
            onChange={() => setLeft(left.size === 0 ? new Set(plan.teams.map((t) => t.id)) : new Set())}
          />
          All ({picked.length} of {plan.teams.length} checked)
        </label>
      )}
      {plan.teams.length > 0 && (
        <ul className="max-h-[50vh] divide-y divide-zinc-100 overflow-y-auto rounded-lg ring-1 ring-zinc-950/10 dark:divide-white/5 dark:ring-white/10">
          {groupByGrade(plan.teams).map((g) => {
            const on = g.teams.filter((t) => !left.has(t.id)).length;
            const isOpen = open.has(g.label);
            return (
              <li key={g.label}>
                <div className="flex items-center gap-3 bg-zinc-50 px-3 py-2 dark:bg-white/5">
                  <GroupBox
                    on={on}
                    of={g.teams.length}
                    label={g.label}
                    onChange={() =>
                      setLeft((s) => {
                        const n = new Set(s);
                        for (const t of g.teams) {
                          if (on === g.teams.length) n.add(t.id);
                          else n.delete(t.id);
                        }
                        return n;
                      })
                    }
                  />
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setOpen((s) => {
                        const n = new Set(s);
                        if (n.has(g.label)) n.delete(g.label);
                        else n.add(g.label);
                        return n;
                      })
                    }
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold">{g.label}</span>
                      <span className="block text-xs text-zinc-500">
                        {on === g.teams.length ? `${on} team${on === 1 ? "" : "s"}` : `${on} of ${g.teams.length} checked`}
                      </span>
                    </span>
                    <span className={`shrink-0 text-zinc-400 transition-transform ${isOpen ? "rotate-90" : ""}`}>›</span>
                  </button>
                </div>
                {isOpen && (
                  <ul className="divide-y divide-zinc-100 dark:divide-white/5">
                    {g.teams.map((t) => (
                      <li key={t.id}>
                        {/* Register ALL: an unchecked team is left out (dimmed, struck through). Picking: just a checkbox. */}
                        <label className={`flex cursor-pointer items-start gap-3 py-2 pr-3 pl-9 ${!pick && left.has(t.id) ? "opacity-50" : ""}`}>
                          <input
                            type="checkbox"
                            className="mt-0.5 size-4 shrink-0 accent-thunder-blue"
                            checked={!left.has(t.id)}
                            onChange={() => flip(t.id)}
                          />
                          <span className="min-w-0">
                            <span className={`block font-medium ${!pick && left.has(t.id) ? "line-through" : ""}`}>{t.name}</span>
                            <span className="block text-xs text-zinc-500">{!pick && left.has(t.id) ? "Left out this time" : t.division}</span>
                            {!terms && !same && <span className="mt-1 block">{dates(t)}</span>}
                          </span>
                        </label>
                        {terms && !left.has(t.id) && (
                          <div className="pr-3 pb-2 pl-16">
                            <div className="flex items-baseline justify-between gap-3 text-xs">
                              <span className={costOf(t).problem ? "font-medium text-red-600 dark:text-red-400" : "text-zinc-600 dark:text-zinc-300"}>
                                {costOf(t).problem ?? pickedLine(choiceOf(t)!)}
                              </span>
                              <span className="shrink-0 tabular-nums">
                                {!costOf(t).problem && money(costOf(t).cents)}{" "}
                                {t.level !== "REC" && (
                                  <button type="button" onClick={() => setEditing(editing === t.id ? null : t.id)} className="font-medium text-thunder-blue dark:text-blue-400">
                                    {editing === t.id ? "Done" : choiceOf(t) ? "Change" : "Pick dates"}
                                  </button>
                                )}
                              </span>
                            </div>
                            {editing === t.id && (
                              <div className="mt-2">
                                <RegisterChoices
                                  options={optionsOf(t)}
                                  gameDates={terms.gameDates}
                                  today={terms.today}
                                  entry={null}
                                  initial={choiceOf(t) ?? undefined}
                                  onChange={(c) => setChoice([t.id], c)}
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {plan.skipped.length > 0 && (
        <div className="space-y-0.5 text-xs text-red-600 dark:text-red-400">
          <p className="font-semibold">Won&apos;t be registered ({plan.skipped.length}):</p>
          {plan.skipped.map((x) => (
            <p key={x}>{x}</p>
          ))}
        </div>
      )}
      {saved > 0 && discount && (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">
          {money(full)} for {picked.length} team{picked.length === 1 ? "" : "s"} · <strong>{discount.label}</strong>: −{money(saved)}
        </p>
      )}
      {/* Paid by card first: the checked teams' total (with the card fee when it's added for the team). */}
      {toCart && picked.length > 0 && (
        <p className="rounded-xl bg-indigo-50 px-3 py-2 text-sm text-indigo-900 dark:bg-indigo-500/10 dark:text-indigo-200">
          <strong>{money(sub)}</strong> for {picked.length} team{picked.length === 1 ? "" : "s"} goes in your cart. Pay for it there; the teams are registered once it&apos;s paid.
        </p>
      )}
      {plan.payer && !toCart && picked.length > 0 && (
        <p className="rounded-xl bg-indigo-50 px-3 py-2 text-sm text-indigo-900 dark:bg-indigo-500/10 dark:text-indigo-200">
          {payLaterOk ? "Pay " : "You'll pay "}
          <strong>{money(payTotal)}</strong> by card {payLaterOk ? "now" : "next"}
          {plan.payer === "team" && sub > 0 ? ` (${money(sub)} + card processing)` : ""}. The teams are registered once it&apos;s
          paid.
          {payLaterOk && ` Or Pay later: they register now and the invoice (${money(sub)}, due in 30 days) is emailed (check Spam if you don't see it).`}
        </p>
      )}
      {/* No card payment now (Pay later, or the League isn't taking cards): the fees, and an invoice is emailed. */}
      {!plan.payer && !toCart && picked.length > 0 && sub > 0 && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          Fees: <strong>{money(sub)}</strong> ({picked.length} team{picked.length === 1 ? "" : "s"}). The teams register now and you&apos;ll get an
          invoice by email to pay later (check Spam if you don&apos;t see it; it&apos;s also under Invoices on your Home).
        </p>
      )}
      {err && <p className="text-sm text-red-600 dark:text-red-400">{err}</p>}
      {problems > 0 && (
        <p className="text-sm font-medium text-red-600 dark:text-red-400">
          {problems} checked team{problems === 1 ? "" : "s"} can&apos;t register as picked: open {problems === 1 ? "its" : "their"} grade to change or uncheck{" "}
          {problems === 1 ? "it" : "them"}.
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            className="mr-auto flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-thunder-blue ring-1 ring-thunder-blue/40"
          >
            <span aria-hidden className="flex size-5 items-center justify-center rounded-full bg-thunder-blue text-white">
              +
            </span>
            Add new team
          </button>
        )}
        {cartable && (
          <button
            type="button"
            disabled={busy || !picked.length || problems > 0}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold disabled:opacity-50 ${toCart ? "order-last bg-thunder-blue text-white" : "text-thunder-blue ring-1 ring-thunder-blue/40 dark:text-blue-400"}`}
            onClick={() =>
              start(async () => {
                const r = await addCartItems(programId, org, picked.map((t) => ({ id: t.id, choice: choiceOf(t) })));
                if (!r.ok) return setErr(r.message);
                close();
                say(
                  `${r.added} team${r.added === 1 ? "" : "s"} in your cart. Nothing is registered until you pay.${r.refused.length ? ` Not added: ${r.refused.join(" ")}` : ""}`,
                );
                router.refresh();
              })
            }
          >
            Add {picked.length} to cart
          </button>
        )}
        <button type="button" onClick={close} className="rounded-full px-3.5 py-1.5 text-sm font-medium text-zinc-600 ring-1 ring-zinc-950/10 dark:text-zinc-300 dark:ring-white/15">
          Cancel
        </button>
        {plan.teams.length > 0 && payLaterOk && plan.payer && !toCart && (
          // A Pay later organization: register now and pay later (its invoice says PAY LATER).
          <button
            type="button"
            disabled={busy || !picked.length || problems > 0}
            className="rounded-full px-3.5 py-1.5 text-sm font-semibold text-thunder-blue ring-1 ring-thunder-blue/40 disabled:opacity-50"
            onClick={() =>
              start(async () => {
                const r = await call(false, picked.map((t) => t.id), "later", changed);
                if (!r.ok) return setErr(r.message);
                close();
                done(r);
                router.refresh();
              })
            }
          >
            Register {picked.length} · Pay later
          </button>
        )}
        {plan.teams.length > 0 && !toCart && (
          <button
            type="button"
            disabled={busy || !picked.length || problems > 0}
            className="rounded-full bg-thunder-blue px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
            onClick={() =>
              start(async () => {
                const r = await call(false, picked.map((t) => t.id), payLaterOk ? "card" : undefined, changed);
                if (!r.ok) return setErr(r.message);
                if ("payInPage" in r && r.payInPage) return setPaying(r.payInPage as { clientSecret: string; account: string }); // Stripe's form right here
                if ("pay" in r && typeof r.pay === "string") {
                  window.location.href = r.pay; // to Stripe Checkout; back here once paid (or cancelled)
                  return;
                }
                close();
                done(r);
                router.refresh();
              })
            }
          >
            {busy ? (plan.payer ? "Opening payment…" : "Registering…") : plan.payer ? `Register ${picked.length} · Pay${payLaterOk ? " now" : ""}` : `Register ${picked.length}`}
          </button>
        )}
      </div>
    </div>
  );
}

// Register all's teams grouped by grade (gender, grade and level, e.g. "Boys 1st REC"), in the order they came (youngest
// first). The grade is read from the division ("Boys K–1st · 1st REC · Pool A").
function groupByGrade(teams: BatchTeam[]): { label: string; teams: BatchTeam[] }[] {
  const groups = new Map<string, BatchTeam[]>();
  for (const t of teams) {
    const [div, grade] = t.division.split(" · ");
    const label = grade ? `${div.split(" ")[0]} ${grade}` : t.division || "Other";
    groups.set(label, [...(groups.get(label) ?? []), t]);
  }
  return [...groups].map(([label, teams]) => ({ label, teams }));
}

// A grade group's check box: checked when all its teams are, a dash when some are.
function GroupBox({ on, of, label, onChange }: { on: number; of: number; label: string; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = on > 0 && on < of;
  }, [on, of]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={`All ${label}`}
      className="size-4 shrink-0 accent-thunder-blue"
      checked={on === of}
      onChange={onChange}
    />
  );
}

// Undo a Register all: the teams it registered come back out of the program (any marked paid since stay). Asks first;
// `onUndone` gets the message to show.
export function UndoRegisterAll({
  batchId,
  program,
  teams,
  onUndone,
}: {
  batchId: string;
  program: string;
  teams: number;
  onUndone: (message: string) => void;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  return (
    <>
      <button
        type="button"
        disabled={busy}
        className={`${btn} text-red-600 ring-1 ring-red-600/30`}
        onClick={async () => {
          if (
            !(await confirm({
              title: "Undo Register ALL?",
              message: `The ${teams} team${teams === 1 ? "" : "s"} it registered come out of ${program}. Teams marked paid stay.`,
              confirmLabel: "Undo",
            }))
          )
            return;
          start(async () => {
            const r = await undoRegisterAll(batchId);
            if (!r.ok) return setMsg(r.message);
            onUndone(
              `${r.removed} team${r.removed === 1 ? "" : "s"} taken out of ${program}.` +
                (r.kept.length ? ` Paid, so kept: ${r.kept.join(", ")}.` : ""),
            );
            router.refresh();
          });
        }}
      >
        {busy ? "Undoing…" : "Undo"}
      </button>
      {msg && <Toast key={msg} message={msg} />}
      {confirmDialog}
    </>
  );
}

// The Register tab's last Register all into a program: when and by whom (tap it for its teams), and Undo (while
// registration is open).
export function LastRegisterAll({ batch, program, canUndo }: { batch: LastBatch; program: string; canUndo: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  const at = (t: string) =>
    new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  return (
    <div className="mt-1 flex items-start justify-between gap-2 text-xs text-zinc-500">
      <TeamsIncluded
        names={batch.names}
        summary={
          <>
            Register ALL: {batch.teams} team{batch.teams === 1 ? "" : "s"} · {at(batch.at)} by {batch.by}
            {batch.names.length < batch.teams && ` · ${batch.names.length} still registered`}
          </>
        }
      />
      {canUndo && <UndoRegisterAll batchId={batch.id} program={program} teams={batch.names.length} onUndone={setMsg} />}
      {msg && <Toast key={msg} message={msg} />}
    </div>
  );
}

// Register a team into a program, or withdraw it (asks first).
export function ProgramButton({
  org,
  teamId,
  programId,
  program,
  registered,
}: {
  org: string;
  teamId: string;
  programId: string;
  program: string;
  registered: boolean;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const [paying, setPaying] = useState<{ clientSecret: string; account: string } | null>(null);
  // Paying: Stripe's form right here (full width under the program); registered once it's paid.
  if (paying)
    return (
      <div className="w-full basis-full">
        <StripeInPage pay={paying} onCancel={() => setPaying(null)} />
      </div>
    );
  return (
    <>
      {registered ? (
        <button
          type="button"
          disabled={busy}
          className={`${btn} text-red-600 ring-1 ring-red-600/30`}
          onClick={async () => {
            if (
              !(await confirm({
                title: `Withdraw from ${program}?`,
                message: "Are you sure? The team comes out of its pool.",
                confirmLabel: "Withdraw",
              }))
            )
              return;
            start(async () => {
              const r = await withdrawTeam(org, teamId, programId);
              setMsg(r.ok ? `Withdrawn from ${program}.` : r.message);
              if (r.ok) router.refresh();
            });
          }}
        >
          Withdraw
        </button>
      ) : (
        <button
          type="button"
          disabled={busy}
          className={`${btn} bg-thunder-blue text-white`}
          onClick={() =>
            start(async () => {
              const r = await registerTeam(org, teamId, programId, undefined, undefined, payInPage);
              if (r.ok && r.payInPage) return void setPaying(r.payInPage); // Stripe's form right here
              if (r.ok && r.pay) return void (window.location.href = r.pay); // to Stripe to pay; registered once paid
              setMsg(r.ok ? `Registered: ${r.division}.` : r.message);
              if (r.ok) router.refresh();
            })
          }
        >
          Register
        </button>
      )}
      {msg && <Toast key={msg} message={msg} />}
      {confirmDialog}
    </>
  );
}

// A League: Register (or Add dates, once registered) opens a pop-up to pick ALL Season and/or Single Day dates.
export function RegisterLeagueButton({
  org,
  teamId,
  programId,
  program,
  options,
  gameDates,
  today,
  entry,
  paid,
  noCart = false,
  discount = null,
}: {
  org: string;
  teamId: string;
  programId: string;
  program: string;
  options: ProgramOption[];
  gameDates: string[];
  today: string;
  entry: (Choice & ChoiceResult) | null;
  paid?: boolean; // what it already has is paid (shown when adding)
  noCart?: boolean; // in someone else's cart already: pay now only
  discount?: { percent: number; label: string } | null; // its registration discount (lib/org-leagues teamPrograms)
}) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  // A Pay later organization is asked after picking: pay now by card, or register now and pay later.
  const [asked, setAsked] = useState<{ choice: Choice; cents: number; card: number } | null>(null);
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [paying, setPaying] = useState<{ clientSecret: string; account: string; what: string } | null>(null);
  // Registered: its words follow what's left to add (more dates, a 2nd Game, or both); nothing left: no button.
  const label = entry ? addLabel(addable(options, gameDates, { allSeason: entry.allSeason, days: entry.days }, today)) : "Register";
  if (!label) return msg ? <Toast key={msg} message={msg} /> : null;
  return (
    <>
      <PopUp
        label={label}
        title={entry ? `${label}: ${program}` : `Register for ${program}`}
        className={`${btn} ${entry ? "text-thunder-blue ring-1 ring-thunder-blue/40" : "bg-thunder-blue text-white"}`}
      >
        {(close) =>
          paying ? (
            // Stripe's form right here; registered (or added) once it's paid. Cancel: back to the picks, nothing added.
            <StripeInPage pay={paying} what={paying.what} onCancel={() => setPaying(null)} />
          ) : asked ? (
            <div className="space-y-3">
              <StepGuide name="register-team" step={2} total={2} title="Pay">
                Pay now: Stripe&apos;s secure card page opens (card, Apple Pay or Google Pay). Pay later: your team is registered
                now and the invoice is emailed to you (check Spam if you don&apos;t see it).
              </StepGuide>
              <p className="text-base font-semibold">You&apos;re booking: {pickedLine(asked.choice)}</p>
              <p className="text-sm">
                Fee: <strong>{money(asked.cents)}</strong>
                {asked.card > 0 && <span className="text-zinc-500"> (+ {money(asked.card)} card processing when paid by card)</span>}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  start(async () => {
                    const r = await registerTeam(org, teamId, programId, asked.choice, "card", payInPage);
                    if (!r.ok) return setErr(r.message);
                    if (r.payInPage) return setPaying({ ...r.payInPage, what: pickedLine(asked.choice) });
                    if (r.pay) window.location.href = r.pay; // to Stripe; registered once paid (invoice: PAID)
                  })
                }
                className="w-full rounded-full bg-[#635bff] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                Pay {money(asked.cents + asked.card)} now by card
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  start(async () => {
                    const r = await registerTeam(org, teamId, programId, asked.choice, "later");
                    if (!r.ok) return setErr(r.message);
                    close();
                    setAsked(null);
                    setMsg("Registered. The invoice (Pay later) is emailed (check Spam if you don't see it), and it's under Invoices on your Home.");
                    router.refresh();
                  })
                }
                className="w-full rounded-full px-4 py-2.5 text-sm font-semibold text-thunder-blue ring-1 ring-thunder-blue/40 disabled:opacity-50"
              >
                Pay later (register now, due in 30 days)
              </button>
              <button type="button" onClick={() => setAsked(null)} className="w-full text-sm text-zinc-500">
                ← Back to the options
              </button>
              {err && <p className="text-sm text-red-600 dark:text-red-400">{err}</p>}
            </div>
          ) : (
            <div className="space-y-3">
            <StepGuide name="register-team" step={1} total={2} title={entry ? "Pick dates" : "Pick what to register for"}>
              {entry ? "Tap the Game Days to add, then tap Add to registration." : "Pick ALL Season or the Game Days you want, then tap Register."}{" "}
              With a fee, pay now (step 2) or add it to your cart and pay for several teams together.
            </StepGuide>
            <RegisterChoices
              options={options}
              gameDates={gameDates}
              today={today}
              entry={entry}
              paid={paid}
              discount={discount}
              save={async (choice) => {
                const r = await registerTeam(org, teamId, programId, choice, undefined, payInPage);
                if (!r.ok) return r;
                if (r.payInPage) {
                  setPaying({ ...r.payInPage, what: pickedLine(choice) }); // Stripe's form opens right here
                  return { ok: true as const };
                }
                if (r.choose) {
                  setErr(null);
                  setAsked({ choice, ...r.choose }); // Pay later organization: pay now or later?
                  return { ok: true as const };
                }
                if (r.pay) {
                  window.location.href = r.pay; // to Stripe to pay; registered once paid
                  return { ok: true as const };
                }
                close();
                setMsg(r.division ? `Registered: ${r.division}.` : `Booked: ${pickedLine(choice)}.`);
                router.refresh();
                return { ok: true as const };
              }}
              cart={
                noCart
                  ? undefined
                  : async (choice) => {
                      const r = await addCartItem(programId, { org, orgTeamId: teamId }, choice);
                      if (!r.ok) return r;
                      close();
                      setMsg(`${r.replaced ? "Your cart is updated" : "In your cart"}: ${pickedLine(choice)}. Nothing is booked until you pay.`);
                      router.refresh();
                      return { ok: true as const };
                    }
              }
            />
            </div>
          )
        }
      </PopUp>
      {msg && <Toast key={msg} message={msg} />}
    </>
  );
}

// The dates a registered team plays (and the Brackets), as chips. Managers tap an upcoming one to withdraw from it, or
// tap one they withdrew from to re-enter (asks first). Dates Scenic City took them out of stay crossed out.
export function DateChips({
  org,
  teamId,
  programId,
  perDate,
  bracket,
  today,
  removedBy,
  off,
  teamOff,
  canChange,
  who,
}: {
  org: string;
  teamId: string;
  programId: string;
  perDate: Record<string, 1 | 2>;
  bracket: boolean;
  today: string;
  removedBy: string | null;
  off: Record<string, string>;
  teamOff: string[];
  canChange: boolean;
  who: boolean; // Owners and Admins see who took a team out
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const label = (what: string) => (what === "brackets" ? "the Brackets" : shortDate(what));
  const tap = async (what: string, out: boolean) => {
    if (
      !(await confirm(
        out
          ? {
              title: `Withdraw from ${label(what)}?`,
              message: "The team won't play then. You can re-enter later.",
              confirmLabel: "Withdraw",
            }
          : { title: `Re-enter ${label(what)}?`, message: "The team plays then again.", confirmLabel: "Re-enter" },
      ))
    )
      return;
    start(async () => {
      const r = await setDayOff(org, teamId, programId, what, out);
      setMsg(r.ok ? `${out ? "Withdrawn from" : "Back in"} ${label(what)}.` : r.message);
      if (r.ok) router.refresh();
    });
  };
  const chip = (what: string, text: string, tone: string) => {
    const isOff = !!removedBy || !!off[what];
    const mine = teamOff.includes(what);
    const upcoming = what === "brackets" || what >= today;
    const tappable = canChange && !removedBy && upcoming && (!isOff || mine);
    const cls = `rounded-full px-2 py-0.5 text-xs font-medium ${
      isOff ? "bg-zinc-100 text-zinc-400 line-through dark:bg-zinc-800" : tone
    } ${upcoming ? "" : "opacity-50"} ${tappable ? "cursor-pointer ring-1 ring-transparent hover:ring-zinc-400 disabled:opacity-50" : ""}`;
    const note = isOff ? (mine ? " (withdrew)" : " (removed)") : "";
    return (
      <li key={what}>
        {tappable ? (
          <button type="button" disabled={busy} className={cls} onClick={() => tap(what, !isOff)}>
            {text}
            {note}
          </button>
        ) : (
          <span className={cls} title={who && off[what] && !mine ? `Taken out by ${off[what]}` : undefined}>
            {text}
            {note}
          </span>
        )}
      </li>
    );
  };
  return (
    <>
      <ul className="mt-1 flex flex-wrap gap-1.5">
        {Object.entries(perDate)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, gg]) =>
            chip(
              date,
              `${shortDate(date)} · ${gg}GG`,
              gg === 2
                ? "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200"
                : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
            ),
          )}
        {bracket &&
          chip("brackets", "Brackets", "bg-violet-100 font-semibold text-violet-800 dark:bg-violet-500/15 dark:text-violet-300")}
      </ul>
      {canChange && !removedBy && <p className="mt-1 text-xs text-zinc-500">Tap a date to withdraw from it, or to re-enter.</p>}
      {(removedBy || Object.keys(off).some((k) => !teamOff.includes(k))) && (
        <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">
          {removedBy ? "Taken out at the League level." : "Dates marked (removed) were taken out at the League level."} The team
          can&apos;t re-enter them; only the League&apos;s Admins or Scheduler can restore them.
        </p>
      )}
      {msg && <Toast key={msg} message={msg} />}
      {confirmDialog}
    </>
  );
}
