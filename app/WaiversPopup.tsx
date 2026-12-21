"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { WaiversDue } from "@/lib/waivers-due";
import { WAIVERS } from "@/lib/waivers";
import WaiverItem from "./WaiverItem";
import { Alert, dialogCls } from "./client-ui";
import { inputCls, primaryBtn } from "./ui";
import { signWaivers } from "./waiver-actions";

// ✍️ Waivers to sign (Earl, Dec 21): a 2nd parent at their first login, or anyone after a waiver's words change. Each
// waiver opens to read, a checkbox each, then the parent's typed full name; it can't be closed any other way.
export default function WaiversPopup({
  due,
  orgName,
}: {
  due: WaiversDue;
  orgName: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const keys = [...new Set(due.players.flatMap((p) => p.waivers))];
  const list = WAIVERS.filter((w) => keys.includes(w.key));
  const [agreed, setAgreed] = useState<string[]>([]);
  const [signature, setSignature] = useState("");
  const [playerSignature, setPlayerSignature] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  const section = (kind: "player" | "parent", title: string) => {
    const ws = list.filter((w) => w.kind === kind);
    if (!ws.length) return null;
    return (
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {ws.map((w) => (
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
      </section>
    );
  };
  return (
    <dialog
      ref={dialog}
      className={dialogCls}
      onCancel={(e) => e.preventDefault()}
      aria-labelledby="waivers-title"
    >
      <form
        className="flex max-h-[90vh] flex-col gap-3 overflow-y-auto p-5"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await signWaivers({
              waivers: agreed,
              signature,
              playerSignature,
            });
            if (!r.ok) return setError(r.message);
            dialog.current?.close();
            router.refresh();
          });
        }}
      >
        <div className="flex items-center gap-2">
          <span className="text-2xl" aria-hidden>
            ✍️
          </span>
          <h2 id="waivers-title" className="text-lg font-semibold">
            Waivers to sign
          </h2>
        </div>
        <p className="text-sm text-zinc-500">
          For {due.players.map((p) => `${p.player} (${p.program})`).join(", ")}.
          Read each one, check that you agree, then type your full name to sign.
        </p>
        {section("player", "Player waivers")}
        {section("parent", "Your parent waivers")}
        {list.some((w) => w.player) && (
          <label className="block text-sm font-medium">
            Player signature{" "}
            <span className="font-normal text-zinc-500">
              (the player types their own name, for the Player Expectations)
            </span>
            <input
              className={`${inputCls} mt-1`}
              value={playerSignature}
              onChange={(e) => setPlayerSignature(e.target.value)}
              maxLength={80}
            />
          </label>
        )}
        <label className="block text-sm font-medium">
          Your signature{" "}
          <span className="font-normal text-zinc-500">
            (type your full name)
          </span>
          <input
            className={`${inputCls} mt-1`}
            value={signature}
            onChange={(e) => setSignature(e.target.value)}
            maxLength={80}
            autoComplete="name"
          />
        </label>
        {error && <Alert tone="red">{error}</Alert>}
        <button
          type="submit"
          disabled={
            busy || agreed.length < list.length || signature.trim().length < 2
          }
          className={`${primaryBtn} w-full`}
        >
          {busy ? "Signing…" : "Sign"}
        </button>
      </form>
    </dialog>
  );
}
