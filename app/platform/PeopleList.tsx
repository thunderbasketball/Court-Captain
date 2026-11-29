"use client";

// CourtCaptain's People card (lib/platform-people.ts): every login, by last name, with a type chip; filter by type, search
// by name, cell, email, organization or team. Tap a person: their cell, email, when they joined and were last on, and each
// organization they're part of with their type there and its features; 👁 View as to see what they see; Delete (asked
// first, right there) when nothing blocks it. Sort by last name or by last login.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deletePerson } from "./actions";
import type { Person } from "@/lib/platform-people";
import { ViewAsButton } from "../ViewAsButton";

const CHIP: Record<string, string> = {
  Staff: "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900",
  Owner: "bg-indigo-600 text-white",
  Admin: "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200",
  Director: "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200",
  Coach: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200",
  Official: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200",
  Parent: "bg-pink-100 text-pink-800 dark:bg-pink-500/20 dark:text-pink-200",
  Family: "bg-pink-100 text-pink-800 dark:bg-pink-500/20 dark:text-pink-200",
  "Login only": "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
};
const whenTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "never";
const shortWhen = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }) : "never");
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }) : "never";
const cellText = (c: string) => (/^\d{10}$/.test(c) ? `(${c.slice(0, 3)}) ${c.slice(3, 6)}-${c.slice(6)}` : c);

export default function PeopleList({ list, kinds, me }: { list: Person[]; kinds: string[]; me: string }) {
  const [kind, setKind] = useState("");
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<"name" | "login">("name");
  const [asking, setAsking] = useState<string | null>(null); // Delete asked for: confirm right there
  const [note, setNote] = useState<{ tone: "green" | "red"; text: string } | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter();
  const remove = (p: Person) =>
    start(async () => {
      const r = await deletePerson(p.id);
      setAsking(null);
      if (r.ok) {
        setOpen(null);
        setNote({ tone: "green", text: `${p.name}'s login was deleted.` });
        router.refresh();
      } else setNote({ tone: "red", text: r.message });
    });
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (p: Person) => `${p.name} ${p.cell} ${p.email ?? ""} ${p.orgs.map((o) => `${o.name} ${o.types.join(" ")}`).join(" ")}`.toLowerCase();
  const sorted = sort === "login" ? [...list].sort((a, b) => (b.lastLogin ?? "").localeCompare(a.lastLogin ?? "")) : list;
  const shown = sorted.filter((p) => (!kind || p.kind === kind) && words.every((w) => hay(p).includes(w.replace(/\D/g, "").length >= 3 && /^[\d()\s-]+$/.test(w) ? w.replace(/\D/g, "") : w)));
  const count = (k: string) => list.filter((p) => p.kind === k).length;
  return (
    <div className="space-y-3">
      <input
        type="search"
        value={find}
        onChange={(e) => setFind(e.target.value)}
        placeholder="Search name, cell, email, organization or team"
        className="w-full rounded-lg px-3 py-2 text-sm ring-1 ring-zinc-950/15 dark:bg-zinc-900 dark:ring-white/15"
      />
      <div className="flex flex-wrap gap-1.5">
        {["", ...kinds.filter((k) => count(k))].map((k) => (
          <button
            key={k || "all"}
            type="button"
            onClick={() => setKind(k)}
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${kind === k ? "bg-zinc-900 text-white ring-zinc-900 dark:bg-white dark:text-zinc-900" : "ring-zinc-950/15 dark:ring-white/15"}`}
          >
            {k || "All"} ({k ? count(k) : list.length})
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 text-xs">
        <span className="text-zinc-500">Sort:</span>
        {(
          [
            ["name", "Last name"],
            ["login", "Last login"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setSort(k)} className={`rounded-full px-2 py-0.5 font-semibold ring-1 ${sort === k ? "bg-zinc-900 text-white ring-zinc-900 dark:bg-white dark:text-zinc-900" : "ring-zinc-950/15 dark:ring-white/15"}`}>
            {label}
          </button>
        ))}
      </div>
      {note && <p className={`text-sm font-medium ${note.tone === "green" ? "text-emerald-700 dark:text-emerald-300" : "text-red-600"}`}>{note.text}</p>}
      <p className="text-xs text-zinc-500">
        {shown.length} of {list.length}, by {sort === "login" ? "last login (newest first)" : "last name"}. Type: their main role anywhere (Login only: no organization, team or role yet).
      </p>
      <ul className="divide-y divide-zinc-100 dark:divide-white/5">
        {shown.slice(0, 300).map((p) => {
          const on = open === p.id;
          return (
            <li key={p.id} className="py-1.5">
              <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : p.id)} className="flex w-full items-center gap-2 text-left">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                <span className="hidden truncate text-xs text-zinc-500 sm:block">{p.orgs.map((o) => o.name).join(", ")}</span>
                <span className="w-14 shrink-0 text-right text-[11px] text-zinc-500" title="Last login">{shortWhen(p.lastLogin)}</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${CHIP[p.kind]}`}>{p.kind}</span>
              </button>
              {on && (
                <div className="mt-2 space-y-2 rounded-lg bg-zinc-50 p-2.5 text-sm dark:bg-white/5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-zinc-600 dark:text-zinc-300">
                      {cellText(p.cell)}
                      {p.email ? ` · ${p.email}${p.verified ? " ✓" : " (not confirmed)"}` : " · no email"}
                      <br />
                      Last login {whenTime(p.lastLogin)}
                      <br />
                      Joined {when(p.created)} · last on {when(p.lastSeen)}
                    </p>
                    {p.id !== me && <ViewAsButton coachId={p.id} name={p.name} />}
                  </div>
                  {p.orgs.length ? (
                    <ul className="space-y-1.5">
                      {p.orgs.map((o) => (
                        <li key={o.org} className="rounded-md bg-white p-2 ring-1 ring-zinc-950/5 dark:bg-zinc-900 dark:ring-white/10">
                          <span className="font-semibold">{o.name}</span>
                          <span className="block text-xs">{o.types.join(" · ")}</span>
                          {o.features.length > 0 && <span className="block text-[11px] text-zinc-500">Features: {o.features.join(", ")}</span>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-500">Not part of any organization, team or program yet: a login only.</p>
                  )}
                  {/* Delete: asked first, right here; what blocks it is said instead. */}
                  {p.blocker ? (
                    <p className="text-xs text-zinc-500">Can&apos;t be deleted: {p.blocker}</p>
                  ) : asking === p.id ? (
                    <div className="rounded-md bg-red-50 p-2 ring-1 ring-red-200 dark:bg-red-500/10 dark:ring-red-500/30">
                      <p className="text-xs text-red-800 dark:text-red-200">
                        Delete {p.name}&apos;s login for good? Their chats and Support chats go with it. They can sign up again with their cell.
                      </p>
                      <div className="mt-2 flex gap-2">
                        <button type="button" disabled={busy} onClick={() => remove(p)} className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
                          {busy ? "Deleting…" : "Delete login"}
                        </button>
                        <button type="button" disabled={busy} onClick={() => setAsking(null)} className="rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-zinc-950/15 dark:ring-white/15">
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setAsking(p.id)} className="text-xs font-semibold text-red-600 hover:underline">
                      Delete login…
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {shown.length > 300 && <p className="text-xs text-zinc-500">Showing the first 300: search to narrow it.</p>}
    </div>
  );
}
