"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { dialogCls } from "./client-ui";

// A coach not logged in, on this device (app/LoginToConfirm.tsx): log in to confirm this week's games. On a login page
// Log in just closes it (the form is right there); elsewhere it goes to their organization's login. Not now closes it until
// the next page.
// `loggedIn` (app/ConfirmOnPublicPage.tsx): already logged in, on a public page: See my games goes to their Home.
// `what` "rate" (Dec 12): a Head Coach's games whose officiating isn't rated yet, instead of games to confirm.
export default function LoginToConfirmPopup({
  first,
  login,
  loggedIn = false,
  what = "confirm",
}: {
  first: string;
  login: string;
  loggedIn?: boolean;
  what?: "confirm" | "rate";
}) {
  const rate = what === "rate";
  const dialog = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  const onLogin = !loggedIn && (path === "/login" || path.startsWith("/login/"));
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  const close = () => dialog.current?.close();
  return (
    <dialog ref={dialog} className={dialogCls} aria-labelledby="login-confirm-title">
      <div className="p-5 text-center">
        <p className="text-3xl" aria-hidden>
          {rate ? "🦓" : "🏀"}
        </p>
        <h2 id="login-confirm-title" className="mt-1 text-lg font-semibold">
          {first ? `Coach ${first}, please` : "Please"} {rate ? "rate the officiating" : "confirm your games"}
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          {rate
            ? `Your team played games whose officiating you haven't rated. ${loggedIn ? "Open the app" : "Log in"} to rate them, 1 to 5. It's anonymous.`
            : `Your team has games this week that you haven't confirmed. ${loggedIn ? "Open them" : "Log in to see them"} and tap the green ✓.`}
        </p>
        <div className="mt-4 flex flex-col items-center gap-2">
          {onLogin ? (
            <button type="button" onClick={close} className="w-full rounded-full bg-emerald-500 px-5 py-3 text-base font-semibold text-white hover:bg-emerald-600">
              Log in
            </button>
          ) : (
            <a href={login} className="w-full rounded-full bg-emerald-500 px-5 py-3 text-base font-semibold text-white hover:bg-emerald-600">
              {loggedIn ? (rate ? "Rate now" : "See my games") : "Log in"}
            </a>
          )}
          <button type="button" onClick={close} className="text-sm text-zinc-500 underline">
            Not now
          </button>
        </div>
      </div>
    </dialog>
  );
}
