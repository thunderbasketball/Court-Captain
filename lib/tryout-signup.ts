// Tryout registration (SPEC.md section 14, Dec 18): a Season with Tryouts has a public form, one link per Season, to
// share on social media (`/tryouts/<program id>`). No login. A parent picks Boys or Girls and the grade; the form shows
// that grade's tryouts open for sign-up and signs the player up for one. Free: it puts them on that tryout's check-in
// list. The same player again (name + birthdate) changes their sign-up. The parent gets a confirmation email.
import type { Pool } from "pg";
import type { Mail } from "./email";
import { orgInfo } from "./org-registry";
import { withTx, type Queryable } from "./sql";
import { easternDate } from "./time";

export type TryoutChoice = {
  id: string;
  genders: string[];
  grades: string[];
  startsAt: string; // ISO
  location: string | null;
};
export type TryoutPage = {
  programId: string;
  programName: string;
  org: string;
  orgName: string;
  orgShort: string;
  logo: string | null;
  color: string;
  tryouts: TryoutChoice[]; // open for sign-up today, soonest first
};

const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const GRADES = ["K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
export const COACH_INTEREST = [
  { key: "none", label: "No" },
  { key: "head", label: "Yes, as a Head Coach" },
  { key: "assistant", label: "Yes, as an Assistant Coach" },
] as const;

// A Season with Tryouts and its tryouts open for sign-up (null: no such Season, or it has no Tryouts).
export async function tryoutPage(q: Pick<Queryable, "query">, programId: unknown, now: Date): Promise<TryoutPage | null> {
  if (!isId(programId)) return null;
  const p = await q.query<{ id: string; name: string; org: string }>(
    "select id::text, name, org from player_programs where id = $1 and kind = 'Season' and tryouts",
    [programId],
  );
  const prog = p.rows[0];
  if (!prog) return null;
  const o = await orgInfo(q, prog.org);
  if (!o) return null;
  const today = easternDate(now);
  const t = await q.query<TryoutChoice>(
    `select id::text, genders, grades, starts_at as "startsAt", location from events
      where program_id = $1 and kind = 'Tryouts' and starts_at > $2
        and (signup_opens is null or signup_opens <= $3::date) and (signup_closes is null or signup_closes >= $3::date)
      order by starts_at, id`,
    [prog.id, now, today],
  );
  return {
    programId: prog.id,
    programName: prog.name,
    org: o.slug,
    orgName: o.name,
    orgShort: o.short,
    logo: o.bigLogo ?? o.logo,
    color: o.color,
    tryouts: t.rows.map((r) => ({ ...r, startsAt: new Date(r.startsAt).toISOString() })),
  };
}

export type TryoutSignupInput = {
  programId: unknown;
  eventId: unknown;
  firstName: unknown;
  lastName: unknown;
  gender: unknown;
  grade: unknown;
  birthdate: unknown;
  school: unknown;
  parentName: unknown;
  parentCell: unknown;
  parentEmail: unknown;
  medical: unknown;
  coachInterest: unknown;
};
type Result = { ok: true; changed: boolean; when: string; where: string | null } | { ok: false; message: string };

// Names and school: letters, numbers, spaces and . ' - , & ( ), starting with a letter or number (never a formula).
const clean = (v: unknown, max: number) => {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t.length <= max && /^[\p{L}0-9][\p{L}0-9 .'\-,&()]*$/u.test(t) ? t : null;
};
const gradeSort = (g: string) => (g === "K" ? 0 : Number(g));
export const tryoutWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });

// `send`: the confirmation email (the app passes lib/email's sendMail; tests leave it out).
export async function signUpForTryout(
  deps: { pool: Pool; now: () => Date; send?: (m: Mail) => Promise<void> },
  input: TryoutSignupInput,
): Promise<Result> {
  const page = await tryoutPage(deps.pool, input.programId, deps.now());
  if (!page) return { ok: false, message: "This tryout registration isn't open." };
  const gender = input.gender === "Boys" || input.gender === "Girls" ? input.gender : null;
  const grade = typeof input.grade === "string" && GRADES.includes(input.grade) ? input.grade : null;
  if (!gender || !grade) return { ok: false, message: "Pick Boys or Girls and the grade." };
  const tryout = page.tryouts.find((t) => t.id === input.eventId);
  if (!tryout || !tryout.genders.includes(gender) || !tryout.grades.includes(grade))
    return { ok: false, message: "Pick a tryout for that grade." };
  const first = clean(input.firstName, 40);
  const last = clean(input.lastName, 40);
  if (!first || !last) return { ok: false, message: "Enter the player's first and last name (letters only)." };
  const birth = typeof input.birthdate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.birthdate) ? input.birthdate : null;
  const age = birth ? (Date.parse(easternDate(deps.now())) - Date.parse(birth)) / (365.25 * 86400_000) : NaN;
  if (!birth || !(age >= 3 && age <= 20)) return { ok: false, message: "Check the player's birthdate." };
  const school = clean(input.school, 80);
  if (!school) return { ok: false, message: "Enter the player's school." };
  const parent = clean(input.parentName, 80);
  if (!parent) return { ok: false, message: "Enter the parent's name." };
  const cell = typeof input.parentCell === "string" ? input.parentCell.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "") : "";
  if (!/^\d{10}$/.test(cell)) return { ok: false, message: "Enter the parent's 10-digit cell number." };
  const email = typeof input.parentEmail === "string" ? input.parentEmail.trim().toLowerCase() : "";
  if (email.length > 120 || !/^[^\s@=+\-][^\s@]*@[^\s@]+\.[a-z]{2,}$/.test(email)) return { ok: false, message: "Enter the parent's email." };
  const medicalRaw = typeof input.medical === "string" ? input.medical.trim() : "";
  if (medicalRaw.length > 400) return { ok: false, message: "Keep medical notes under 400 characters." };
  const medical = medicalRaw ? (/^[=+\-@]/.test(medicalRaw) ? `'${medicalRaw}` : medicalRaw) : null; // never a formula
  const interest = COACH_INTEREST.find((c) => c.key === input.coachInterest)?.key ?? null;
  if (!interest) return { ok: false, message: "Tell us if you'd like to coach." };

  const r = await withTx(deps.pool, async (q) => {
    await q.query("select pg_advisory_xact_lock(hashtext('tryout-signup:' || $1 || ':' || $2))", [page.programId, cell]);
    const recent = await q.query<{ n: number }>(
      "select count(*)::int as n from tryout_signups where parent_cell = $1 and created_at > $2::timestamptz - interval '1 hour'",
      [cell, deps.now()],
    );
    if (recent.rows[0].n >= 8) return { ok: false as const, message: "Too many sign-ups from this number. Please try again later." };
    const was = await q.query<{ id: string; event: string | null }>(
      `select id::text, event_id::text as event from tryout_signups
        where program_id = $1 and lower(first_name) = lower($2) and lower(last_name) = lower($3) and birthdate = $4::date for update`,
      [page.programId, first, last, birth],
    );
    let id = was.rows[0]?.id;
    const values = [tryout.id, gender, grade, school, parent, cell, email, medical, interest, deps.now()];
    if (id) {
      await q.query(
        `update tryout_signups set event_id = $2, gender = $3, grade = $4, school = $5, parent_name = $6, parent_cell = $7,
                parent_email = $8, medical = $9, coach_interest = $10, updated_at = $11, first_name = $12, last_name = $13 where id = $1`,
        [id, ...values, first, last],
      );
      if (was.rows[0].event) await q.query("delete from event_attendees where event_id = $1 and registrant_id = $2", [was.rows[0].event, `tryout-${id}`]);
    } else {
      id = (
        await q.query<{ id: string }>(
          `insert into tryout_signups (program_id, event_id, gender, grade, school, parent_name, parent_cell, parent_email, medical,
                                       coach_interest, created_at, first_name, last_name, birthdate)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id::text`,
          [page.programId, ...values, first, last, birth],
        )
      ).rows[0].id;
    }
    await q.query(
      `insert into event_attendees (event_id, registrant_id, first_name, last_name, gender, grade, grade_sort)
       values ($1, $2, $3, $4, $5, $6, $7) on conflict (event_id, registrant_id) do update
         set first_name = excluded.first_name, last_name = excluded.last_name, grade = excluded.grade, grade_sort = excluded.grade_sort`,
      [tryout.id, `tryout-${id}`, first, last, gender, grade, gradeSort(grade)],
    );
    return { ok: true as const, changed: !!was.rows[0] };
  });
  if (!r.ok) return r;
  const when = tryoutWhen(tryout.startsAt);
  const gradeWords = grade === "K" ? "Kindergarten" : `${grade}${grade === "1" ? "st" : grade === "2" ? "nd" : grade === "3" ? "rd" : "th"} grade`;
  try {
    await deps.send?.({
      to: email,
      subject: `${page.orgShort} tryout: ${first} ${last}, ${when}`,
      text: [
        `Hi ${parent},`,
        "",
        `${first} ${last} (${gender}, ${gradeWords}) is ${r.changed ? "now" : ""} registered for ${page.orgName}'s ${page.programName} tryouts:`.replace("  ", " "),
        "",
        `${when}${tryout.location ? ` at ${tryout.location}` : ""}`,
        "",
        "Please arrive 15 minutes early to check in. Tryouts are free.",
        "",
        `${page.orgName}`,
      ].join("\n"),
    });
  } catch (e) {
    console.error("Tryout confirmation email failed:", e);
  }
  return { ok: true, changed: r.changed, when, where: tryout.location };
}

// A Season's tryout sign-ups, for its Directors (who may is checked by the caller), newest first.
export type TryoutSignup = {
  id: string;
  name: string;
  gender: string;
  grade: string;
  birthdate: string;
  school: string;
  parent: string;
  cell: string;
  email: string;
  medical: string | null;
  coach: "none" | "head" | "assistant";
  tryout: string | null; // ISO start of the tryout picked
  location: string | null;
  at: string;
};
export async function tryoutSignups(q: Pick<Queryable, "query">, programId: string): Promise<TryoutSignup[]> {
  const r = await q.query<TryoutSignup>(
    `select s.id::text, s.first_name || ' ' || s.last_name as name, s.gender, s.grade, to_char(s.birthdate, 'YYYY-MM-DD') as birthdate,
            s.school, s.parent_name as parent, s.parent_cell as cell, s.parent_email as email, s.medical, s.coach_interest as coach,
            e.starts_at as tryout, e.location, coalesce(s.updated_at, s.created_at) as at
       from tryout_signups s left join events e on e.id = s.event_id
      where s.program_id = $1
      order by coalesce(s.updated_at, s.created_at) desc, s.id desc`,
    [programId],
  );
  return r.rows.map((x) => ({ ...x, tryout: x.tryout ? new Date(x.tryout).toISOString() : null, at: new Date(x.at).toISOString() }));
}
