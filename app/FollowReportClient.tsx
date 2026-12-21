"use client";
import { useEffect } from "react";
import { useAllFollowed } from "./FollowTeams";

// Reports this device's teams for each team's follower number (lib/team-followers.ts, /api/follows): the teams it
// follows (☆, kept on the device), at most once a day, or at once when they change or someone logs in or out here.
// The same random device id as the home screen pop-up (app/AddToHomeScreen.tsx); nothing else about the device is sent.
const ID_KEY = "cc-device-id";
const SENT_KEY = "cc-follow-report";

export default function FollowReportClient({ who }: { who: string }) {
  const followed = useAllFollowed(true);
  const key = [...followed].sort().join(",");
  useEffect(() => {
    try {
      let id = localStorage.getItem(ID_KEY);
      if (!id) {
        id = crypto.randomUUID();
        localStorage.setItem(ID_KEY, id);
      }
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
      const stamp = `${today}|${who}|${key}`;
      if (localStorage.getItem(SENT_KEY) === stamp) return;
      // Nothing to count: a device that follows nothing and isn't logged in only reports once, to clear old teams.
      fetch("/api/follows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device: id, teams: key ? key.split(",") : [] }),
        keepalive: true,
      })
        .then((r) => {
          if (r.ok) localStorage.setItem(SENT_KEY, stamp);
        })
        .catch(() => {});
    } catch {
      // Storage blocked (private mode on some phones): this device just isn't counted.
    }
  }, [key, who]);
  return null;
}
