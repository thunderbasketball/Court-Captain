// Phone app notifications (Earl, Dec 16): the CourtCaptain app (mobile/) gets a push token from Expo once the person
// allows notifications, and its website page reports it (app/api/push) with whoever is logged in (from the session,
// never from the phone). sendPush sends to everyone's phones through Expo's push service; a phone whose app is gone
// (DeviceNotRegistered) is dropped. Logging out there drops it too.
import type { Queryable } from "./sql";

const TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$/;
const EXPO_SEND = "https://exp.host/--/api/v2/push/send";
const CHUNK = 100; // Expo takes up to 100 messages a request

export type PushPlatform = "ios" | "android";
export type PushMessage = { title: string; body: string; url?: string };
type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

// What a phone sent (never trusted): null when it isn't a push token and platform.
export function parsePushReport(body: unknown): { token: string | null; platform: PushPlatform } | null {
  if (!body || typeof body !== "object") return null;
  const { token, platform } = body as Record<string, unknown>;
  if (platform !== "ios" && platform !== "android") return null;
  if (token === null || token === undefined || token === "") return { token: null, platform };
  if (typeof token !== "string" || !TOKEN.test(token)) return null;
  return { token, platform };
}

// The phone's token now belongs to whoever is logged in on it (one statement: two reports at once can't collide).
export async function savePushDevice(
  q: Pick<Queryable, "query">,
  r: { token: string; platform: PushPlatform; coachId: string },
  now: Date,
): Promise<void> {
  await q.query(
    `insert into push_devices (token, coach_id, platform, added_at, seen_at) values ($1, $2, $3, $4, $4)
     on conflict (token) do update set coach_id = excluded.coach_id, platform = excluded.platform, seen_at = excluded.seen_at`,
    [r.token, r.coachId, r.platform, now],
  );
}

// Logged out on that phone: it gets nobody's notifications until someone logs in there again.
export async function forgetPushDevice(q: Pick<Queryable, "query">, token: string): Promise<void> {
  await q.query("delete from push_devices where token = $1", [token]);
}

// How many phones each person has the app on with notifications allowed.
export async function pushPhones(q: Pick<Queryable, "query">, coachId: string): Promise<number> {
  const r = await q.query<{ n: number }>("select count(*)::int as n from push_devices where coach_id = $1", [coachId]);
  return r.rows[0]?.n ?? 0;
}

const clean = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// Sends one notification to every phone of these people. A tap opens `url` (a page of the website) in the app.
// Returns how many phones it went to and how many were dropped (app removed).
export async function sendPush(
  deps: { pool: Pick<Queryable, "query">; fetch?: Fetch },
  coachIds: readonly string[],
  m: PushMessage,
): Promise<{ sent: number; dropped: number }> {
  const ids = [...new Set(coachIds)];
  if (!ids.length) return { sent: 0, dropped: 0 };
  const tokens = (await deps.pool.query<{ token: string }>("select token from push_devices where coach_id = any($1::text[])", [ids])).rows.map(
    (r) => r.token,
  );
  if (!tokens.length) return { sent: 0, dropped: 0 };
  const url = m.url && m.url.startsWith("/") && !m.url.startsWith("//") ? m.url : "/";
  const send: Fetch = deps.fetch ?? ((u, init) => fetch(u, init));
  let sent = 0;
  const gone: string[] = [];
  for (let i = 0; i < tokens.length; i += CHUNK) {
    const part = tokens.slice(i, i + CHUNK);
    const res = await send(EXPO_SEND, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(part.map((to) => ({ to, title: clean(m.title, 100), body: clean(m.body, 300), data: { url }, sound: "default" }))),
    }).catch(() => null);
    if (!res?.ok) continue;
    const out = (await res.json().catch(() => null)) as { data?: { status?: string; details?: { error?: string } }[] } | null;
    (out?.data ?? []).forEach((t, k) => {
      if (t.status === "ok") sent++;
      else if (t.details?.error === "DeviceNotRegistered" && part[k]) gone.push(part[k]);
    });
  }
  if (gone.length) await deps.pool.query("delete from push_devices where token = any($1::text[])", [gone]);
  return { sent, dropped: gone.length };
}
