// Uniform vendor (Thunder's Uniforms card, Directors of Programs; SPEC.md section 15): the vendor's email and who's
// copied (the card's gear), and Email the vendor: the uniform order, GIRLS then BOYS, each team's players by jersey
// number (team, LAST NAME, number, size), then any spares waiting (lib/uniform-spares; numbers only), in the email and as an attached spreadsheet. Each send records its players, so
// the next one has only the new ones (Send everyone: the full list again). A player without a number or size is held back
// until both are set. Each order's number is the date it's sent (20261120; a second that day 20261120-2). Who set or sent
// it is recorded.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { cleanEmail } from "./auth/validate";
import type { Mail } from "./email";
import { hasArea } from "./org-admin";
import { withTx } from "./sql";
import { orgDuplicates } from "./duplicate-numbers";
import { isDup, jerseyName } from "./uniform-fields";
import { orderCounts, sortSpares, spareCount, spareGroups, type Spare } from "./spare-items";
import { pendingSpares, type PendingSpare } from "./uniform-spares";
import { SENT_HERE } from "./uniform-order";
import { TZ } from "./time";

type Deps = { pool: Pool; now: () => Date; sendMail: (m: Mail) => Promise<void> };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const ORG = "thunder"; // uniforms are kept for Thunder's teams
export const MAX_CC = 10;

export type VendorRow = {
  teamId: string;
  team: string;
  gender: string; // "Girls" | "Boys"
  registrantId: string;
  name: string; // jersey name: "McMAHAN"
  number: string | null;
  size: string | null;
  program?: string | null; // the team's Program (Season), for a section per Program (Earl, Dec 24)
  programId?: string | null; // its id (none: a team in no Program); each order is for one Program
};
export type VendorView = {
  email: string | null;
  cc: string[];
  setBy: string | null;
  setAt: Date | null;
  ready: VendorRow[]; // complete and not sent yet
  held: (VendorRow & { missing: string })[]; // not sent yet: missing a number or size, or a number another player on the team has
  sent: (VendorRow & { orderNo: string; sentAt: Date })[]; // already sent (still ordering), with the first order it went on: the card groups them by order (Earl, Dec 31)
  spares: PendingSpare[]; // waiting for the next order
  programs: { key: string; name: string; ready: number; held: number }[]; // each Program with players, earliest first: an order is for one
  last: { orderNo: string; sentAt: Date; sentBy: string; counts: string; everyone: boolean; to: string } | null;
};

const may = (viewer: SessionUser) => hasArea(viewer, "uniforms");

// Every rostered player who ordered a uniform, GIRLS then BOYS, youngest team first, then by jersey number.
async function orderRows(q: Pick<Pool, "query">): Promise<(VendorRow & { sent: boolean; dup: boolean; orderNo: string | null; sentAt: Date | null })[]> {
  const shared = new Map((await orgDuplicates(q, ORG)).map((t) => [t.id, t.numbers])); // a number two players share: not ordered until it's fixed
  const r = await q.query<Omit<VendorRow, "name"> & { lastName: string; sent: boolean; orderNo: string | null; sentAt: Date | null }>(
    `select t.id::text as "teamId", t.name as team, t.gender, p.registrant_id as "registrantId", p.last_name as "lastName",
            u.number, u.size, (s.x is not null) as sent, s.order_no as "orderNo", s.sent_at as "sentAt", pp.name as program, t.program_id::text as "programId"
       from team_players p
       join teams t on t.id = p.team_id
       left join player_programs pp on pp.id = t.program_id
       left join registrations g on g.registrant_id = p.registrant_id
       left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
       left join lateral (select 1 as x, o.order_no, o.sent_at from uniform_vendor_sent s join uniform_vendor_sends o on o.id = s.send_id
                          where ${SENT_HERE} and o.cancelled_at is null
                            and s.number = u.number and s.size = u.size
                            and (u.reorder_at is null or o.sent_at > u.reorder_at) order by o.sent_at, o.id limit 1) s on true
      where coalesce(g.uniform_needed, false) or u.needs_uniform_at is not null
      order by coalesce(pp.starts_on, pp.reg_opens) nulls first, pp.id nulls first, (t.gender = 'Girls') desc, t.grade_sort, lower(t.name),
               case when u.number ~ '^[0-9]+$' then u.number::int end nulls last, u.number, lower(p.last_name)`,
  );
  return r.rows.map(({ lastName, ...x }) => ({ ...x, name: jerseyName(lastName), dup: isDup(x.number, shared.get(x.teamId) ?? []) }));
}

const missingOf = (r: VendorRow & { dup: boolean }) =>
  r.dup ? `duplicate number #${r.number}` : !r.number && !r.size ? "no number or size" : !r.number ? "no number" : !r.size ? "no size" : null;

export async function vendorView(deps: Pick<Deps, "pool">, viewer: SessionUser): Promise<VendorView | null> {
  if (!may(viewer)) return null;
  const [s, rows, last, spares] = await Promise.all([
    deps.pool.query<{ email: string | null; cc: string[]; set_by: string; set_at: Date }>(
      "select email, cc, set_by, set_at from uniform_vendor where org = $1",
      [ORG],
    ),
    orderRows(deps.pool),
    deps.pool.query<{ order_no: string; sent_at: Date; sent_by: string; players: number; pieces: number; everyone: boolean; sent_to: string }>(
      `select order_no, sent_at, sent_by, case when kind = 'spares' then 0 else players end as players, everyone, sent_to,
              (select coalesce(sum(qty), 0)::int from uniform_vendor_spares x where x.send_id = uniform_vendor_sends.id) as pieces
         from uniform_vendor_sends where org = $1 and cancelled_at is null order by sent_at desc, id desc limit 1`,
      [ORG],
    ),
    pendingSpares(deps.pool),
  ]);
  const v = s.rows[0];
  const l = last.rows[0];
  const unsent = rows.filter((r) => !r.sent);
  return {
    email: v?.email ?? null,
    cc: v?.cc ?? [],
    setBy: v?.set_by ?? null,
    setAt: v?.set_at ?? null,
    ready: unsent.filter((r) => !missingOf(r)).map(strip),
    held: unsent.flatMap((r) => {
      const m = missingOf(r);
      return m ? [{ ...strip(r), missing: m }] : [];
    }),
    sent: rows.flatMap((r) => (r.sent && r.orderNo && r.sentAt ? [{ ...strip(r), orderNo: r.orderNo, sentAt: r.sentAt }] : [])),
    spares,
    programs: [...new Map(rows.map((r) => [keyOf(r), r.program ?? "No season"])).entries()].map(([key, name]) => ({
      key,
      name,
      ready: unsent.filter((r) => keyOf(r) === key && !missingOf(r)).length,
      held: unsent.filter((r) => keyOf(r) === key && missingOf(r)).length,
    })),
    last: l ? { orderNo: l.order_no, sentAt: l.sent_at, sentBy: l.sent_by, counts: orderCounts(l.players, l.pieces), everyone: l.everyone, to: l.sent_to } : null,
  };
}
// A Program's key: its id, or "none" for teams in no Program.
const keyOf = (r: Pick<VendorRow, "programId">) => r.programId ?? "none";
const isProgramKey = (v: unknown): v is string => typeof v === "string" && /^(\d{1,18}|none)$/.test(v);
const strip = (r: VendorRow & { sent: boolean; dup: boolean; orderNo?: string | null; sentAt?: Date | null }): VendorRow => {
  const { sent, dup, orderNo, sentAt, ...rest } = r;
  void [sent, dup, orderNo, sentAt];
  return rest;
};

export type PastOrder = {
  orderNo: string;
  sentAt: Date;
  sentBy: string;
  to: string;
  cc: string[];
  everyone: boolean;
  cancelled: { by: string; at: Date } | null;
  canCancel: boolean; // the newest order not cancelled
  spares: Spare[]; // the spares that went with it
  players: (VendorRow & { player: string })[]; // as sent: GIRLS then BOYS, by team, then jersey number; player = first and last name
  program: string; // the Program it was for (an older order: its players' teams' Program)
  programOrder: number; // earliest Program first
  broughtIn: boolean; // a past Season's order brought in from its files (never sent from the app)
};

// A child who never registered keeps the name from the order files in their id: "unregistered:5b-lopez:luke-lakin" is Luke Lakin.
export function keptName(registrantId: string): string | null {
  const m = /^unregistered:[^:]*:(.+)$/.exec(registrantId);
  if (!m) return null;
  return m[1]
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// Past orders, newest first, each with its players as they were sent (Directors of Programs).
export async function pastOrders(deps: Pick<Deps, "pool">, viewer: SessionUser): Promise<PastOrder[] | null> {
  if (!may(viewer)) return null;
  const [sends, players, spares] = await Promise.all([
    deps.pool.query<{
      id: string;
      order_no: string;
      sent_at: Date;
      sent_by: string;
      sent_to: string;
      cc: string[];
      everyone: boolean;
      cancelled_by: string | null;
      cancelled_at: Date | null;
      program: string;
      program_start: string | null;
      past: boolean;
    }>(
      `select o.id::text, o.order_no, o.sent_at, o.sent_by, o.sent_to, o.cc, o.everyone, o.cancelled_by, o.cancelled_at,
              coalesce(pp.name, o.past_season, 'No season') as program, coalesce(pp.starts_on, pp.reg_opens) as program_start,
              o.past_season is not null as past
         from uniform_vendor_sends o
         left join lateral (
           select p.name, p.starts_on, p.reg_opens from player_programs p
            where p.id = coalesce(o.program_id, (select t.program_id from uniform_vendor_sent s join teams t on t.id = s.team_id
                                                  where s.send_id = o.id and t.program_id is not null limit 1))
         ) pp on true
        where o.org = $1 order by o.sent_at desc, o.id desc`,
      [ORG],
    ),
    deps.pool.query<VendorRow & { sendId: string; player: string | null }>(
      `select s.send_id::text as "sendId", s.team_id::text as "teamId", s.team, s.gender, s.registrant_id as "registrantId",
              s.name, s.number, s.size,
              coalesce((select trim(x.first_name || ' ' || x.last_name) from season_players x where x.registrant_id = s.registrant_id limit 1),
                       (select trim(z.first_name || ' ' || z.last_name) from past_registrations z where z.registrant_id = s.registrant_id)) as player
         from uniform_vendor_sent s join uniform_vendor_sends o on o.id = s.send_id
         left join teams t on t.id = s.team_id
        where o.org = $1
        order by (s.gender = 'Girls') desc, t.grade_sort nulls last, lower(s.team),
                 case when s.number ~ '^[0-9]+$' then s.number::int end nulls last, s.number, lower(s.name)`,
      [ORG],
    ),
    deps.pool.query<Spare & { sendId: string }>(
      `select s.send_id::text as "sendId", s.item, s.number, s.size, s.qty from uniform_vendor_spares s join uniform_vendor_sends o on o.id = s.send_id
        where o.org = $1 order by s.id`,
      [ORG],
    ),
  ]);
  const newest = sends.rows.find((o) => !o.cancelled_at && !o.past)?.id;
  const starts = [...new Set(sends.rows.map((o) => o.program_start ?? ""))].sort();
  return sends.rows.map((o) => ({
    orderNo: o.order_no,
    sentAt: o.sent_at,
    sentBy: o.sent_by,
    to: o.sent_to,
    cc: o.cc,
    everyone: o.everyone,
    cancelled: o.cancelled_at ? { by: o.cancelled_by ?? "", at: o.cancelled_at } : null,
    canCancel: o.id === newest,
    spares: sortSpares(spares.rows.filter((s) => s.sendId === o.id).map(({ item, number, size, qty }) => ({ item, number, size, qty }))),
    players: players.rows
      .filter((p) => p.sendId === o.id)
      .map((p) => ({
        teamId: p.teamId,
        team: p.team,
        gender: p.gender,
        registrantId: p.registrantId,
        name: p.name,
        number: p.number,
        size: p.size,
        player: p.player ?? keptName(p.registrantId) ?? p.name,
      })),
    program: o.program,
    programOrder: starts.indexOf(o.program_start ?? ""),
    broughtIn: o.past,
  }));
}

// The gear: the vendor's email (required to send) and up to 10 people copied, one per line or separated by commas.
export async function saveVendor(deps: Pick<Deps, "pool" | "now">, viewer: SessionUser, emailIn: unknown, ccIn: unknown): Promise<Result> {
  if (!may(viewer) || viewer.actingBy) return { ok: false, message: "Only a Director of Programs can change this." };
  const raw = typeof emailIn === "string" ? emailIn.trim() : "";
  const email = raw ? cleanEmail(raw) : null;
  if (raw && !email) return { ok: false, message: "Enter the vendor's email address." };
  const parts = (typeof ccIn === "string" ? ccIn : "").split(/[\s,;]+/).filter(Boolean);
  const cc: string[] = [];
  for (const p of parts) {
    const e = cleanEmail(p);
    if (!e) return { ok: false, message: `"${p.slice(0, 60)}" isn't an email address.` };
    if (!cc.includes(e) && e !== email) cc.push(e);
  }
  if (cc.length > MAX_CC) return { ok: false, message: `Copy up to ${MAX_CC} people.` };
  await deps.pool.query(
    `insert into uniform_vendor (org, email, cc, set_by, set_at) values ($1, $2, $3, $4, $5)
     on conflict (org) do update set email = $2, cc = $3, set_by = $4, set_at = $5`,
    [ORG, email, cc, `${viewer.firstName} ${viewer.lastName}`, deps.now()],
  );
  return { ok: true };
}

// The order as it will go out (the preview and the send build it the same way): the vendor, the Cc (with the sender
// always copied, when they have an email on file), the next order number, and the new players (or everyone).
export type OrderDraft = {
  to: string;
  cc: string[];
  senderCopied: boolean; // false: the sender has no email on file
  orderNo: string;
  subject: string;
  text: string;
  filename: string;
  rows: VendorRow[];
  spares: PendingSpare[]; // waiting: they go with it
  programId: string | null; // the Program it's for (none: teams in no Program)
};

// Who an order goes to (the vendor, its Cc and the sender), its number and date; or why it can't be sent.
export async function orderHead(q: Pick<Pool, "query">, viewer: SessionUser, now: Date) {
  const [v, me] = await Promise.all([
    q.query<{ email: string | null; cc: string[] }>("select email, cc from uniform_vendor where org = $1", [ORG]),
    q.query<{ email: string | null }>("select email from users where coach_id = $1", [viewer.coachId]),
  ]);
  const to = v.rows[0]?.email;
  if (!to) return { ok: false as const, message: "Set the vendor's email first (the gear on this card)." };
  const sender = cleanEmail(me.rows[0]?.email);
  const cc = [...v.rows[0].cc];
  if (sender && sender !== to && !cc.includes(sender)) cc.push(sender);
  const day = now.toLocaleDateString("en-CA", { timeZone: TZ }).replace(/-/g, ""); // 20261120 (Eastern)
  const sameDay = await q.query<{ n: number }>("select count(*)::int as n from uniform_vendor_sends where org = $1 and order_no like $2", [
    ORG,
    `${day}%`,
  ]);
  return {
    ok: true as const,
    to,
    cc,
    senderCopied: !!sender,
    orderNo: sameDay.rows[0].n ? `${day}-${sameDay.rows[0].n + 1}` : day,
    by: `${viewer.firstName} ${viewer.lastName}`,
    date: now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ }),
  };
}

async function draftOrder(
  q: Pick<Pool, "query">,
  viewer: SessionUser,
  everyone: boolean,
  now: Date,
  program: string,
): Promise<{ ok: true; draft: OrderDraft } | { ok: false; message: string }> {
  const head = await orderHead(q, viewer, now);
  if (!head.ok) return head;
  // One Program's players only (Earl, Dec 24); spares waiting go with it.
  const all = (await orderRows(q)).filter((r) => keyOf(r) === program);
  const rows = all.filter((r) => !missingOf(r) && (everyone || !r.sent)).map(strip);
  const spares = await pendingSpares(q);
  if (!rows.length && !spares.length) return { ok: false, message: everyone ? "No uniforms to send yet." : "No new uniforms to send." };
  const { to, cc, senderCopied, orderNo, by, date } = head;
  const programName =
    program === "none"
      ? null
      : (all[0]?.program ?? (await q.query<{ name: string }>("select name from player_programs where id = $1 and org = $2", [program, ORG])).rows[0]?.name ?? null);
  return {
    ok: true,
    draft: {
      to,
      cc,
      senderCopied,
      orderNo,
      subject: `Thunder Basketball uniform order #${orderNo}${programName ? ` (${programName})` : ""}: ${orderCounts(rows.length, spareCount(spares))}`,
      text: orderText(rows, everyone, by, date, orderNo, spares, programName),
      filename: `Thunder uniform order ${orderNo}.csv`,
      rows,
      spares,
      programId: program === "none" ? null : program,
    },
  };
}

// Preview: the email exactly as Send would send it now (nothing is recorded or sent).
export async function previewVendorOrder(
  deps: Pick<Deps, "pool" | "now">,
  viewer: SessionUser,
  everyone: boolean,
  program: unknown,
): Promise<Result<{ draft: Omit<OrderDraft, "rows" | "spares" | "programId"> & { players: number } }>> {
  if (!may(viewer) || viewer.actingBy) return { ok: false, message: "Only a Director of Programs can send the uniform order." };
  if (!isProgramKey(program)) return { ok: false, message: "Pick the Program this order is for." };
  const d = await draftOrder(deps.pool, viewer, everyone, deps.now(), program);
  if (!d.ok) return d;
  const { rows, spares, programId, ...rest } = d.draft;
  void [spares, programId];
  return { ok: true, draft: { ...rest, players: rows.length } };
}

// Email the vendor: the new players (or, `everyone`, every complete one), in one transaction with the record of who was
// sent; if the email fails nothing is recorded.
export async function sendToVendor(
  deps: Deps,
  viewer: SessionUser,
  everyone: boolean,
  program: unknown,
): Promise<Result<{ players: number; orderNo: string; counts: string }>> {
  if (!may(viewer) || viewer.actingBy) return { ok: false, message: "Only a Director of Programs can send the uniform order." };
  if (!isProgramKey(program)) return { ok: false, message: "Pick the Program this order is for." };
  return withTx(deps.pool, async (q) => {
    await q.query("select pg_advisory_xact_lock(hashtext('uniform-vendor:' || $1))", [ORG]);
    const now = deps.now();
    const d = await draftOrder(q, viewer, everyone, now, program);
    if (!d.ok) return d;
    const { to, cc, orderNo, rows, spares, programId } = d.draft;
    const send = await q.query<{ id: string }>(
      `insert into uniform_vendor_sends (org, order_no, sent_to, cc, players, everyone, sent_by, sent_at, kind, program_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id::text`,
      [ORG, orderNo, to, cc, rows.length, everyone, `${viewer.firstName} ${viewer.lastName}`, now, rows.length ? "players" : "spares", programId],
    );
    await q.query("update uniform_vendor_spares set send_id = $1 where id = any($2::bigint[]) and send_id is null", [send.rows[0].id, spares.map((x) => x.id)]);
    await q.query(
      `insert into uniform_vendor_sent (send_id, team_id, registrant_id, team, gender, name, number, size)
       select $2, (x->>'teamId')::bigint, x->>'registrantId', x->>'team', x->>'gender', x->>'name', x->>'number', x->>'size'
         from jsonb_array_elements($1::jsonb) x`,
      [JSON.stringify(rows), send.rows[0].id],
    );
    await deps.sendMail({
      to,
      cc,
      subject: d.draft.subject,
      text: d.draft.text,
      attachments: [{ filename: d.draft.filename, content: orderCsv(rows, orderNo, spares), contentType: "text/csv" }],
    });
    return { ok: true as const, players: rows.length, orderNo, counts: orderCounts(rows.length, spareCount(spares)) };
  });
}

// Cancel order (the newest one not cancelled; it had errors): kept and marked cancelled with who and when, its players
// count as not sent again and its spares wait for the next order (fix them, then Email the vendor sends a corrected order
// with a new number). `notify`: also
// email the vendor (and the order's Cc, with the person cancelling copied) that it's cancelled. If that email fails,
// nothing changes.
export async function cancelOrder(deps: Deps, viewer: SessionUser, orderNo: unknown, notify: boolean): Promise<Result> {
  if (!may(viewer) || viewer.actingBy) return { ok: false, message: "Only a Director of Programs can cancel an order." };
  if (typeof orderNo !== "string" || !/^[0-9]{8}(-[0-9]{1,3})?$/.test(orderNo)) return { ok: false, message: "Pick an order." };
  return withTx(deps.pool, async (q) => {
    await q.query("select pg_advisory_xact_lock(hashtext('uniform-vendor:' || $1))", [ORG]);
    const o = await q.query<{ id: string; order_no: string; sent_to: string; cc: string[]; players: number; pieces: number }>(
      `select id::text, order_no, sent_to, cc, case when kind = 'spares' then 0 else players end as players,
              (select coalesce(sum(qty), 0)::int from uniform_vendor_spares x where x.send_id = uniform_vendor_sends.id) as pieces
         from uniform_vendor_sends
        where org = $1 and cancelled_at is null order by sent_at desc, id desc limit 1`,
      [ORG],
    );
    const last = o.rows[0];
    if (!last || last.order_no !== orderNo) return { ok: false as const, message: "Only the newest order can be cancelled." };
    const by = `${viewer.firstName} ${viewer.lastName}`;
    await q.query("update uniform_vendor_sends set cancelled_by = $2, cancelled_at = $3 where id = $1", [last.id, by, deps.now()]);
    // Its spares wait again (the cancelled order keeps its own list); shorts join any of that size already waiting.
    await q.query(
      `with back as (select item, number, size, qty, added_by, added_at from uniform_vendor_spares where send_id = $1 order by id),
            joined as (update uniform_vendor_spares w set qty = least(200, w.qty + b.qty) from back b
                        where w.send_id is null and w.item = 'shorts' and b.item = 'shorts' and w.size = b.size returning w.size)
       insert into uniform_vendor_spares (item, number, size, qty, added_by, added_at)
       select item, number, size, qty, added_by, added_at from back where not (item = 'shorts' and size in (select size from joined))`,
      [last.id],
    );
    if (notify) {
      const me = cleanEmail((await q.query<{ email: string | null }>("select email from users where coach_id = $1", [viewer.coachId])).rows[0]?.email);
      const cc = [...last.cc];
      if (me && me !== last.sent_to && !cc.includes(me)) cc.push(me);
      await deps.sendMail({
        to: last.sent_to,
        cc,
        subject: `CANCELLED: Thunder Basketball uniform order #${last.order_no}`,
        text: [
          "Hi,",
          "",
          `Please cancel Thunder Basketball's uniform order #${last.order_no} (${orderCounts(last.players, last.pieces)}). It had errors; we'll send a corrected order with a new order number.`,
          "",
          `Cancelled by ${by}.`,
        ].join("\n"),
      });
    }
    return { ok: true as const };
  });
}

// GIRLS then BOYS; with more than one Program in the order (Earl, Dec 24), each Program's own: WINTER (26/27) · GIRLS.
const sections = (rows: VendorRow[]) => {
  const programs = [...new Set(rows.map((r) => r.program ?? null))];
  return programs.flatMap((p) =>
    ["Girls", "Boys"]
      .map((g) => ({
        label: `${programs.length > 1 ? `${(p ?? "No season").toUpperCase()} · ` : ""}${g.toUpperCase()}`,
        rows: rows.filter((r) => (r.program ?? null) === p && r.gender === g),
      }))
      .filter((s) => s.rows.length),
  );
};

export function orderText(
  rows: VendorRow[],
  everyone: boolean,
  by: string,
  date: string,
  orderNo: string,
  spares: Spare[] = [],
  program: string | null = null,
): string {
  const lines = [
    "Hi,",
    "",
    `Here is Thunder Basketball's uniform order #${orderNo}${program ? ` for ${program}` : ""}: ${rows.length ? `${orderCounts(rows.length, 0, everyone ? "player" : "new player")} (team, last name, number, size)${spares.length ? ` and ${orderCounts(0, spareCount(spares))}` : ""}` : orderCounts(0, spareCount(spares))}.${spares.some((x) => x.item !== "shorts") ? " Spares have no names." : ""} The same list is attached as a spreadsheet.`,
  ];
  for (const s of sections(rows)) {
    lines.push("", s.label);
    let team = "";
    for (const r of s.rows) {
      if (team && r.team !== team) lines.push("");
      team = r.team;
      lines.push(`${r.team}  ${r.name}  #${r.number}  ${r.size}`);
    }
  }
  for (const g of spareGroups(spares)) {
    lines.push("", `SPARE ${g.many.toUpperCase()} (${spareCount(g.rows)})${g.key === "set" ? ": jersey and shorts" : ""}`);
    for (const r of g.rows) lines.push(r.item === "shorts" ? `${r.size}  x ${r.qty}` : `#${r.number}  ${r.size}`);
  }
  lines.push("", `Sent by ${by} on ${date}.`);
  return lines.join("\n");
}

// A spreadsheet cell: never a formula (= + - @ get a leading '), quoted when it holds a comma, quote or line break.
export const csvCell = (v: string | null) => {
  const s = /^[=+\-@\t\r]/.test(v ?? "") ? `'${v}` : (v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Like the order sheet: GIRLS, its teams' rows (a blank row between teams), then BOYS.
export function orderCsv(rows: VendorRow[], orderNo: string, spares: Spare[] = []): string {
  const out = [[`Thunder Basketball uniform order #${orderNo}`], ...(rows.length ? [[], ["Team", "Last name", "Number", "Size"]] : [])];
  for (const s of sections(rows)) {
    out.push([], [s.label]);
    let team = "";
    for (const r of s.rows) {
      if (team && r.team !== team) out.push([]);
      team = r.team;
      out.push([r.team, r.name, r.number ?? "", r.size ?? ""]);
    }
  }
  // Spares: no names. Shorts have no number: how many of each size.
  const numbered = spareGroups(spares.filter((x) => x.item !== "shorts"));
  if (numbered.length) out.push([], ["SPARES"], ["Item", "", "Number", "Size"]);
  for (const g of numbered) for (const r of g.rows) out.push([g.one, "", r.number ?? "", r.size]);
  const shorts = spares.filter((x) => x.item === "shorts");
  if (shorts.length) out.push([], ["SPARE SHORTS"], ["Size", "Quantity"], ...shorts.map((r) => [r.size, String(r.qty)]));
  return out.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
