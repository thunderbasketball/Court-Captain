// Waivers still to sign (Earl, Dec 21: each player needs their player waivers, each parent their own parent waivers;
// lib/waivers.ts). For a logged-in parent whose cell is on a tryout sign-up (parent 1 or parent 2): its player waivers
// no parent has signed in their current words, and their own parent waivers not signed in the current words. Shown as
// a pop-up (app/WaiversPopup.tsx) until signed: a 2nd parent's first login, or anyone after a waiver's words change.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { withTx, type Queryable } from "./sql";
import { PARENT_WAIVERS, PLAYER_WAIVERS, WAIVERS } from "./waivers";

type Q = Pick<Queryable, "query">;
export type DuePlayer = {
  signupId: string;
  player: string;
  program: string;
  org: string;
  waivers: string[];
}; // waiver keys
export type WaiversDue = { name: string; cell: string; players: DuePlayer[] };

export async function waiversDue(
  q: Q,
  coachId: string,
): Promise<WaiversDue | null> {
  const u = (
    await q.query<{ cell: string | null; name: string }>(
      "select cell, first_name || ' ' || last_name as name from users where coach_id = $1",
      [coachId],
    )
  ).rows[0];
  if (!u?.cell) return null;
  const r = await q.query<{
    id: string;
    player: string;
    program: string;
    org: string;
    signed: { waiver: string; version: string; cell: string }[];
  }>(
    `select s.id::text, s.first_name || ' ' || s.last_name as player, p.name as program, p.org,
            coalesce((select json_agg(json_build_object('waiver', w.waiver, 'version', w.version, 'cell', w.signer_cell))
                        from tryout_waivers w where w.signup_id = s.id), '[]') as signed
       from tryout_signups s join player_programs p on p.id = s.program_id
      where $1 in (s.parent_cell, s.parent2_cell) and (p.ends_on is null or p.ends_on >= now())
      order by s.created_at, s.id`,
    [u.cell],
  );
  const players = r.rows
    .map((s) => {
      const has = (key: string, version: string, mine: boolean) =>
        s.signed.some(
          (x) =>
            x.waiver === key &&
            x.version === version &&
            (!mine || x.cell === u.cell),
        );
      const waivers = [
        ...PLAYER_WAIVERS.filter((w) => !has(w.key, w.version, false)),
        ...PARENT_WAIVERS.filter((w) => !has(w.key, w.version, true)),
      ].map((w) => w.key);
      return {
        signupId: s.id,
        player: s.player,
        program: s.program,
        org: s.org,
        waivers,
      };
    })
    .filter((p) => p.waivers.length);
  return players.length ? { name: u.name, cell: u.cell, players } : null;
}

const clean = (v: unknown) => {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t.length >= 2 && t.length <= 80 && /^[\p{L}][\p{L} .'\-]*$/u.test(t)
    ? t
    : null;
};

// Signs every waiver now due for this person (worked out again here, never from the browser): all must be checked.
export async function signDueWaivers(
  deps: { pool: Pool; now: () => Date },
  viewer: SessionUser,
  input: { waivers?: unknown; signature?: unknown; playerSignature?: unknown },
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (viewer.actingBy)
    return { ok: false, message: "Only they can sign their waivers." };
  const signature = clean(input.signature);
  if (!signature) return { ok: false, message: "Type your full name to sign." };
  const checked = Array.isArray(input.waivers) ? input.waivers : [];
  return withTx(deps.pool, async (q) => {
    const due = await waiversDue(q, viewer.coachId);
    if (!due) return { ok: true as const };
    const keys = [...new Set(due.players.flatMap((p) => p.waivers))];
    const missing = WAIVERS.filter(
      (w) => keys.includes(w.key) && !checked.includes(w.key),
    );
    if (missing.length)
      return {
        ok: false as const,
        message: `Agree to the ${missing.map((w) => w.title).join(", ")} to finish.`,
      };
    const playerSign = WAIVERS.some((w) => w.player && keys.includes(w.key))
      ? clean(input.playerSignature)
      : null;
    if (WAIVERS.some((w) => w.player && keys.includes(w.key)) && !playerSign)
      return {
        ok: false as const,
        message:
          "The player types their name to agree to the Player Expectations.",
      };
    for (const p of due.players)
      for (const key of p.waivers) {
        const w = WAIVERS.find((x) => x.key === key)!;
        await q.query(
          `insert into tryout_waivers (signup_id, kind, waiver, version, signer_cell, signed_name, signed_at, player_name)
           values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (signup_id, waiver, version, signer_cell) do nothing`,
          [
            p.signupId,
            w.kind,
            w.key,
            w.version,
            due.cell,
            signature,
            deps.now(),
            w.player ? playerSign : null,
          ],
        );
      }
    return { ok: true as const };
  });
}
