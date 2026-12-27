"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changePublicProfile } from "./register/actions";
import { Alert, Toast } from "./client-ui";
import { fieldLabel, inputCls, primaryBtn } from "./ui";

// Organization settings → Public page (Owners and Admins; Earl, Dec 27): the tagline, About and links shown on the
// organization's public page. Checked again on the server.
const LINKS = [
  ["website", "Website", "https://yourclub.org"],
  ["facebook", "Facebook", "https://facebook.com/yourclub"],
  ["instagram", "Instagram", "https://instagram.com/yourclub"],
  ["x", "X", "https://x.com/yourclub"],
  ["youtube", "YouTube", "https://youtube.com/@yourclub"],
  ["email", "Email", "info@yourclub.org"],
] as const;

export default function PublicProfileForm({
  org,
  tagline,
  about,
  links,
  saved,
}: {
  org: string;
  tagline: string;
  about: string;
  links: Partial<Record<string, string>>;
  saved: string | null; // "Earl Epps · Dec 27, 3:10 PM"
}) {
  const router = useRouter();
  const [t, setT] = useState(tagline);
  const [a, setA] = useState(about);
  const [l, setL] = useState<Record<string, string>>(Object.fromEntries(LINKS.map(([k]) => [k, links[k] ?? ""])));
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await changePublicProfile(org, { tagline: t, about: a, links: l });
          if (!r.ok) return setError(r.message);
          setMsg("Public page saved.");
          router.refresh();
        });
      }}
    >
      <p className="text-sm text-zinc-500">Shown to everyone on your public page. Leave anything blank to leave it off.</p>
      <div>
        <label className={fieldLabel} htmlFor={`pp-tag-${org}`}>
          Tagline
        </label>
        <input id={`pp-tag-${org}`} className={inputCls} maxLength={80} value={t} onChange={(e) => setT(e.target.value)} placeholder="Building players and people since 2015" />
        <p className="mt-1 text-xs text-zinc-500">One line under your name, {80 - t.length} characters left.</p>
      </div>
      <div>
        <label className={fieldLabel} htmlFor={`pp-about-${org}`}>
          About
        </label>
        <textarea id={`pp-about-${org}`} className={`${inputCls} min-h-32`} maxLength={1500} value={a} onChange={(e) => setA(e.target.value)} placeholder="Who you are, who you're for, where you play." />
        <p className="mt-1 text-xs text-zinc-500">{1500 - a.length} characters left.</p>
      </div>
      <fieldset className="space-y-2">
        <legend className={fieldLabel}>Links</legend>
        {LINKS.map(([k, label, ph]) => (
          <div key={k} className="grid grid-cols-[6rem_1fr] items-center gap-2">
            <label className="text-sm text-zinc-600 dark:text-zinc-300" htmlFor={`pp-${k}-${org}`}>
              {label}
            </label>
            <input
              id={`pp-${k}-${org}`}
              className={inputCls}
              type={k === "email" ? "email" : "url"}
              inputMode={k === "email" ? "email" : "url"}
              maxLength={300}
              value={l[k]}
              placeholder={ph}
              onChange={(e) => setL({ ...l, [k]: e.target.value })}
            />
          </div>
        ))}
      </fieldset>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-zinc-500">{saved ? `Last saved by ${saved}` : "Not saved yet."}</p>
        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {error && <Alert tone="red">{error}</Alert>}
      {msg && <Toast key={msg} message={msg} />}
    </form>
  );
}
