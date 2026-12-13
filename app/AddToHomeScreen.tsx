"use client";

import { useEffect, useRef, useState } from "react";
import { dialogCls } from "./client-ui";

// Add the app to your home screen (Earl, Dec 13): once on each phone or tablet, a pop-up shows how to add CourtCaptain to
// the home screen so it opens like an app (full screen, its own icon). Not on a computer, not once opened from the home
// screen (it can tell: display-mode standalone), and never over another pop-up (games to confirm, ratings): it waits for
// those. Still in the browser later, it asks again: 30 days after "Got it", a week after "Not now" (Earl, Dec 13: only on
// a phone, only when not using it as a web app). Android's own Install button is offered when the browser has one.
const KEY = "cc-home-screen";
const DAY = 86_400_000;
type Device = "iphone" | "iphone-other" | "iphone-inapp" | "android";
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

function deviceOf(ua: string): Device | null {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) {
    if (/FBAN|FBAV|Instagram|GSA\/|Line\/|Snapchat|LinkedInApp|Twitter/.test(ua)) return "iphone-inapp"; // an app's own browser
    if (/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)) return "iphone-other";
    return "iphone";
  }
  if (/Android/.test(ua)) return "android";
  return null;
}

export default function AddToHomeScreen() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [device, setDevice] = useState<Device | null>(null);
  const [install, setInstall] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const keep = (e: Event) => {
      e.preventDefault(); // offered from the pop-up instead
      setInstall(e as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", keep);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const d = deviceOf(navigator.userAgent);
    let saved = "";
    try {
      saved = localStorage.getItem(KEY) ?? "";
    } catch {}
    // "later:<when>" (Not now) waits a week; "done:<when>" (Got it) 30 days.
    const [what, when] = saved.split(":");
    const wait = what === "done" ? 30 * DAY : what === "later" ? 7 * DAY : 0;
    const later = wait > 0 && Date.now() - Number(when) < wait;
    if (standalone || !d || later) return () => window.removeEventListener("beforeinstallprompt", keep);
    // A few seconds in, once no other pop-up is open: then it shows (below).
    let tries = 0;
    const t = window.setInterval(() => {
      tries++;
      if (document.querySelector("dialog[open]")) return tries > 60 && window.clearInterval(t);
      if (tries < 2) return;
      window.clearInterval(t);
      setDevice(d);
    }, 2000);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("beforeinstallprompt", keep);
    };
  }, []);
  useEffect(() => {
    if (device && !dialog.current?.open) dialog.current?.showModal();
  }, [device]);
  const remember = (v: string) => {
    try {
      localStorage.setItem(KEY, v);
    } catch {}
  };
  const close = (v: string) => {
    remember(v);
    dialog.current?.close();
  };
  if (!device) return null;
  const step = (n: number, text: React.ReactNode) => (
    <li className="flex gap-2">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-emerald-500 text-xs font-bold text-white">{n}</span>
      <span className="pt-0.5">{text}</span>
    </li>
  );
  return (
    <dialog
      ref={dialog}
      className={dialogCls}
      aria-labelledby="home-screen-title"
      onCancel={() => remember(`later:${Date.now()}`)} // Back or Esc: ask again in a week
    >
      <div className="p-5">
        <p className="text-center text-3xl" aria-hidden>
          📲
        </p>
        <h2 id="home-screen-title" className="mt-1 text-center text-lg font-semibold">
          Put CourtCaptain on your home screen
        </h2>
        <p className="mt-1 text-center text-sm text-zinc-500">It opens like an app: full screen, one tap from your home screen.</p>
        {device === "android" && install ? (
          <button
            type="button"
            onClick={async () => {
              await install.prompt();
              const r = await install.userChoice;
              if (r.outcome === "accepted") close(`done:${Date.now()}`);
            }}
            className="mt-4 w-full rounded-full bg-emerald-500 px-5 py-3 text-base font-semibold text-white hover:bg-emerald-600"
          >
            Install CourtCaptain
          </button>
        ) : (
          <ol className="mt-4 space-y-2 text-left text-sm">
            {device === "iphone" && (
              <>
                {step(1, <>Tap <b>Share</b> at the bottom of Safari (the square with an arrow up ⬆️; on newer iPhones, tap <b>⋯</b> first).</>)}
                {step(2, <>Scroll down and tap <b>Add to Home Screen</b>.</>)}
                {step(3, <>Turn on <b>Open as Web App</b> if you see it, then tap <b>Add</b>.</>)}
              </>
            )}
            {device === "iphone-other" && (
              <>
                {step(1, <>Tap <b>Share</b> (⬆️, at the top right in Chrome).</>)}
                {step(2, <>Tap <b>Add to Home Screen</b> (scroll down if you don&apos;t see it), then <b>Add</b>.</>)}
                {step(3, <>Not there? Open this page in <b>Safari</b> and add it from there.</>)}
              </>
            )}
            {device === "iphone-inapp" && (
              <>
                {step(1, <>You&apos;re in another app&apos;s browser. Tap <b>⋯</b> or the compass and pick <b>Open in Safari</b>.</>)}
                {step(2, <>In Safari, tap <b>Share</b> (⬆️), then <b>Add to Home Screen</b>, then <b>Add</b>.</>)}
              </>
            )}
            {device === "android" && (
              <>
                {step(1, <>Tap <b>⋮</b> at the top right of Chrome.</>)}
                {step(2, <>Tap <b>Add to Home screen</b> (or <b>Install app</b>), then <b>Install</b> or <b>Add</b>.</>)}
              </>
            )}
            {step(device === "android" ? 3 : device === "iphone-inapp" ? 3 : 4, <>Open <b>CourtCaptain</b> from your home screen and log in once.</>)}
          </ol>
        )}
        <div className="mt-4 flex flex-col items-center gap-2">
          <button type="button" onClick={() => close(`done:${Date.now()}`)} className="w-full rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white dark:bg-white dark:text-zinc-900">
            Got it
          </button>
          <button type="button" onClick={() => close(`later:${Date.now()}`)} className="text-sm text-zinc-500 underline">
            Not now
          </button>
        </div>
        <p className="mt-3 text-center text-xs text-zinc-400">Steps again any time: 🧰 Job Aids → Add CourtCaptain to your home screen.</p>
      </div>
    </dialog>
  );
}
