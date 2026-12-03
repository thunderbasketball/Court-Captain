"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PlayerUniform } from "@/lib/uniform-player-order";
import { SIZES } from "@/lib/uniform-fields";
import { PopUp } from "../../../client-ui";
import { inputCls } from "../../../ui";
import { findUniformPlayers, orderUniformForPlayer, takeUniformOffOrder } from "./actions";

const cell = "rounded-lg border-0 bg-white px-2 py-1.5 text-base ring-1 ring-zinc-950/15 ring-inset dark:bg-zinc-900 dark:ring-white/15";

// Order for a player (the Uniform vendor card, beside Order Spares): find any rostered player by name, then check their
// number and size and add a new uniform to the next order (a re-order when they've had one), or take it off before it's sent.
export default function OrderForPlayer() {
  return (
    <PopUp
      label="Order for a player"
      title="Order a player's uniform"
      className="shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/40 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-white/5"
    >
      {() => <Finder />}
    </PopUp>
  );
}

function Finder() {
  const [text, setText] = useState("");
  const [list, setList] = useState<PlayerUniform[] | null>(null);
  const [pick, setPick] = useState<PlayerUniform | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  // Look up as they type (a moment after they stop).
  useEffect(() => {
    const t = text.trim();
    if (t.length < 2) return;
    const h = setTimeout(
      () =>
        start(async () => {
          const r = await findUniformPlayers(t);
          if (!r.ok) return setError(r.message);
          setError(null);
          setList(r.players);
        }),
      250,
    );
    return () => clearTimeout(h);
  }, [text]);

  if (pick) return <PlayerForm p={pick} onBack={() => setPick(null)} onSaved={(np) => (setPick(np), setList((l) => l?.map((x) => (key(x) === key(np) ? np : x)) ?? null))} />;
  const short = text.trim().length < 2;
  return (
    <div className="space-y-3">
      <input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Player's first or last name"
        aria-label="Find a player"
        className={inputCls}
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {short ? (
        <p className="text-xs text-zinc-500">Type 2 or more letters of the player&apos;s name.</p>
      ) : list && !list.length ? (
        <p className="text-sm text-zinc-500">No rostered player by that name.</p>
      ) : (
        <ul className="divide-y divide-zinc-100 rounded-xl ring-1 ring-zinc-950/10 dark:divide-white/5 dark:ring-white/10">
          {(list ?? []).map((p) => (
            <li key={key(p)}>
              <button type="button" onClick={() => setPick(p)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-zinc-50 dark:hover:bg-white/5">
                <span className="min-w-0">
                  <span className="block font-medium">{p.name}</span>
                  <span className="block text-xs text-zinc-500">
                    {p.team} · {p.number ? `#${p.number}` : "no number"} · {p.size ?? "no size"}
                  </span>
                </span>
                <Status p={p} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const key = (p: PlayerUniform) => `${p.teamId}:${p.registrantId}`;

function Status({ p }: { p: PlayerUniform }) {
  return p.waiting ? (
    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">On the next order</span>
  ) : p.lastOrderNo ? (
    <span className="shrink-0 text-[11px] text-zinc-500">Order #{p.lastOrderNo}</span>
  ) : (
    <span className="shrink-0 text-[11px] text-zinc-400">Never ordered</span>
  );
}

function PlayerForm({ p, onBack, onSaved }: { p: PlayerUniform; onBack: () => void; onSaved: (p: PlayerUniform) => void }) {
  const router = useRouter();
  const [number, setNumber] = useState(p.number ?? "");
  const [size, setSize] = useState(p.size ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const run = (fn: () => ReturnType<typeof orderUniformForPlayer>, ok: string) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      if (!r.ok) return setMsg({ ok: false, text: r.message });
      onSaved(r.player);
      setMsg({ ok: true, text: ok });
      router.refresh(); // the vendor card's counts
    });
  return (
    <div className="space-y-3">
      <button type="button" onClick={onBack} className="text-sm font-medium text-thunder-blue hover:underline dark:text-blue-400">
        ‹ Find another player
      </button>
      <div>
        <p className="text-base font-semibold">{p.name}</p>
        <p className="text-sm text-zinc-500">
          {p.team} · {p.lastOrderNo ? `last on order #${p.lastOrderNo}` : "never on a vendor order"}
        </p>
        {p.waiting && <p className="mt-1 text-sm font-semibold text-amber-700 dark:text-amber-300">On the next order.</p>}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
          Number
          <input
            inputMode="numeric"
            value={number}
            onChange={(e) => setNumber(e.target.value.replace(/\D/g, "").slice(0, 2))}
            className={`${cell} w-20 text-center`}
            aria-label="Number"
          />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
          Size
          <select value={size} onChange={(e) => setSize(e.target.value)} className={cell} aria-label="Size">
            <option value="">Pick…</option>
            {SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xs text-zinc-500">
        {p.lastOrderNo
          ? "They've had a uniform: this orders a new one (outgrown, lost) in the next order."
          : "This puts their uniform on the next order."}{" "}
        The number and size are saved on their team too.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy || !number || !size}
          onClick={() => run(() => orderUniformForPlayer({ teamId: p.teamId, registrantId: p.registrantId, number, size }), "Added to the next order ✓")}
          className="rounded-full bg-thunder-blue px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? "Saving…" : p.waiting ? "Save number and size" : "Add to the next order"}
        </button>
        {p.waiting && p.addedHere && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => takeUniformOffOrder(p.teamId, p.registrantId), "Taken off the next order.")}
            className="text-sm font-medium text-red-600 hover:underline dark:text-red-400"
          >
            Take off the next order
          </button>
        )}
      </div>
      {msg && <p className={`text-sm ${msg.ok ? "font-semibold text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>{msg.text}</p>}
    </div>
  );
}
