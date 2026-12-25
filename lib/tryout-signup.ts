// Tryout registration (SPEC.md section 14, Dec 18): a Season with Tryouts has a public form, one link per Season, to
// share on social media (`/tryouts/<program id>`). No login. A parent picks Boys or Girls and the grade; the form shows
// that grade's tryouts open for sign-up and signs the player up for one. Free: it puts them on that tryout's check-in
// list. The same player again (name + birthdate) changes their sign-up. The parent gets a confirmation email.
import type { Pool } from "pg";
import type { Mail } from "./email";
import { orgInfo } from "./org-registry";
import { withTx, type Queryable } from "./sql";
import { easternDate } from "./time";
import { PARENT_ROLES, WAIVERS } from "./waivers";
export { PARENT_ROLES };

export type TryoutChoice = {
  id: string;
  genders: string[];
  grades: string[];
  startsAt: string; // ISO
  location: string | null;
};
// A Season level a player can be interested in (Earl, Dec 25): its commitment, fee and grades, for the tryout form.
export type TryoutLevel = { name: string; commitment: string | null; feeCents: number | null; payments: number; boysGrades: string[]; girlsGrades: string[] };
export type TryoutPage = {
  programId: string;
  programName: string;
  org: string;
  orgName: string;
  orgShort: string;
  logo: string | null;
  color: string;
  tryouts: TryoutChoice[]; // open for sign-up today, soonest first
  levels: TryoutLevel[]; // its team levels, in order
};

// A tracked link's source (lib/tryout-marketing): a short word, e.g. grok, facebook, church-flyer.
export const SOURCE_RE = /^[a-z0-9-]{1,24}$/;
export const cleanSource = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  return SOURCE_RE.test(s) ? s : null;
};

const isId = (v: unknown): v is string =>
  typeof v === "string" && /^\d{1,18}$/.test(v);
const GRADES = [
  "K",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
];
export const COACH_INTEREST = [
  { key: "none", label: "No" },
  { key: "head", label: "Yes, as a Head Coach" },
  { key: "assistant", label: "Yes, as an Assistant Coach" },
] as const;

export async function seasonLevels(q: Pick<Queryable, "query">, programId: string): Promise<TryoutLevel[]> {
  const r = await q.query<TryoutLevel>(
    `select coalesce(name, 'Fee ' || position) as name, commitment, fee_cents as "feeCents", payments,
            boys_grades as "boysGrades", girls_grades as "girlsGrades"
       from program_fee_levels where program_id = $1 order by position`,
    [programId],
  );
  return r.rows;
}
// The levels a player of this gender and grade can be on.
export const levelsFor = (levels: TryoutLevel[], gender: string, grade: string) =>
  levels.filter((l) => (gender === "Girls" ? l.girlsGrades : l.boysGrades).includes(grade));

// A Season with Tryouts and its tryouts open for sign-up (null: no such Season, or it has no Tryouts).
export async function tryoutPage(
  q: Pick<Queryable, "query">,
  programId: unknown,
  now: Date,
): Promise<TryoutPage | null> {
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
  const levels = await seasonLevels(q, prog.id);
  return {
    levels,
    programId: prog.id,
    programName: prog.name,
    org: o.slug,
    orgName: o.name,
    orgShort: o.short,
    logo: o.bigLogo ?? o.logo,
    color: o.color,
    tryouts: t.rows.map((r) => ({
      ...r,
      startsAt: new Date(r.startsAt).toISOString(),
    })),
  };
}

export type TryoutSignupInput = {
  programId: unknown;
  eventId?: unknown; // no longer used: a player is signed up for every tryout of their grade (Dec 21)
  firstName: unknown;
  lastName: unknown;
  gender: unknown;
  grade: unknown;
  birthdate: unknown;
  school: unknown;
  parentFirst: unknown;
  parentLast: unknown;
  parentRole: unknown; // PARENT_ROLES
  parentCell: unknown;
  parentEmail: unknown;
  medical: unknown;
  coachInterest: unknown;
  interestedLevels?: unknown; // the team levels they'd like (names); left out: kept (callers without the question)
  source?: unknown; // a tracked link's source (lib/tryout-marketing), kept on a new sign-up only
  parent2Cell?: unknown; // optional 2nd parent: only their cell (they verify their email and sign their own waivers at login)
  street: unknown; // the player's address
  city: unknown;
  state: unknown;
  zip: unknown;
  waivers?: unknown; // the waiver keys checked (lib/waivers.ts): every player waiver and the signing parent's own
  signature?: unknown; // the parent's full name, typed to sign them
  playerSignature?: unknown; // the player's own typed name, for the waivers they agree to themselves (Player Expectations)
};
type Result =
  | {
      ok: true;
      changed: boolean;
      dates: { when: string; where: string | null }[];
    } // every tryout they're on
  | { ok: false; message: string };

// Names and school: letters, numbers, spaces and . ' - , & ( ), starting with a letter or number (never a formula).
const clean = (v: unknown, max: number) => {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t.length <= max && /^[\p{L}0-9][\p{L}0-9 .'\-,&()]*$/u.test(t)
    ? t
    : null;
};
const gradeSort = (g: string) => (g === "K" ? 0 : Number(g));
export const tryoutWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

// `send`: the confirmation email (the app passes lib/email's sendMail; tests leave it out).
export async function signUpForTryout(
  deps: { pool: Pool; now: () => Date; send?: (m: Mail) => Promise<void> },
  input: TryoutSignupInput,
  // From a family account (lib/family-players): the family player, and whether the parent's email is verified.
  family?: { playerId: string; emailVerified: boolean },
): Promise<Result> {
  const page = await tryoutPage(deps.pool, input.programId, deps.now());
  if (!page)
    return { ok: false, message: "This tryout registration isn't open." };
  const gender =
    input.gender === "Boys" || input.gender === "Girls" ? input.gender : null;
  const grade =
    typeof input.grade === "string" && GRADES.includes(input.grade)
      ? input.grade
      : null;
  if (!gender || !grade)
    return { ok: false, message: "Pick Boys or Girls and the grade." };
  // Every tryout for that grade (Earl, Dec 21: players attend all of them), soonest first.
  const mine = page.tryouts.filter(
    (t) => t.genders.includes(gender) && t.grades.includes(grade),
  );
  if (!mine.length)
    return { ok: false, message: "No tryouts are open for that grade." };
  const tryout = mine[0];
  const first = clean(input.firstName, 40);
  const last = clean(input.lastName, 40);
  if (!first || !last)
    return {
      ok: false,
      message: "Enter the player's first and last name (letters only).",
    };
  const birth =
    typeof input.birthdate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(input.birthdate)
      ? input.birthdate
      : null;
  const age = birth
    ? (Date.parse(easternDate(deps.now())) - Date.parse(birth)) /
      (365.25 * 86400_000)
    : NaN;
  if (!birth || !(age >= 3 && age <= 20))
    return { ok: false, message: "Check the player's birthdate." };
  const school = clean(input.school, 80);
  if (!school) return { ok: false, message: "Enter the player's school." };
  const pFirst = clean(input.parentFirst, 40);
  const pLast = clean(input.parentLast, 40);
  if (!pFirst || !pLast)
    return { ok: false, message: "Enter the parent's first and last name." };
  const parent = `${pFirst} ${pLast}`;
  const role = PARENT_ROLES.find((r) => r === input.parentRole) ?? null;
  if (!role)
    return {
      ok: false,
      message: "Pick your relationship to the player (Father, Mother, Step-Father, Step-Mother or Guardian).",
    };
  const street =
    typeof input.street === "string" ? input.street.trim().replace(/\s+/g, " ") : "";
  if (!(street.length >= 3 && street.length <= 100 && /^[\p{L}0-9][\p{L}0-9 .'\-,#/&()]*$/u.test(street)))
    return { ok: false, message: "Enter the player's street address." };
  const city = clean(input.city, 60);
  if (!city || city.length < 2) return { ok: false, message: "Enter the player's city." };
  const state = typeof input.state === "string" ? input.state.trim().toUpperCase() : "";
  if (!/^[A-Z]{2}$/.test(state)) return { ok: false, message: "Enter the state as 2 letters (like TN)." };
  const zip = typeof input.zip === "string" ? input.zip.trim() : "";
  if (!/^\d{5}(-\d{4})?$/.test(zip)) return { ok: false, message: "Enter the 5-digit ZIP code." };
  const cell =
    typeof input.parentCell === "string"
      ? input.parentCell.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")
      : "";
  if (!/^\d{10}$/.test(cell))
    return { ok: false, message: "Enter the parent's 10-digit cell number." };
  const email =
    typeof input.parentEmail === "string"
      ? input.parentEmail.trim().toLowerCase()
      : "";
  if (
    email.length > 120 ||
    !/^[^\s@=+\-][^\s@]*@[^\s@]+\.[a-z]{2,}$/.test(email)
  )
    return { ok: false, message: "Enter the parent's email." };
  const medicalRaw =
    typeof input.medical === "string" ? input.medical.trim() : "";
  if (medicalRaw.length > 400)
    return { ok: false, message: "Keep medical notes under 400 characters." };
  const medical = medicalRaw
    ? /^[=+\-@]/.test(medicalRaw)
      ? `'${medicalRaw}`
      : medicalRaw
    : null; // never a formula
  const interest =
    COACH_INTEREST.find((c) => c.key === input.coachInterest)?.key ?? null;
  if (!interest)
    return { ok: false, message: "Tell us if you'd like to coach." };
  // The teams they're interested in (Earl, Dec 25): at least one of the levels this player can be on, when given.
  let interested: string[] | null = null;
  if (input.interestedLevels !== undefined) {
    const offered = levelsFor(await seasonLevels(deps.pool, page.programId), gender, grade).map((l) => l.name);
    const picked = Array.isArray(input.interestedLevels) ? input.interestedLevels.filter((x): x is string => typeof x === "string") : [];
    interested = offered.filter((n) => picked.includes(n));
    if (offered.length && !interested.length) return { ok: false, message: "Pick the teams your player is interested in." };
  }
  const p2cell =
    typeof input.parent2Cell === "string"
      ? input.parent2Cell.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")
      : "";
  if (p2cell && !/^\d{10}$/.test(p2cell))
    return { ok: false, message: "Enter the 2nd parent's 10-digit cell (or leave it blank)." };
  if (p2cell && p2cell === cell)
    return {
      ok: false,
      message: "The 2nd parent's cell is the same as yours.",
    };
  const checked = Array.isArray(input.waivers) ? input.waivers : [];
  const missing = WAIVERS.filter((w) => !checked.includes(w.key));
  if (missing.length)
    return {
      ok: false,
      message: `Agree to the ${missing.map((w) => w.title).join(", ")} to register.`,
    };
  const signature = clean(input.signature, 80);
  if (!signature || signature.length < 2)
    return { ok: false, message: "Type your full name to sign the waivers." };
  const playerSign = WAIVERS.some((w) => w.player)
    ? clean(input.playerSignature, 80)
    : null;
  if (WAIVERS.some((w) => w.player) && (!playerSign || playerSign.length < 2))
    return {
      ok: false,
      message:
        "The player types their name to agree to the Player Expectations.",
    };

  const r = await withTx(deps.pool, async (q) => {
    await q.query(
      "select pg_advisory_xact_lock(hashtext('tryout-signup:' || $1 || ':' || $2))",
      [page.programId, cell],
    );
    const recent = await q.query<{ n: number }>(
      "select count(*)::int as n from tryout_signups where parent_cell = $1 and created_at > $2::timestamptz - interval '1 hour'",
      [cell, deps.now()],
    );
    if (recent.rows[0].n >= 8)
      return {
        ok: false as const,
        message: "Too many sign-ups from this number. Please try again later.",
      };
    const was = await q.query<{ id: string; event: string | null }>(
      `select id::text, event_id::text as event from tryout_signups
        where program_id = $1 and lower(first_name) = lower($2) and lower(last_name) = lower($3) and birthdate = $4::date for update`,
      [page.programId, first, last, birth],
    );
    let id = was.rows[0]?.id;
    const values = [
      tryout.id,
      gender,
      grade,
      school,
      parent,
      cell,
      email,
      medical,
      interest,
      deps.now(),
    ];
    const second = [null, p2cell || null, null];
    const details = [pFirst, pLast, role, street, city, state, zip, family?.emailVerified ? deps.now() : null, family?.playerId ?? null];
    if (id) {
      await q.query(
        `update tryout_signups set event_id = $2, gender = $3, grade = $4, school = $5, parent_name = $6, parent_cell = $7,
                parent_email = $8, medical = $9, coach_interest = $10, updated_at = $11, first_name = $12, last_name = $13,
                parent2_name = $14, parent2_cell = $15, parent2_email = $16, parent_first = $17, parent_last = $18,
                parent_role = $19, street = $20, city = $21, state = $22, zip = $23, email_verified_at = $24,
                family_player_id = coalesce($25, family_player_id), withdrawn_at = null, withdrawn_by = null where id = $1`,
        [id, ...values, first, last, ...second, ...details],
      );
      if (was.rows[0].event)
        // Off any tryout that isn't theirs now (another grade's).
        await q.query(
          "delete from event_attendees where registrant_id = $1 and not (event_id::text = any($2::text[]))",
          [`tryout-${id}`, mine.map((t) => t.id)],
        );
    } else {
      id = (
        await q.query<{ id: string }>(
          `insert into tryout_signups (program_id, event_id, gender, grade, school, parent_name, parent_cell, parent_email, medical,
                                       coach_interest, created_at, first_name, last_name, birthdate, parent2_name, parent2_cell, parent2_email,
                                       parent_first, parent_last, parent_role, street, city, state, zip, email_verified_at, family_player_id, source)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
                   $18, $19, $20, $21, $22, $23, $24, $25, $26, $27) returning id::text`,
          [page.programId, ...values, first, last, birth, ...second, ...details, cleanSource(input.source)],
        )
      ).rows[0].id;
    }
    if (interested) await q.query("update tryout_signups set interested_levels = $2 where id = $1", [id, interested]);
    // The waivers, as signed (a new row only for words not signed before for this player).
    for (const w of WAIVERS)
      await q.query(
        `insert into tryout_waivers (signup_id, kind, waiver, version, signer_cell, signed_name, signed_at, player_name)
         values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (signup_id, waiver, version, signer_cell) do nothing`,
        [
          id,
          w.kind,
          w.key,
          w.version,
          cell,
          signature,
          deps.now(),
          w.player ? playerSign : null,
        ],
      );
    for (const t of mine)
      await q.query(
        `insert into event_attendees (event_id, registrant_id, first_name, last_name, gender, grade, grade_sort)
         values ($1, $2, $3, $4, $5, $6, $7) on conflict (event_id, registrant_id) do update
           set first_name = excluded.first_name, last_name = excluded.last_name, grade = excluded.grade, grade_sort = excluded.grade_sort`,
        [t.id, `tryout-${id}`, first, last, gender, grade, gradeSort(grade)],
      );
    return { ok: true as const, changed: !!was.rows[0] };
  });
  if (!r.ok) return r;
  const dates = mine.map((t) => ({
    when: tryoutWhen(t.startsAt),
    where: t.location,
  }));
  const lines = dates.map((d) => `${d.when}${d.where ? ` at ${d.where}` : ""}`);
  const when = dates[0].when;
  const gradeWords =
    grade === "K"
      ? "Kindergarten"
      : `${grade}${grade === "1" ? "st" : grade === "2" ? "nd" : grade === "3" ? "rd" : "th"} grade`;
  try {
    await deps.send?.({
      to: email,
      subject: `${page.orgShort} tryout: ${first} ${last}, ${when}`,
      text: [
        `Hi ${parent},`,
        "",
        `${first} ${last} (${gender}, ${gradeWords}) is ${r.changed ? "now" : ""} registered for ${page.orgName}'s ${page.programName} tryouts:`.replace(
          "  ",
          " ",
        ),
        "",
        ...lines,
        "",
        `Please attend ${lines.length > 1 ? `all ${lines.length} tryouts` : "the tryout"} and arrive 15 minutes early to check in. Tryouts are free.`,
        "",
        `Signed by ${signature}: ${WAIVERS.map((w) => w.title).join(", ")}.`,
        ...(p2cell
          ? [
              `Your 2nd parent (${p2cell.replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3")}) logs in to ${page.orgShort} on CourtCaptain with that cell to verify their email and sign their own parent waivers.`,
            ]
          : []),
        `Log in to ${page.orgShort} on CourtCaptain with your cell (${cell.replace(/(\d{3})(\d{3})(\d{4})/, "($1) $2-$3")}) to see your player.`,
        "",
        `${page.orgName}`,
      ].join("\n"),
    });
  } catch (e) {
    console.error("Tryout confirmation email failed:", e);
  }
  return { ok: true, changed: r.changed, dates };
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
  role: string | null; // the parent's relationship (Father, Mother, …)
  address: string | null; // the player's
  parent2: string | null; // the 2nd parent's cell
  medical: string | null;
  coach: "none" | "head" | "assistant";
  interested: string[] | null; // the team levels they're interested in (Dec 25)
  tryout: string | null; // ISO start of the tryout picked
  location: string | null;
  at: string;
  withdrawn: string | null; // ISO, when withdrawn (Dec 25)
  withdrawnBy: string | null; // who (their name)
};
export async function tryoutSignups(
  q: Pick<Queryable, "query">,
  programId: string,
): Promise<TryoutSignup[]> {
  const r = await q.query<TryoutSignup>(
    `select s.id::text, s.first_name || ' ' || s.last_name as name, s.gender, s.grade, to_char(s.birthdate, 'YYYY-MM-DD') as birthdate,
            s.school, s.parent_name as parent, s.parent_cell as cell, s.parent_email as email, s.parent_role as role,
            case when s.street is not null then s.street || ', ' || s.city || ', ' || s.state || ' ' || s.zip end as address,
            s.parent2_cell as parent2, s.medical, s.coach_interest as coach, s.interested_levels as interested,
            e.starts_at as tryout, e.location, coalesce(s.updated_at, s.created_at) as at,
            s.withdrawn_at as withdrawn, nullif(trim(coalesce(w.first_name, '') || ' ' || coalesce(w.last_name, '')), '') as "withdrawnBy"
       from tryout_signups s left join events e on e.id = s.event_id left join users w on w.coach_id = s.withdrawn_by
      where s.program_id = $1
      order by s.withdrawn_at is not null, coalesce(s.updated_at, s.created_at) desc, s.id desc`,
    [programId],
  );
  return r.rows.map((x) => ({
    ...x,
    tryout: x.tryout ? new Date(x.tryout).toISOString() : null,
    at: new Date(x.at).toISOString(),
    withdrawn: x.withdrawn ? new Date(x.withdrawn).toISOString() : null,
  }));
}
