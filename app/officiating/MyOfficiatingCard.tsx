import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { myOfficiating } from "@/lib/officiating-schedule";
import { TZ } from "@/lib/time";
import OfficiatingGames from "../me/OfficiatingGames";
import OfficialIncidents from "./OfficialIncidents";
import OfficialConflicts from "./OfficialConflicts";
import PastOfficiating from "./PastOfficiating";

const clock = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

// An official's own games on their officials group's Home (as on My dashboard): each game with ✓ / ✗, the gym and
// Directions, their referee spot and partner. Answering is theirs only (never while someone views as them).
// `conflicts`: false when 🚫 My team conflicts is its own card beside this one (the new view's Official view).
export default async function MyOfficiatingCard({ user, conflicts = true }: { user: SessionUser; conflicts?: boolean }) {
  const games = await myOfficiating({ pool: db, now: () => new Date() }, user.coachId);
  // Under the coming games: the past week's League games, to report technicals and ejections (app/officiating/OfficialIncidents).
  if (!games.length)
    return (
      <div className="space-y-2">
        <p className="text-sm text-zinc-500">No coming games assigned to you yet. They show here as soon as an assigner puts you on one.</p>
        <OfficialIncidents user={user} />
        <PastOfficiating user={user} />
        {conflicts && <OfficialConflicts user={user} />}
      </div>
    );
  return (
    <div className="space-y-2">
      <OfficiatingGames
        canAnswer={!user.actingBy}
        games={games.map((g) => ({
          id: g.id,
          kind: g.league ?? g.kind,
          group: g.group,
          orgName: g.orgName,
          home: g.home,
          away: g.away,
          day: g.start.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }),
          time: clock(g.start),
          place: g.place,
          address: g.address,
          directions: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(g.address ?? g.place)}`,
          position: g.position,
          partner: g.partner,
          replaceAsked: g.replaceAsked,
          answer: g.answer,
          started: g.started,
          suspended: g.suspended,
        }))}
      />
      <OfficialIncidents user={user} />
      <PastOfficiating user={user} />
      {conflicts && <OfficialConflicts user={user} />}
    </div>
  );
}
