import { createHash } from "node:crypto";
import { currentUser } from "@/lib/auth/server";
import FollowReportClient from "./FollowReportClient";

// The follower number's report (app/FollowReportClient.tsx): reports again when someone logs in or out on this device,
// since a logged-in person's own teams (staff or family) count too. Only whether, and as whom, someone is logged in is
// passed (as a short hash), never their details.
export default async function FollowReport() {
  const user = await currentUser().catch(() => null);
  const who = user && !user.actingBy ? createHash("sha256").update(user.coachId).digest("hex").slice(0, 8) : "out";
  return <FollowReportClient who={who} />;
}
