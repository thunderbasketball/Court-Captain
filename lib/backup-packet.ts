// Game Day backup packet (SPEC.md section 13, Doomsday): if CourtCaptain, the live site or the database is down on a Game
// Day, the League can still run on paper. Every night at midnight Eastern from Sunday night through Friday night
// (netlify/functions/backup-packet.mjs → app/api/jobs/backup-packet), and on demand (the CourtCaptain page), CourtCaptain's
// Owners are emailed, for each Scenic City Game Day in the next 7 days: the schedule by facility, the schedule by division,
// a scoresheet per game with both rosters, and the coach contact list. Each is a self-contained web page (opens in any
// browser on a phone or computer, no login, no internet needed once saved) laid out for 8.5 × 11 paper; the email's text
// also has the schedule, in case attachments won't open.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { LEAGUE_STAFF_SQL } from "./org-metrics";
import { orgGameDays, type DayGame, type GameDay } from "./org-game-days";
import { formatCell } from "./phone";
import { gymScoresheets, ineligibleLine, type Scoresheet, type SheetSuspension, type SheetTeam } from "./scoresheets";
import { easternDate } from "./time";

type Deps = { pool: Pool; now: () => Date; mail: (m: Mail) => Promise<void> };
const ORG = "scenic-city";
const RANK = ["Coed", "Boys", "Girls"];

const esc = (s: string | null | undefined) =>
  (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const clock = (t: string | null) => {
  if (!t) return "TBA";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const longDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const stamp = (now: Date) =>
  now.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const byTime = (a: DayGame, b: DayGame) => (a.starts ?? "99").localeCompare(b.starts ?? "99") || (a.court ?? "").localeCompare(b.court ?? "");

const CSS = `@page{size:8.5in 11in;margin:0.5in}*{box-sizing:border-box}body{font:13px/1.35 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#000;margin:0;background:#eee}
.page{background:#fff;width:8.5in;max-width:100%;margin:12px auto;padding:0.5in;box-shadow:0 1px 4px #0003}
@media print{body{background:#fff}.page{margin:0;padding:0;box-shadow:none;width:auto}.noprint{display:none}}
h1{font-size:20px;margin:0}h2{font-size:15px;margin:14px 0 4px}.sub{font-size:12px;color:#444}.top{border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #888;padding:3px 5px;text-align:left;vertical-align:top}th{background:#eee;font-size:11px}
.block{break-inside:avoid}.sheet{break-after:page}.sheet:last-child{break-after:auto}.small{font-size:11px}.foot{margin-top:14px;border-top:1px solid #bbb;padding-top:4px;font-size:10px;color:#555}
.note{background:#fff7d6;border:1px solid #e0c060;padding:6px 8px;margin:8px auto;width:8.5in;max-width:100%;font-size:12px}`;
const page = (title: string, body: string, now: Date) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body>` +
  `<p class="note noprint">Backup copy from CourtCaptain, made ${esc(stamp(now))}. Print it (File → Print, or Share → Print on a phone). Changes made after that time aren't in it.</p>` +
  body +
  `</body></html>`;

function header(g: GameDay, what: string, n: number) {
  return `<div class="top"><div class="sub">${esc(g.leagues.join(" · "))}</div><h1>Scenic City Basketball: ${esc(longDate(g.day))}</h1><div class="sub">${esc(what)} · ${n} game${n === 1 ? "" : "s"}${g.waiting ? ` · ${g.waiting} not published yet (not included)` : ""}</div></div>`;
}

// The schedule by facility: each gym's games by time, on its own block (kept whole on a page where it fits).
export function byFacility(g: GameDay, now: Date): string {
  const gyms = [...new Set(g.atGyms.map((x) => x.gym ?? "Gym to be set"))].sort();
  const blocks = gyms
    .map((k) => {
      const list = g.atGyms.filter((x) => (x.gym ?? "Gym to be set") === k).sort(byTime);
      return `<section class="block"><h2>${esc(k)} <span class="small">(${list.length})</span></h2><table><tr><th style="width:0.8in">Time</th><th style="width:1in">Court</th><th>Home</th><th>Away</th><th style="width:1.3in">Division</th></tr>${list
        .map((x) => `<tr><td><b>${clock(x.starts)}</b></td><td class="small">${esc(x.court)}</td><td>${esc(x.home)}</td><td>${esc(x.away)}</td><td class="small">${esc(x.group)}</td></tr>`)
        .join("")}</table></section>`;
    })
    .join("");
  return page(`Schedule by facility ${g.day}`, `<div class="page">${header(g, "All games by facility", g.atGyms.length)}${blocks || "<p>No published games.</p>"}<div class="foot">CourtCaptain backup · ${esc(stamp(now))}</div></div>`, now);
}

// The schedule by division: youngest first, Coed, Boys, Girls.
export function byDivision(g: GameDay, now: Date): string {
  const divs = [...new Set(g.ours.map((x) => x.division))].sort((a, b) => {
    const x = g.ours.find((y) => y.division === a)!;
    const y = g.ours.find((z) => z.division === b)!;
    return x.low - y.low || RANK.indexOf(x.gender) - RANK.indexOf(y.gender);
  });
  const blocks = divs
    .map((k) => {
      const list = g.ours.filter((x) => x.division === k).sort(byTime);
      return `<section class="block"><h2>${esc(k)} <span class="small">(${list.length})</span></h2><table><tr><th style="width:0.8in">Time</th><th style="width:0.9in">Grade</th><th>Home</th><th>Away</th><th style="width:1.9in">Gym · Court</th></tr>${list
        .map(
          (x) =>
            `<tr><td><b>${clock(x.starts)}</b></td><td class="small">${esc(x.group.replace(` ${x.gender}`, ""))}</td><td>${esc(x.home)}</td><td>${esc(x.away)}</td><td class="small">${esc(x.gym ? `${x.gym}${x.court ? ` · ${x.court}` : ""}` : "TBA")}</td></tr>`,
        )
        .join("")}</table></section>`;
    })
    .join("");
  return page(`Schedule by division ${g.day}`, `<div class="page">${header(g, "All games by division", g.ours.length)}${blocks || "<p>No published games.</p>"}<div class="foot">CourtCaptain backup · ${esc(stamp(now))}</div></div>`, now);
}

// One scoresheet per game, always on one page (Earl, Nov 30), with both rosters, as the Grid's 🖨 Scoresheets prints them.
// Both teams' tables share FIT rows: every player gets a row, the blank rows left over are split between the two teams;
// rosters longer than that together make the rows shorter instead.
const FIT = 26;
const ROW_PX = 17;
const fitRows = (home: number, away: number) => {
  const extra = Math.max(0, FIT - home - away);
  const total = Math.max(FIT, home + away);
  return { home: home + Math.ceil(extra / 2), away: away + Math.floor(extra / 2), px: Math.floor((ROW_PX * FIT) / total) };
};
// REC: black on white in a black box; COMP: white on black (as on the printed scoresheet).
const level = (t: SheetTeam | null) =>
  t?.level ? `<span style="display:inline-block;border:1px solid #000;padding:0 3px;margin-right:5px;font-size:10px;font-weight:bold;${t.level === "COMP" ? "background:#000;color:#fff" : "background:#fff;color:#000"};-webkit-print-color-adjust:exact;print-color-adjust:exact">${t.level}</span>` : "";
const bare = (n: string) => n.replace(/^#\S+\s+/, "").trim().toLowerCase();
function teamBlock(side: string, t: SheetTeam | null, count: number, px: number, out: SheetSuspension[] = []) {
  const sitting = new Set(out.filter((x) => x.who === "player").map((x) => bare(x.name)));
  const font = px < 14 ? `;font-size:${Math.max(7, px - 3)}px;line-height:1` : "";
  const rows = Array.from({ length: count }, (_, i) => {
    const p = t?.players[i];
    return `<tr style="height:${px}px${font}"><td style="text-align:center;padding-top:0;padding-bottom:0">${esc(p?.jersey)}</td><td style="padding-top:0;padding-bottom:0">${esc(p?.name)}${p && sitting.has(bare(p.name)) ? " <b>⛔ SUSPENDED</b>" : ""}${p?.ineligible ? " <b>⛔ INELIGIBLE</b>" : ""}</td>${"<td></td>".repeat(5)}${"<td></td>".repeat(5)}<td></td></tr>`;
  }).join("");
  const no = ineligibleLine(t);
  return `<p style="margin:6px 0 2px;font-weight:bold;font-size:13px">${side}: ${level(t)}${esc(t?.name ?? "TBD")}${t?.coach ? ` <span class="small" style="font-weight:normal">· Coach ${esc(t.coach)}</span>` : ""}</p>${out.map((x) => `<p style="margin:0 0 2px;border:2px solid #000;padding:1px 4px;font-weight:bold">⛔ ${esc(x.line)}</p>`).join("")}${no ? `<p style="margin:0 0 2px;border:2px solid #000;padding:1px 4px;font-weight:bold">⛔ ${esc(no)}</p>` : ""}
<table class="small"><tr><th style="width:0.35in">#</th><th>Player</th><th colspan="5" style="width:1in">Fouls</th><th>1</th><th>2</th><th>3</th><th>4</th><th>OT</th><th style="width:0.45in">Pts</th></tr>${rows}</table>`;
}
function sheet(s: Scoresheet, n: number) {
  const lines = [["Referee", s.officials[0]], ["Referee", s.officials[1]], ["Scorekeeper", null], ["Timekeeper", null]] as const;
  return `<section class="page sheet small" style="break-inside:avoid"><div class="top" style="display:flex;justify-content:space-between;gap:12px"><div><div style="font-size:17px;font-weight:bold">Official Scoresheet</div><div>${esc(s.league)} · ${esc(s.division)}</div></div><div style="text-align:right"><b>${esc(longDate(s.date))} · ${clock(s.starts)}</b><div>${esc([s.gym, s.court, `Game ${n}`].filter(Boolean).join(" · "))}</div>${s.address ? `<div style="font-size:10px">${esc(s.address)}</div>` : ""}</div></div>
<table><tr><th>Score by period</th><th>1</th><th>2</th><th>3</th><th>4</th><th>OT</th><th>Final</th></tr>${([[s.home, "Home"], [s.away, "Away"]] as const).map(([t, f]) => `<tr style="height:20px"><td>${level(t)}${esc(t?.name ?? f)}</td>${"<td></td>".repeat(6)}</tr>`).join("")}</table>
<p>Winner: ______________________________ &nbsp; Final score: ______ to ______</p>
${(() => { const f = fitRows(s.home?.players.length ?? 0, s.away?.players.length ?? 0); const out = s.suspended ?? []; return teamBlock("Home", s.home, f.home, f.px, out.filter((x) => x.side === "home")) + teamBlock("Away", s.away, f.away, f.px, out.filter((x) => x.side === "away")); })()}
<table style="margin-top:8px;border:0">${[0, 2].map((i) => `<tr>${[lines[i], lines[i + 1]].map(([r, name]) => `<td style="border:0;padding:8px 4px 0">${r}: <b>${esc(name)}</b> ____________________</td>`).join("")}</tr>`).join("")}</table></section>`;
}
export function scoresheets(day: string, gyms: { gym: string; sheets: Scoresheet[] }[], now: Date): string {
  const all = gyms.flatMap((g) => g.sheets.map((s, i) => sheet(s, i + 1)));
  return page(`Scoresheets ${day}`, all.join("") || `<div class="page"><p>No games are placed for ${esc(longDate(day))} yet.</p></div>`, now);
}

// Every team playing that day, by division: its coaches and staff with their cells and emails.
export type Contact = { team: string; division: string; low: number; gender: string; people: { name: string; role: string; cell: string | null; email: string | null }[] };
export async function contacts(q: Pick<Pool, "query">, g: GameDay): Promise<Contact[]> {
  const ids = g.ours.map((x) => x.id);
  if (!ids.length) return [];
  const r = await q.query<{ team: string; team_id: string; division: string; low: number; gender: string; name: string | null; head: boolean; cell: string | null; email: string | null }>(
    `with t as (
       select distinct st.id, st.name, st.coach_id, d.gender || ' ' || d.grade_low::text as division, d.grade_low as low, d.gender
         from scenic_matchups m join scenic_teams st on st.id in (m.team_a, m.team_b)
         join scenic_registrations r on r.program_id = m.program_id and r.team_id = st.id
         join scenic_pools po on po.id = r.pool_id join scenic_grade_groups gg on gg.id = po.group_id join scenic_divisions d on d.id = gg.division_id
        where m.id = any($1::bigint[]))
     select t.name as team, t.id::text as team_id, t.division, t.low, t.gender, u.first_name || ' ' || u.last_name as name, u.coach_id = t.coach_id as head,
            u.cell, coalesce(u.verified_email, u.email) as email
       from t left join (${LEAGUE_STAFF_SQL}) x on x.team = t.id left join users u on u.coach_id = x.coach_id and u.active
      order by t.low, t.gender, lower(t.name), (u.coach_id = t.coach_id) desc nulls last, lower(u.last_name)`,
    [ids],
  );
  const div = new Map(g.ours.flatMap((x) => [[x.home, x.division], [x.away, x.division]] as const));
  const out = new Map<string, Contact>();
  for (const x of r.rows) {
    const c = out.get(x.team_id) ?? { team: x.team, division: div.get(x.team) ?? x.division, low: x.low, gender: x.gender, people: [] };
    if (x.name && !c.people.some((p) => p.name === x.name)) c.people.push({ name: x.name, role: x.head ? "Head coach" : "Staff", cell: x.cell, email: x.email });
    out.set(x.team_id, c);
  }
  return [...out.values()].sort((a, b) => a.low - b.low || RANK.indexOf(a.gender) - RANK.indexOf(b.gender) || a.team.localeCompare(b.team));
}
export function contactPage(g: GameDay, list: Contact[], now: Date): string {
  const divs = [...new Set(list.map((c) => c.division))];
  const blocks = divs
    .map(
      (d) =>
        `<section class="block"><h2>${esc(d)}</h2><table><tr><th style="width:2.4in">Team</th><th>Coach / staff</th><th style="width:1.2in">Cell</th><th>Email</th></tr>${list
          .filter((c) => c.division === d)
          .map((c) =>
            (c.people.length ? c.people : [{ name: "No coach on file", role: "", cell: null, email: null }])
              .map((p, i) => `<tr>${i === 0 ? `<td rowspan="${Math.max(1, c.people.length)}"><b>${esc(c.team)}</b></td>` : ""}<td>${esc(p.name)}${p.role ? ` <span class="small">(${esc(p.role)})</span>` : ""}</td><td>${esc(p.cell ? formatCell(p.cell) : "")}</td><td class="small">${esc(p.email)}</td></tr>`)
              .join(""),
          )
          .join("")}</table></section>`,
    )
    .join("");
  return page(`Coach contacts ${g.day}`, `<div class="page">${header(g, "Coach contacts, teams playing", g.ours.length)}${blocks || "<p>No teams.</p>"}<div class="foot">CourtCaptain backup · ${esc(stamp(now))} · Personal information: keep it private.</div></div>`, now);
}

// The packet for every Game Day in the next 7 days: four files each, and the email's text (the schedule by facility).
export async function buildPacket(q: Pool, viewer: SessionUser, now: Date) {
  const today = easternDate(now);
  const week = easternDate(new Date(now.getTime() + 7 * 86_400_000));
  const d = await orgGameDays(q, ORG, now);
  const days = (d?.days ?? []).filter((x) => x.day >= today && x.day <= week);
  const files: { filename: string; content: string; contentType: string }[] = [];
  const text: string[] = [];
  for (const g of days) {
    const sheets = (await Promise.all(g.gyms.map((gym) => gymScoresheets({ pool: q }, viewer, g.day, gym.key)))).flatMap((x) => (x ? [x] : []));
    const people = await contacts(q, g);
    const tag = g.day;
    files.push(
      { filename: `${tag} 1 Schedule by facility.html`, content: byFacility(g, now), contentType: "text/html" },
      { filename: `${tag} 2 Schedule by division.html`, content: byDivision(g, now), contentType: "text/html" },
      { filename: `${tag} 3 Scoresheets.html`, content: scoresheets(g.day, sheets, now), contentType: "text/html" },
      { filename: `${tag} 4 Coach contacts.html`, content: contactPage(g, people, now), contentType: "text/html" },
    );
    text.push(
      `${longDate(g.day).toUpperCase()}: ${g.atGyms.length} published games${g.waiting ? `, ${g.waiting} not published yet (not included)` : ""}`,
      ...[...new Set(g.atGyms.map((x) => x.gym ?? "Gym to be set"))].sort().flatMap((gym) => [
        "",
        gym,
        ...g.atGyms
          .filter((x) => (x.gym ?? "Gym to be set") === gym)
          .sort(byTime)
          .map((x) => `  ${clock(x.starts).padStart(8)}  ${x.court ?? ""}  ${x.home} vs ${x.away} (${x.group})`),
      ]),
      "",
    );
  }
  return { days: days.map((x) => x.day), files, text };
}

// Email the packet and record it (backup_packets): `how` is "nightly" or who tapped Send now. Never throws: a problem is
// recorded and returned.
export async function runPacket(deps: Deps, how: string): Promise<{ sent: string[]; days: string[]; problem: string | null }> {
  let r: { sent: string[]; days: string[] } = { sent: [], days: [] };
  let problem: string | null = null;
  try {
    r = await sendPacket(deps);
    if (!r.days.length) problem = "No Scenic City Game Day in the next 7 days: nothing to send.";
  } catch (e) {
    problem = `Not sent: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
    console.error("[backup packet]", e);
  }
  await deps.pool.query("insert into backup_packets (sent_at, how, days, sent_to, problem) values ($1, $2, $3::date[], $4, $5)", [
    deps.now(),
    how.slice(0, 100),
    r.days,
    r.sent,
    problem,
  ]);
  return { ...r, problem };
}

// The latest packets (the CourtCaptain page): newest first.
export async function recentPackets(q: Pick<Pool, "query">, n = 5) {
  const r = await q.query<{ sent_at: Date; how: string; days: string[]; sent_to: string[]; problem: string | null }>(
    "select sent_at, how, days::text[] as days, sent_to, problem from backup_packets order by sent_at desc, id desc limit $1",
    [n],
  );
  return r.rows;
}

// Email the packet to CourtCaptain's Owners (nothing when no Game Day is coming this week). Returns who got it.
export async function sendPacket(deps: Deps): Promise<{ sent: string[]; days: string[] }> {
  const owners = (
    await deps.pool.query<{ coach_id: string; first_name: string; last_name: string; email: string | null }>(
      `select u.coach_id, u.first_name, u.last_name, lower(coalesce(u.verified_email, u.email)) as email
         from platform_admins p join users u on u.coach_id = p.coach_id where p.role = 'Owner' and u.active order by u.coach_id`,
    )
  ).rows.filter((o) => o.email);
  if (!owners.length) return { sent: [], days: [] };
  const viewer = { coachId: owners[0].coach_id, firstName: owners[0].first_name, lastName: owners[0].last_name } as SessionUser;
  const now = deps.now();
  const p = await buildPacket(deps.pool, viewer, now);
  if (!p.days.length) return { sent: [], days: [] };
  const names = p.days.map((d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }));
  await deps.mail({
    to: owners[0].email!,
    cc: owners.slice(1).map((o) => o.email!),
    subject: `Game Day backup packet: ${names.join(", ")} (as of ${stamp(now)})`,
    text: [
      "If CourtCaptain is down on game day, run it on paper:",
      "Open the attached files on any phone or computer (they open in the browser, no login) and print them:",
      "1 Schedule by facility · 2 Schedule by division · 3 Scoresheets with rosters · 4 Coach contacts.",
      "A new packet comes every night at midnight, Sunday night through Friday night; the newest one is the most up to date.",
      "",
      ...p.text,
    ].join("\n"),
    attachments: p.files,
  });
  return { sent: owners.map((o) => o.email!), days: p.days };
}
