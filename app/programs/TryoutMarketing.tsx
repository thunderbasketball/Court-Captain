"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { LinkNote } from "@/lib/tryout-marketing";
import { addTryoutLinkNote, deleteTryoutLinkNote } from "./actions";

const noteDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

// Tryout marketing (Earl, Dec 24; lib/tryout-marketing), in the Season's 📣 Tryout registration card for its Directors of
// Programs: a tracked link per place it's posted (opens and sign-ups counted), the public feed for a bot (Grok), and
// ready-to-post text.
export default function TryoutMarketing({
  programId,
  sources,
  counts,
  notes,
  posts,
  site,
}: {
  programId: string;
  sources: readonly string[];
  counts: { source: string; opens: number; signups: number }[];
  notes: LinkNote[]; // where each link was posted
  posts: string[];
  site: string; // the address the posts were written with
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const abs = (path: string) => `${site}${path}`; // the live address: these get posted
  const copy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
  };
  const btn = "rounded-full px-3 py-1 text-xs font-semibold ring-1 text-thunder-blue ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10";
  const tagged = (s: string) => `/t/${programId}/${s}`;
  // The ready posts carry the untagged link; each copy swaps in the link for where it goes.
  const [where, setWhere] = useState<string>("grok");
  const postFor = (p: string) => p.split(`${site}/tryouts/${programId}`).join(abs(tagged(where)));
  const by = new Map(counts.map((c) => [c.source, c]));
  const router = useRouter();
  const [busy, start] = useTransition();
  const [noting, setNoting] = useState<string | null>(null); // the word getting a note ("" = a new link)
  const [word, setWord] = useState("");
  const [text, setText] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const saveNote = (source: string) =>
    start(async () => {
      setNoteError(null);
      const r = await addTryoutLinkNote(programId, source, text);
      if (!r.ok) return setNoteError(r.message);
      setNoting(null);
      setWord("");
      setText("");
      router.refresh();
    });
  const removeNote = (id: string) =>
    start(async () => {
      const r = await deleteTryoutLinkNote(programId, id);
      if (!r.ok) setNoteError(r.message);
      router.refresh();
    });
  const notesOf = (s: string) => notes.filter((n) => n.source === s);
  const noteForm = (source: string | null) => (
    <div className="mt-1 space-y-1">
      <div className="flex flex-wrap gap-1">
        {source === null && (
          <input
            value={word}
            onChange={(e) => setWord(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
            maxLength={24}
            placeholder="word, e.g. church"
            className="w-32 rounded border border-zinc-300 bg-white px-1.5 py-1 font-mono text-xs dark:border-white/15 dark:bg-zinc-900"
          />
        )}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={200}
          placeholder="Where you posted it, e.g. Chattanooga Hoops Parents group"
          className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-1.5 py-1 text-xs dark:border-white/15 dark:bg-zinc-900"
        />
        <button type="button" disabled={busy} className={btn} onClick={() => saveNote(source ?? word)}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className="px-1 text-xs text-zinc-500" onClick={() => setNoting(null)}>
          Cancel
        </button>
      </div>
      {noteError && <p className="text-xs font-semibold text-red-600">{noteError}</p>}
    </div>
  );
  return (
    <details className="group rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 font-semibold [&::-webkit-details-marker]:hidden">
        📈 Marketing links and posts
        <span className="text-xs font-normal text-zinc-500">{counts.reduce((n, c) => n + c.opens, 0)} opens</span>
      </summary>
      <div className="space-y-3 px-3 pb-3">
        <p className="text-xs text-zinc-500">
          Use a different link for each place you post. Each one opens the same form, and the app counts its opens and the new sign-ups that came from
          it. Any short word works too, for example /t/{programId}/church-flyer.
        </p>
        <table className="w-full text-xs">
          <thead className="text-left text-zinc-500">
            <tr>
              <th className="py-1 font-medium">Where</th>
              <th className="py-1 text-right font-medium">Opens</th>
              <th className="py-1 text-right font-medium">Sign-ups</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-white/5">
            {[...new Set([...sources, ...counts.map((c) => c.source).filter((s) => s !== "direct"), ...notes.map((n) => n.source)])].map((s) => (
              <tr key={s}>
                <td className="py-1.5 align-top">
                  <span className="font-mono">{tagged(s)}</span>
                  {notesOf(s).map((n) => (
                    <span key={n.id} className="mt-0.5 flex items-baseline gap-1 text-zinc-600 dark:text-zinc-300">
                      <span>📍 {n.note}</span>
                      <span className="text-zinc-400">
                        · {n.by}, {noteDay(n.at)}
                      </span>
                      <button type="button" disabled={busy} onClick={() => removeNote(n.id)} className="text-zinc-400 hover:text-red-600" title="Take this note off">
                        ✕
                      </button>
                    </span>
                  ))}
                  {noting === s ? (
                    noteForm(s)
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setNoting(s);
                        setText("");
                        setNoteError(null);
                      }}
                      className="mt-0.5 block text-[11px] font-semibold text-thunder-blue hover:underline dark:text-blue-400"
                    >
                      + Where it&apos;s posted
                    </button>
                  )}
                </td>
                <td className="py-1.5 text-right align-top">{by.get(s)?.opens ?? 0}</td>
                <td className="py-1.5 text-right align-top">{by.get(s)?.signups ?? 0}</td>
                <td className="py-1.5 text-right align-top whitespace-nowrap">
                  <button type="button" className={btn} onClick={() => copy(s, abs(tagged(s)))}>
                    {copied === s ? "✓ Copied" : "Copy"}
                  </button>{" "}
                  <a href={tagged(s)} target="_blank" rel="noopener" className={btn} title="Open it here (counts as an open)">
                    ↗
                  </a>
                </td>
              </tr>
            ))}
            <tr>
              <td colSpan={4} className="py-1.5">
                {noting === "" ? (
                  noteForm(null)
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setNoting("");
                      setWord("");
                      setText("");
                      setNoteError(null);
                    }}
                    className="text-xs font-semibold text-thunder-blue hover:underline dark:text-blue-400"
                  >
                    + Add a link for another place
                  </button>
                )}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 text-zinc-500">Plain link, or before tracking</td>
              <td className="py-1.5 text-right">–</td>
              <td className="py-1.5 text-right">{by.get("direct")?.signups ?? 0}</td>
              <td />
            </tr>
          </tbody>
        </table>
        <div className="space-y-1">
          <p className="text-xs font-semibold">🤖 Feed for a marketing bot (Grok)</p>
          <p className="text-xs text-zinc-500">
            Give the bot this link. It lists the open tryouts (dates, times, gyms, grades), the Grok sign-up link and ready posts, and always matches the
            app. It holds no player or family details.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => copy("feed", abs(`/tryouts/${programId}/feed.json?from=grok`))}>
              {copied === "feed" ? "✓ Copied" : "Copy feed link"}
            </button>
            <a href={`/tryouts/${programId}/feed.json?from=grok`} target="_blank" rel="noopener" className={btn}>
              Open feed ↗
            </a>
          </div>
        </div>
        {posts.length > 0 && (
          <div className="space-y-2">
            <p className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              ✍️ Ready posts, with the link for
              <select value={where} onChange={(e) => setWhere(e.target.value)} className="rounded border border-zinc-300 bg-white px-1 py-0.5 text-xs dark:border-white/15 dark:bg-zinc-900">
                {sources.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </p>
            <ul className="space-y-2">
              {posts.map((p, i) => (
                <li key={i} className="flex items-start gap-2 rounded-md bg-zinc-50 p-2 text-xs dark:bg-white/5">
                  <span className="min-w-0 flex-1 break-words">{postFor(p)}</span>
                  <button type="button" className={btn} onClick={() => copy(`post-${i}`, postFor(p))}>
                    {copied === `post-${i}` ? "✓" : "Copy"}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
