"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { FamilyPlayer } from "@/lib/family-players";
import { PARENT_ROLES } from "@/lib/waivers";
import { Alert } from "../client-ui";
import { inputCls, primaryBtn } from "../ui";
import { saveMyPlayer } from "./actions";

const GRADES = [
  "K",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
];
export const gradeName = (g: string) =>
  g === "K"
    ? "Kindergarten"
    : `${g}${g === "1" ? "st" : g === "2" ? "nd" : g === "3" ? "rd" : "th"} Grade`;
const label = "block text-sm font-medium";

// Add or edit a family's player (the tryout page and 👪 My family): name, Boys or Girls, birthdate, grade, school, address,
// the parent's relationship, medical notes. Checked on the server (lib/family-players).
export default function PlayerForm({
  org,
  player,
  onDone,
}: {
  org: string;
  player?: FamilyPlayer;
  onDone: () => void;
}) {
  const router = useRouter();
  const [f, setF] = useState({
    firstName: player?.first ?? "",
    lastName: player?.last ?? "",
    birthdate: player?.birthdate ?? "",
    gender: player?.gender ?? "",
    grade: player?.grade ?? "",
    school: player?.school ?? "",
    street: player?.street ?? "",
    city: player?.city ?? "",
    state: player?.state ?? "TN",
    zip: player?.zip ?? "",
    medical: player?.medical ?? "",
    role: player?.role ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set =
    (k: keyof typeof f) =>
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) =>
      setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await saveMyPlayer(org, { ...f, id: player?.id });
        setBusy(false);
        if (!r.ok) return setError(r.message);
        router.refresh();
        onDone();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Player first name
          <input
            className={`${inputCls} mt-1`}
            value={f.firstName}
            onChange={set("firstName")}
            required
            maxLength={40}
            autoComplete="off"
          />
        </label>
        <label className={label}>
          Last name
          <input
            className={`${inputCls} mt-1`}
            value={f.lastName}
            onChange={set("lastName")}
            required
            maxLength={40}
            autoComplete="off"
          />
        </label>
      </div>
      <div>
        <p className={label}>Boys or Girls?</p>
        <div className="mt-1 grid grid-cols-2 gap-2">
          {(["Boys", "Girls"] as const).map((g) => {
            const on = f.gender === g;
            const tint =
              g === "Girls"
                ? on
                  ? "bg-pink-600 text-white ring-pink-600"
                  : "bg-pink-50 text-pink-700 ring-pink-300 dark:bg-pink-950/40 dark:text-pink-200 dark:ring-pink-800"
                : on
                  ? "bg-blue-600 text-white ring-blue-600"
                  : "bg-blue-50 text-blue-700 ring-blue-300 dark:bg-blue-950/40 dark:text-blue-200 dark:ring-blue-800";
            return (
              <button
                key={g}
                type="button"
                aria-pressed={on}
                onClick={() => setF((x) => ({ ...x, gender: g }))}
                className={`rounded-xl py-2.5 text-base font-extrabold ring-2 ${tint}`}
              >
                {g}
                {on && " ✓"}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Birthdate
          <input
            type="date"
            className={`${inputCls} mt-1`}
            value={f.birthdate}
            onChange={set("birthdate")}
            required
          />
        </label>
        <label className={label}>
          Grade this school year
          <select
            className={`${inputCls} mt-1`}
            value={f.grade}
            onChange={set("grade")}
            required
          >
            <option value="">Pick…</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {gradeName(g)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={label}>
        School
        <input
          className={`${inputCls} mt-1`}
          value={f.school}
          onChange={set("school")}
          required
          maxLength={80}
        />
      </label>
      <fieldset className="space-y-2">
        <legend className={label}>Player address</legend>
        <input
          className={inputCls}
          placeholder="Street address"
          value={f.street}
          onChange={set("street")}
          required
          maxLength={100}
          autoComplete="street-address"
        />
        <div className="grid grid-cols-[1fr_4.5rem_6rem] gap-2">
          <input
            className={inputCls}
            placeholder="City"
            value={f.city}
            onChange={set("city")}
            required
            maxLength={60}
            autoComplete="address-level2"
          />
          <input
            className={`${inputCls} uppercase`}
            placeholder="State"
            value={f.state}
            onChange={set("state")}
            required
            maxLength={2}
            autoComplete="address-level1"
          />
          <input
            className={inputCls}
            placeholder="ZIP"
            inputMode="numeric"
            value={f.zip}
            onChange={set("zip")}
            required
            maxLength={10}
            autoComplete="postal-code"
          />
        </div>
      </fieldset>
      <label className={label}>
        Your relationship to the player
        <select
          className={`${inputCls} mt-1`}
          value={f.role}
          onChange={set("role")}
          required
        >
          <option value="">Pick one…</option>
          {PARENT_ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Medical notes or allergies{" "}
        <span className="font-normal text-zinc-500">(optional)</span>
        <textarea
          className={`${inputCls} mt-1`}
          rows={2}
          value={f.medical}
          onChange={set("medical")}
          maxLength={400}
        />
      </label>
      {error && <Alert tone="red">{error}</Alert>}
      <button
        type="submit"
        disabled={busy || !f.gender}
        className={`${primaryBtn} w-full`}
      >
        {busy ? "Saving…" : player ? "Save" : "Add player"}
      </button>
    </form>
  );
}
