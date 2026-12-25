import type { Pool } from "pg";
import type { Mail } from "./email";
import { ordinal } from "./grades";
import { localParts, zonedTime } from "./time";

// The daily tryout summary (Earl, Dec 25): each morning from 7 AM Eastern, an organization's Directors of Programs (its
// Owners when it has none) get one email per Season with tryouts that had sign-ups or withdrawals in the 24 hours before
// 7 AM: who signed up (grade, Boys/Girls, which link brought them), who withdrew, and the totals. Nothing to report: no
// email. Started by the 15-minute job (app/api/jobs/fee-payments); each Director's email is claimed in push_sent first,
// so it's never sent twice.
export const DIGEST_HOUR = 7;

type Deps = { pool: Pool; now: () => Date; send?: (m: Mail) => Promise<void>; appUrl?: string };

type Row = { program_id: string; org: string; season: string; name: string; gender: string; grade: string; source: string | null; kind: "new" | "withdrawn" };

export async function runTryoutDigest(deps: Deps): Promise<{ sent: number }> {
  const now = deps.now();
  const t = localParts(now);
  if (t.hour < DIGEST_HOUR) return { sent: 0 };
  const end = zonedTime(t.year, t.month, t.day, DIGEST_HOUR);
  const y = localParts(new Date(end.getTime() - 12 * 3600_000)); // yesterday's date, safe across a time change
  const start = zonedTime(y.year, y.month, y.day, DIGEST_HOUR);
  const day = `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;

  const rows = (
    await deps.pool.query<Row>(
      `select p.id::text as program_id, p.org, p.name as season, s.first_name || ' ' || s.last_name as name, s.gender, s.grade, s.source,
              'new' as kind
         from tryout_signups s join player_programs p on p.id = s.program_id
        where s.created_at >= $1 and s.created_at < $2
       union all
       select p.id::text, p.org, p.name, s.first_name || ' ' || s.last_name, s.gender, s.grade, s.source, 'withdrawn'
         from tryout_signups s join player_programs p on p.id = s.program_id
        where s.withdrawn_at >= $1 and s.withdrawn_at < $2
        order by 1, 8, 6, 5, 4`,
      [start, end],
    )
  ).rows;
  if (!rows.length) return { sent: 0 };

  const byProgram = new Map<string, Row[]>();
  for (const r of rows) byProgram.set(r.program_id, [...(byProgram.get(r.program_id) ?? []), r]);
  const site = (deps.appUrl || "http://localhost:3000").replace(/\/+$/, "");
  let sent = 0;
  for (const [programId, list] of byProgram) {
    const { org, season } = list[0];
    const totals = (
      await deps.pool.query<{ signed: number; withdrawn: number }>(
        `select count(*) filter (where withdrawn_at is null)::int as signed, count(*) filter (where withdrawn_at is not null)::int as withdrawn
           from tryout_signups where program_id = $1`,
        [programId],
      )
    ).rows[0];
    const fresh = list.filter((r) => r.kind === "new");
    const gone = list.filter((r) => r.kind === "withdrawn");
    const line = (r: Row) => `- ${r.name}: ${r.gender} ${ordinal(r.grade)} grade${r.kind === "new" && r.source ? ` (via ${r.source})` : ""}`;
    const subject = `${season} tryouts: ${[fresh.length ? `${fresh.length} new` : "", gone.length ? `${gone.length} withdrew` : ""].filter(Boolean).join(", ")}`;
    const text = [
      `Tryout sign-ups for ${season} in the 24 hours before ${DIGEST_HOUR} AM today:`,
      ...(fresh.length ? ["", `New (${fresh.length}):`, ...fresh.map(line)] : []),
      ...(gone.length ? ["", `Withdrew (${gone.length}):`, ...gone.map(line)] : []),
      "",
      `Now ${totals.signed} signed up${totals.withdrawn ? ` (${totals.withdrawn} withdrawn)` : ""}.`,
      `See them all in Programs → ${season} → Tryout registration: ${site}/`,
    ].join("\n");
    for (const who of await recipients(deps.pool, org)) {
      const claimed = await deps.pool.query("insert into push_sent (coach_id, key, sent_at) values ($1, $2, $3) on conflict do nothing", [
        who.coach_id,
        `tryout-digest:${programId}:${day}`,
        now,
      ]);
      if (!claimed.rowCount || !deps.send) continue;
      try {
        await deps.send({ to: who.email, subject, text });
        sent++;
      } catch (e) {
        console.error(`Tryout summary email failed (${subject}):`, e);
      }
    }
  }
  return { sent };
}

// The organization's Directors of Programs (the 'players' area), else its Owners; only those with an email.
async function recipients(q: Pool, org: string) {
  return (
    await q.query<{ coach_id: string; email: string }>(
      `select u.coach_id, coalesce(u.verified_email, u.email) as email from users u
        where coalesce(u.verified_email, u.email) is not null
          and ((has_role(u.coach_id, $1, 'Director')
                and exists (select 1 from active_director_areas a where a.coach_id = u.coach_id and a.org = $1 and a.area = 'players'))
            or (not exists (select 1 from active_director_areas a where a.org = $1 and a.area = 'players')
                and has_role(u.coach_id, $1, 'Owner')))
        order by u.coach_id`,
      [org],
    )
  ).rows;
}
