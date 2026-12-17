// Phone notifications for the CourtCaptain app (Earl, Dec 17; step 2b): every 15 minutes (the weekly-emails job), each
// person with the app and notifications allowed is told what the website's pop-ups would ask them now:
// - Confirm your games: when their week's confirm pop-up starts (lib/game-confirm.ts confirmDue: a game within 96
//   hours not confirmed as it is now), once per week; once more 24 hours later if still not confirmed; and once when a
//   game changes or is added after they confirmed.
// - Rate the officiating: Head Coaches with played games not rated (lib/official-ratings.ts rateDue), once per Game Day.
// Never between 9 PM and 8 AM Eastern (they go out at 8 AM). Each is claimed in push_sent before it's sent: never twice.
// A tap opens the website's home page in the app, where the pop-up is waiting.
import { createHash } from "node:crypto";
import { confirmDue } from "./game-confirm";
import { rateDue } from "./official-ratings";
import { sendPush, type PushMessage } from "./push";
import type { Queryable } from "./sql";
import { localParts } from "./time";

type Q = Pick<Queryable, "query">;
export type ReminderDeps = {
  pool: Q;
  now: () => Date;
  fetch?: Parameters<typeof sendPush>[0]["fetch"];
  // For tests: the pop-up rules (default: the website's own).
  confirmDue?: typeof confirmDue;
  rateDue?: typeof rateDue;
};

const AGAIN_HOURS = 24;
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

// Quiet hours: 9 PM to 8 AM Eastern.
export function quietNow(now: Date): boolean {
  const h = localParts(now).hour;
  return h >= 21 || h < 8;
}

// Claims a reminder for this person (false: already sent).
async function claim(q: Q, coachId: string, key: string, now: Date): Promise<boolean> {
  const r = await q.query("insert into push_sent (coach_id, key, sent_at) values ($1, $2, $3) on conflict do nothing", [coachId, key, now]);
  return (r.rowCount ?? 0) > 0;
}
async function sentAt(q: Q, coachId: string, key: string): Promise<Date | null> {
  return (await q.query<{ at: Date }>("select sent_at as at from push_sent where coach_id = $1 and key = $2", [coachId, key])).rows[0]?.at ?? null;
}

export async function runPushReminders(deps: ReminderDeps): Promise<{ sent: number }> {
  const now = deps.now();
  if (quietNow(now)) return { sent: 0 };
  const due = deps.confirmDue ?? confirmDue;
  const rate = deps.rateDue ?? rateDue;
  const people = (await deps.pool.query<{ coach_id: string }>("select distinct coach_id from push_devices order by coach_id")).rows.map((r) => r.coach_id);
  let sent = 0;
  const send = async (coachId: string, key: string, m: PushMessage) => {
    if (!(await claim(deps.pool, coachId, key, now))) return;
    const r = await sendPush({ pool: deps.pool, fetch: deps.fetch }, [coachId], m);
    if (r.sent) sent++;
  };
  for (const coachId of people) {
    try {
      const c = await due(deps.pool, coachId, now);
      if (c) {
        const first = c.days[0];
        const what = `${c.teams.join(", ")}: ${c.days.map(dayName).join(", ")}`;
        if (c.change) {
          await send(coachId, `change:${short(c.unseen.join("|"))}`, { title: "A game changed", body: `${what}. Tap to see it and confirm.`, url: "/" });
        } else if (await claim(deps.pool, coachId, `confirm:${first}`, now)) {
          const r = await sendPush({ pool: deps.pool, fetch: deps.fetch }, [coachId], { title: "Confirm your games", body: `${what}. Tap to confirm.`, url: "/" });
          if (r.sent) sent++;
        } else {
          const at = await sentAt(deps.pool, coachId, `confirm:${first}`);
          if (at && now.getTime() - at.getTime() >= AGAIN_HOURS * 3_600_000) {
            await send(coachId, `confirm-again:${first}`, { title: "Still to confirm", body: `${what}. Tap to confirm your games.`, url: "/" });
          }
        }
      }
      const g = await rate(deps.pool, coachId, now);
      if (g) {
        await send(coachId, `rate:${g.lastDay}`, {
          title: "Rate the officiating",
          body: `${g.count} game${g.count === 1 ? "" : "s"} to rate (1 to 5, anonymous). Tap to rate.`,
          url: "/",
        });
      }
    } catch (e) {
      console.error("Phone reminder failed:", e);
    }
  }
  return { sent };
}
