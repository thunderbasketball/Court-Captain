"use client";

import { useEffect, useState } from "react";
import { publicPageAsk } from "./game-confirm-actions";
import LoginToConfirmPopup from "./LoginToConfirmPopup";

// Someone logged in on a page without the app's header (a public page: an organization's or the League's; Earl, Dec 11:
// Tristan was on the public page, still logged in, and saw nothing). Once the page settles, if it has no app header (its
// own pop-up's job) and no other pop-up open, ask the server whether their week's games need confirming; if so, a pop-up
// with See my games (their Home, where the games pop up for the ✓).
export default function ConfirmOnPublicPage() {
  const [ask, setAsk] = useState<{ first: string; what: "confirm" | "rate" } | null>(null);
  useEffect(() => {
    let gone = false;
    const t = setTimeout(async () => {
      if (document.querySelector("[data-app-header], dialog[open]")) return;
      // Never over something being printed (scoresheets, schedules, rules ready to print).
      if (location.pathname.startsWith("/print") || new URLSearchParams(location.search).has("print")) return;
      const r = await publicPageAsk().catch(() => null);
      if (!gone && r && !document.querySelector("[data-app-header], dialog[open]")) setAsk(r);
    }, 1500);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, []);
  return ask ? <LoginToConfirmPopup first={ask.first} login="/" loggedIn what={ask.what} /> : null;
}
