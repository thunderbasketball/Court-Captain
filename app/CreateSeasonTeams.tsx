"use client";
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { SeasonCopyTeam } from "@/lib/org-teams";
import { copyToSeason, seasonTeams } from "./org/[slug]/teams/actions";
import { Alert } from "./client-ui";

// Create teams on a Season's card in Register Teams (Earl, Dec 31): opens in place with the organization's teams from
// other Seasons to copy into this one (same name, gender, grades, level, staff and logo; not players), and a new team
// made right in this Season (`add`, the usual form). The server checks who may and what's copied.
export default function CreateSeasonTeams({ org, season, seasonName, add }: { org: string; season: string; seasonName: string; add: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [list, setList] = useState<SeasonCopyTeam[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<{ tone: "red" | "green"; text: string } | null>(null);
  const [busy, start] = useTransition();
  const load = () =>
    start(async () => {
      setList((await seasonTeams(org, season)) ?? []);
    });
  const toggle = () => {
    if (!open && list === null) load();
    setOpen(!open);
  };
  const copy = () =>
    start(async () => {
      const r = await copyToSeason(org, season, [...picked]);
      if (!r.ok) return setMsg({ tone: "red", text: r.message });
      const parts = [
        r.copied.length ? `${r.copied.length} team${r.copied.length === 1 ? "" : "s"} created in ${seasonName}.` : "",
        ...r.skipped.map((x) => `Not copied: ${x}`),
      ].filter(Boolean);
      setMsg({ tone: r.copied.length ? "green" : "red", text: parts.join(" ") });
      setPicked(new Set());
      setList((await seasonTeams(org, season)) ?? []);
      router.refresh();
    });
  // Grouped by the Season they're in now (Winter 26/27…).
  const groups = new Map<string, SeasonCopyTeam[]>();
  for (const t of list ?? []) groups.set(t.season ?? "No Season", [...(groups.get(t.season ?? "No Season") ?? []), t]);
  return (
    <div className="mx-4 mt-3">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="rounded-full bg-thunder-blue px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-thunder-blue-dark"
      >
        {open ? "Close" : "+ Create teams"}
      </button>
      {open && (
        <div className="mt-3 space-y-3 rounded-xl bg-white p-3 ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          {!adding && (
            <>
              <p className="text-sm font-semibold">Copy current teams to {seasonName}</p>
              <p className="text-xs text-zinc-500">Each keeps its name, gender, grade, level, staff and logo. Players stay with the team they&apos;re on.</p>
              {list === null ? (
                <p className="text-sm text-zinc-500">Loading…</p>
              ) : list.length === 0 ? (
                <p className="text-sm text-zinc-500">No teams in other Seasons to copy.</p>
              ) : (
                [...groups].map(([name, teams]) => (
                  <div key={name}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{name}</p>
                    <ul className="mt-1 space-y-1">
                      {teams.map((t) => (
                        <li key={t.id}>
                          <label className={`flex items-center gap-2 text-sm ${t.copied ? "text-zinc-400" : ""}`}>
                            <input
                              type="checkbox"
                              disabled={t.copied || busy}
                              checked={picked.has(t.id)}
                              onChange={(e) => {
                                const n = new Set(picked);
                                if (e.target.checked) n.add(t.id);
                                else n.delete(t.id);
                                setPicked(n);
                              }}
                              className="size-4"
                            />
                            <span className={t.gender === "Girls" ? "text-pink-700 dark:text-pink-300" : t.gender === "Boys" ? "text-sky-700 dark:text-sky-300" : ""}>
                              {t.name}
                            </span>
                            {t.copied && <span className="text-xs">already in {seasonName}</span>}
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!picked.size || busy}
                  onClick={copy}
                  className="rounded-full bg-thunder-blue px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                >
                  {busy ? "Working…" : `Copy ${picked.size || ""} to ${seasonName}`}
                </button>
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="rounded-full px-4 py-2 text-sm font-medium text-zinc-700 ring-1 ring-zinc-950/10 dark:text-zinc-200 dark:ring-white/15"
                >
                  + A new team
                </button>
              </div>
            </>
          )}
          {adding && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">A new team in {seasonName}</p>
                <button
                  type="button"
                  onClick={() => setAdding(false)}
                  className="rounded-full px-3 py-1 text-sm font-medium text-zinc-600 ring-1 ring-zinc-950/10 dark:text-zinc-300 dark:ring-white/15"
                >
                  ← Copy teams
                </button>
              </div>
              {add}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
