"use client";

import { useState, useSyncExternalStore } from "react";
import { ShareIcon, shareIconBtn } from "./ShareButton";

const never = () => () => {};
// Can this device's share sheet take a picture (phones, mostly)?
const sharesFiles = () => {
  try {
    return !!navigator.canShare?.({ files: [new File([""], "a.png", { type: "image/png" })] });
  } catch {
    return false;
  }
};

// 📋 Game Day Report's Share (Earl, Dec 6): opens in place (no pop-up) to the League's picture (every tile green, amber
// or red), to send to organizations: Share (a phone's share sheet) or Save. The picture is private
// (app/report/gameday/[org]/image): no link to post.
export default function GameDayShare({ org, day }: { org: string; day: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null); // the picture showing
  const sheet = useSyncExternalStore(never, sharesFiles, () => false);
  const src = `/report/gameday/${org}/image?v=${day}`;
  const name = `game-day-report-${day}`;
  const share = async () => {
    setNote(null);
    try {
      const r = await fetch(src);
      if (!r.ok) throw new Error();
      const file = new File([await r.blob()], `${name}.png`, { type: "image/png" });
      await navigator.share({ files: [file] });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote("Sharing didn't work here. Save the picture and send it from your phone or email.");
    }
  };
  return (
    <div>
      <div className="flex items-center justify-end gap-2">
        <span className="text-xs text-zinc-500">{open ? "" : "Share a picture of it"}</span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((x) => !x)}
          aria-label={open ? "Close" : "Share the Game Day Report"}
          title={open ? "Close" : "Share the Game Day Report"}
          className={`${shareIconBtn} ${open ? "bg-blue-50 dark:bg-white/10" : ""}`}
        >
          <ShareIcon />
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-2 rounded-xl bg-zinc-50 p-3 ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture drawn by the server, private */}
          <img
            key={src}
            src={src}
            alt="Game Day Report for the League"
            onLoad={() => setLoaded(src)}
            className="mx-auto w-full max-w-md rounded-lg ring-1 ring-zinc-950/10"
          />
          {loaded !== src && <p className="text-center text-xs text-zinc-500">Drawing the picture…</p>}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {sheet && (
              <button type="button" onClick={share} className="rounded-full bg-thunder-blue px-4 py-1.5 text-sm font-semibold text-white">
                Share
              </button>
            )}
            <a href={src} download={`${name}.png`} className="rounded-full px-4 py-1.5 text-sm font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 dark:text-blue-400">
              Save
            </a>
          </div>
          <p className="text-center text-xs text-zinc-500">
            {note ?? "Only you can open this picture: save or share the picture itself to send it to an organization."}
          </p>
        </div>
      )}
    </div>
  );
}
