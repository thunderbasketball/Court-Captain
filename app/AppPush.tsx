"use client";

import { useEffect } from "react";

// Inside the CourtCaptain phone app only (mobile/; its user agent ends CourtCaptainApp/): tells the website which phone
// this is for notifications (app/api/push, lib/push.ts). The app hands over its push token (window.__ccPush, event
// "cc-push") once notifications are allowed. Logged in, the website keeps it for that person; logged out, it forgets
// it. Someone logged in on a phone that hasn't been asked yet: the app is asked to ask (once; the phone remembers).
type Push = { token: string | null; platform: "ios" | "android" };
type AppWindow = Window & { __ccPush?: Push; ReactNativeWebView?: { postMessage: (m: string) => void } };

export default function AppPush() {
  useEffect(() => {
    if (!/CourtCaptainApp\//.test(navigator.userAgent)) return;
    const w = window as AppWindow;
    let last = "";
    const report = () => {
      const p = w.__ccPush ?? { token: null, platform: /Android/i.test(navigator.userAgent) ? "android" : "ios" };
      const key = `${p.token}|${location.pathname.startsWith("/login")}`;
      if (key === last) return;
      last = key;
      fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) })
        .then((r) => (r.ok ? r.json() : null))
        .then((r: { in?: boolean } | null) => {
          if (r?.in && !p.token) w.ReactNativeWebView?.postMessage(JSON.stringify({ type: "push-ask" }));
        })
        .catch(() => {});
    };
    const t = window.setTimeout(report, 1500); // after the page settles
    window.addEventListener("cc-push", report);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("cc-push", report);
    };
  }, []);
  return null;
}
