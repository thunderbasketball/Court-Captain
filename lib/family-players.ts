// Family accounts (Earl, Dec 21: Spring registration). A logged-in parent sees their players: the ones they (or another
// parent on them) added, and their Winter 26/27 players (registrations with their cell), which become family players the first
// time they're saved or registered. They add players, edit them, and register them for a Season's tryouts (waivers,
// signatures, the 2nd parent's cell), all checked here. Everything is by the parent's own login: never someone else's player.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { normalizeCell } from "./phone";
import { withTx, type Queryable } from "./sql";
import { easternDate } from "./time";
import { signUpForTryout, tryoutPage } from "./tryout-signup";
import { tryoutStanding } from "./tryout-withdraw";
import { PARENT_ROLES, WAIVERS } from "./waivers";

export type FamilyPlayer = {
  id: string; // a family player's id, or "reg-<registration id>" for a Winter 26/27 player not saved here yet
  fromWinter: boolean;
  first: string;
  last: string;
  birthdate: string; // YYYY-MM-DD
  gender: "Boys" | "Girls";
  grade: string;
  school: string | null;
  street: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  medical: string | null;
  role: string | null; // this parent's relationship
  otherParents: string[]; // other parents' cells on the player
  parents: { cell: string; role: string | null; name: string | null }[]; // the other parents, with their login's name
  // registered for this Season's tryouts; `team`: on a team through them (Ask to leave, not Withdraw); `offer`: an open offer
  // `signed`: what this parent already agreed to and signed (current waiver words), and their coaching answer, so updating
  // the registration starts from it instead of signing again.
  tryout: {
    grade: string;
    dates: string[];
    team?: { id: string; name: string; asked: boolean } | null;
    offer?: boolean;
    coach?: string | null;
    interested?: string[] | null; // the team levels they picked
    signed?: { waivers: string[]; name: string | null; player: string | null; at: string | null };
  } | null;
};
export type Parent = { coachId: string; first: string; last: string; cell: string; email: string | null; verified: boolean };

type Deps = { pool: Pool; now: () => Date; send?: (m: Mail) => Promise<void> };
const GRADES = ["K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
const NAME = /^[\p{L}0-9][\p{L}0-9 .'\-,&()]*$/u;
const text = (v: unknown, max: number, min = 1) => {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t.length >= min && t.length <= max && NAME.test(t) ? t : null;
};
const VIEW_ONLY = "You're viewing the app as someone else, so nothing can be changed.";

// The logged-in parent (from their user record, never the browser).
export async function parentOf(q: Pick<Queryable, "query">, viewer: SessionUser): Promise<Parent | null> {
  const r = await q.query<{ first_name: string; last_name: string; cell: string | null; email: string | null; verified_email: string | null }>(
    "select first_name, last_name, cell, email, verified_email from users where coach_id = $1",
    [viewer.coachId],
  );
  const u = r.rows[0];
  if (!u?.cell) return null;
  return {
    coachId: viewer.coachId,
    first: u.first_name,
    last: u.last_name,
    cell: u.cell,
    email: u.verified_email ?? u.email,
    verified: !!u.verified_email && (!u.email || u.verified_email.toLowerCase() === u.email.toLowerCase()),
  };
}

// What a parent signed on a sign-up: only waivers whose words haven't changed since (a new version is signed again);
// the newest names they typed.
function signedOf(rows: { waiver: string; version: string; name: string; player: string | null; at: string }[]) {
  const now = rows.filter((r) => WAIVERS.some((w) => w.key === r.waiver && w.version === r.version));
  const last = now[now.length - 1];
  return {
    waivers: [...new Set(now.map((r) => r.waiver))],
    name: last?.name ?? null,
    player: [...now].reverse().find((r) => r.player)?.player ?? null,
    at: last ? new Date(last.at).toISOString() : null,
  };
}

// The parent's players in an organization, oldest first; `programId`: whether each is registered for its tryouts.
export async function familyPlayers(q: Pick<Queryable, "query">, org: string, cell: string, programId: string | null): Promise<FamilyPlayer[]> {
  const mine = await q.query<{
    id: string;
    registration_id: string | null;
    first_name: string;
    last_name: string;
    birthdate: string;
    gender: "Boys" | "Girls";
    grade: string;
    school: string | null;
    street: string | null;
    city: string | null;
    state: string | null;
    zip: string | null;
    medical: string | null;
    role: string | null;
    others: string[];
    parents: { cell: string; role: string | null; name: string | null }[];
  }>(
    `select p.id::text, p.registration_id, p.first_name, p.last_name, to_char(p.birthdate, 'YYYY-MM-DD') as birthdate, p.gender, p.grade,
            p.school, p.street, p.city, p.state, p.zip, p.medical, g.role,
            coalesce((select array_agg(o.cell order by o.added_at) from family_guardians o where o.player_id = p.id and o.cell <> $2), '{}') as others,
            coalesce((select json_agg(json_build_object('cell', o.cell, 'role', o.role,
                                        'name', (select u.first_name || ' ' || u.last_name from users u where u.cell = o.cell limit 1)) order by o.added_at)
                        from family_guardians o where o.player_id = p.id and o.cell <> $2), '[]') as parents
       from family_players p join family_guardians g on g.player_id = p.id and g.cell = $2
      where p.org = $1
      order by p.birthdate, p.id`,
    [org, cell],
  );
  // TeamSnap players with this cell (Thunder's registrations), not saved here yet; one per player (their newest).
  const saved = new Set(mine.rows.map((p) => `${p.first_name.toLowerCase()}|${p.last_name.toLowerCase()}|${p.birthdate}`));
  const regs =
    org === "thunder"
      ? await q.query<{
          registration_id: string;
          first_name: string;
          last_name: string;
          birthdate: string;
          gender: string;
          grade: string | null;
          street: string | null;
          city: string | null;
          state: string | null;
          zip: string | null;
          other: string | null;
        }>(
          `select distinct on (lower(first_name), lower(last_name), birthdate)
                  registration_id, first_name, last_name, to_char(birthdate, 'YYYY-MM-DD') as birthdate, gender, grade,
                  address as street, city, state, zip, case when parent1_cell = $1 then parent2_cell else parent1_cell end as other
             from registrations
            where (parent1_cell = $1 or parent2_cell = $1) and birthdate is not null and gender in ('Boys', 'Girls')
            order by lower(first_name), lower(last_name), birthdate, coalesce(registered_at, added_at) desc nulls last`,
          [cell],
        )
      : { rows: [] };
  const fromTs: FamilyPlayer[] = regs.rows
    .filter((r) => !saved.has(`${r.first_name.toLowerCase()}|${r.last_name.toLowerCase()}|${r.birthdate}`))
    .map((r) => ({
      id: `reg-${r.registration_id}`,
      fromWinter: true,
      first: r.first_name,
      last: r.last_name,
      birthdate: r.birthdate,
      gender: r.gender as "Boys" | "Girls",
      grade: r.grade && GRADES.includes(r.grade) ? r.grade : "",
      school: null,
      street: r.street,
      city: r.city,
      state: r.state && /^[A-Za-z]{2}$/.test(r.state) ? r.state.toUpperCase() : null,
      zip: r.zip,
      medical: null,
      role: null,
      otherParents: r.other && /^\d{10}$/.test(r.other) ? [r.other] : [],
      parents: r.other && /^\d{10}$/.test(r.other) ? [{ cell: r.other, role: null, name: null }] : [],
      tryout: null,
    }));
  const tryouts = programId
    ? await q.query<{ pid: string; grade: string; dates: string[]; coach: string | null; interested: string[] | null; signed: { waiver: string; version: string; name: string; player: string | null; at: string }[] }>(
        `select s.family_player_id::text as pid, s.grade, s.coach_interest as coach, s.interested_levels as interested,
                coalesce((select json_agg(json_build_object('waiver', w.waiver, 'version', w.version, 'name', w.signed_name, 'player', w.player_name,
                                                            'at', w.signed_at) order by w.signed_at)
                            from tryout_waivers w where w.signup_id = s.id and w.signer_cell = $2), '[]') as signed,
                coalesce(array_agg(e.starts_at::text order by e.starts_at) filter (where e.id is not null), '{}') as dates
           from tryout_signups s
           left join event_attendees a on a.registrant_id = 'tryout-' || s.id
           left join events e on e.id = a.event_id
          where s.program_id = $1 and s.family_player_id is not null and s.withdrawn_at is null
          group by s.id`,
        [programId, cell],
      )
    : { rows: [] };
  const standing = programId ? await tryoutStanding(q, programId, tryouts.rows.map((t) => t.pid)) : new Map();
  const signed = new Map(
    tryouts.rows.map((t) => [
      t.pid,
      {
        grade: t.grade,
        dates: t.dates.map((d) => new Date(d).toISOString()),
        team: standing.get(t.pid)?.team ?? null,
        offer: standing.get(t.pid)?.offer ?? false,
        coach: t.coach,
        interested: t.interested,
        signed: signedOf(t.signed),
      },
    ]),
  );
  return [
    ...mine.rows.map((p) => ({
      id: p.id,
      fromWinter: !!p.registration_id,
      first: p.first_name,
      last: p.last_name,
      birthdate: p.birthdate,
      gender: p.gender,
      grade: p.grade,
      school: p.school,
      street: p.street,
      city: p.city,
      state: p.state,
      zip: p.zip,
      medical: p.medical,
      role: p.role,
      otherParents: p.others,
      parents: p.parents,
      tryout: signed.get(p.id) ?? null,
    })),
    ...fromTs,
  ].sort((a, b) => a.birthdate.localeCompare(b.birthdate));
}

export type PlayerInput = {
  id?: unknown; // to edit (a family player's id or "reg-<id>"); none to add
  firstName: unknown;
  lastName: unknown;
  birthdate: unknown;
  gender: unknown;
  grade: unknown;
  school: unknown;
  street: unknown;
  city: unknown;
  state: unknown;
  zip: unknown;
  medical: unknown;
  role: unknown; // this parent's relationship
};

// Add or edit a player (theirs only); a Winter 26/27 player becomes a family player here. Returns its id.
export async function savePlayer(deps: Deps, viewer: SessionUser, org: string, input: PlayerInput): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  if (viewer.actingBy) return { ok: false, message: VIEW_ONLY };
  const parent = await parentOf(deps.pool, viewer);
  if (!parent) return { ok: false, message: "Your login has no cell number. Ask the Director to add it." };
  const first = text(input.firstName, 40);
  const last = text(input.lastName, 40);
  if (!first || !last) return { ok: false, message: "Enter the player's first and last name (letters only)." };
  const birth = typeof input.birthdate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.birthdate) ? input.birthdate : null;
  const age = birth ? (Date.parse(easternDate(deps.now())) - Date.parse(birth)) / (365.25 * 86400_000) : NaN;
  if (!birth || !(age >= 3 && age <= 20)) return { ok: false, message: "Check the player's birthdate." };
  const gender = input.gender === "Boys" || input.gender === "Girls" ? input.gender : null;
  if (!gender) return { ok: false, message: "Pick Boys or Girls." };
  const grade = typeof input.grade === "string" && GRADES.includes(input.grade) ? input.grade : null;
  if (!grade) return { ok: false, message: "Pick the player's grade this school year." };
  const school = text(input.school, 80);
  if (!school) return { ok: false, message: "Enter the player's school." };
  const street = typeof input.street === "string" ? input.street.trim().replace(/\s+/g, " ") : "";
  if (!(street.length >= 3 && street.length <= 100 && /^[\p{L}0-9][\p{L}0-9 .'\-,#/&()]*$/u.test(street)))
    return { ok: false, message: "Enter the player's street address." };
  const city = text(input.city, 60, 2);
  if (!city) return { ok: false, message: "Enter the player's city." };
  const state = typeof input.state === "string" ? input.state.trim().toUpperCase() : "";
  if (!/^[A-Z]{2}$/.test(state)) return { ok: false, message: "Enter the state as 2 letters (like TN)." };
  const zip = typeof input.zip === "string" ? input.zip.trim() : "";
  if (!/^\d{5}(-\d{4})?$/.test(zip)) return { ok: false, message: "Enter the 5-digit ZIP code." };
  const medicalRaw = typeof input.medical === "string" ? input.medical.trim() : "";
  if (medicalRaw.length > 400) return { ok: false, message: "Keep medical notes under 400 characters." };
  const medical = medicalRaw ? (/^[=+\-@]/.test(medicalRaw) ? `'${medicalRaw}` : medicalRaw) : null; // never a formula
  const role = PARENT_ROLES.find((r) => r === input.role) ?? null;
  if (!role) return { ok: false, message: "Pick your relationship to the player (Father, Mother, Step-Father, Step-Mother or Guardian)." };
  const id = typeof input.id === "string" ? input.id : "";
  const now = deps.now();

  return withTx(deps.pool, async (q) => {
    await q.query("select pg_advisory_xact_lock(hashtext('family:' || $1))", [parent.cell]);
    let playerId: string | null = null;
    let registrationId: string | null = null;
    if (id.startsWith("reg-")) {
      // A TeamSnap player: only one of this parent's own registrations.
      const reg = await q.query<{ registration_id: string; other: string | null }>(
        `select registration_id, case when parent1_cell = $2 then parent2_cell else parent1_cell end as other
           from registrations where registration_id = $1 and (parent1_cell = $2 or parent2_cell = $2)`,
        [id.slice(4), parent.cell],
      );
      if (!reg.rows[0]) return { ok: false as const, message: "That player isn't on your account." };
      registrationId = reg.rows[0].registration_id;
      const other = reg.rows[0].other;
      playerId =
        (await q.query<{ id: string }>("select id::text from family_players where org = $1 and registration_id = $2", [org, registrationId])).rows[0]?.id ??
        null;
      if (!playerId) {
        const clash = await q.query<{ id: string }>(
          "select id::text from family_players where org = $1 and lower(first_name) = lower($2) and lower(last_name) = lower($3) and birthdate = $4::date",
          [org, first, last, birth],
        );
        if (clash.rows[0]) return { ok: false as const, message: "That player is already on another family's account. Ask the Director." };
        playerId = (
          await q.query<{ id: string }>(
            `insert into family_players (org, first_name, last_name, birthdate, gender, grade, school, street, city, state, zip, medical, registration_id, created_by, created_at)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) returning id::text`,
            [org, first, last, birth, gender, grade, school, street, city, state, zip, medical, registrationId, parent.coachId, now],
          )
        ).rows[0].id;
        // The other TeamSnap parent comes along.
        if (other && /^\d{10}$/.test(other) && other !== parent.cell)
          await q.query(
            "insert into family_guardians (player_id, cell, role, added_by, added_at) values ($1, $2, null, $3, $4) on conflict do nothing",
            [playerId, other, parent.coachId, now],
          );
      }
    } else if (id) {
      const own = await q.query("select 1 from family_guardians g join family_players p on p.id = g.player_id where g.player_id::text = $1 and g.cell = $2 and p.org = $3", [
        id,
        parent.cell,
        org,
      ]);
      if (!own.rows[0]) return { ok: false as const, message: "That player isn't on your account." };
      playerId = id;
    }
    if (playerId) {
      const clash = await q.query(
        "select 1 from family_players where org = $1 and lower(first_name) = lower($2) and lower(last_name) = lower($3) and birthdate = $4::date and id::text <> $5",
        [org, first, last, birth, playerId],
      );
      if (clash.rows[0]) return { ok: false as const, message: "Another player has that name and birthdate." };
      await q.query(
        `update family_players set first_name = $2, last_name = $3, birthdate = $4, gender = $5, grade = $6, school = $7, street = $8, city = $9,
                state = $10, zip = $11, medical = $12, updated_by = $13, updated_at = $14 where id::text = $1`,
        [playerId, first, last, birth, gender, grade, school, street, city, state, zip, medical, parent.coachId, now],
      );
    } else {
      const clash = await q.query(
        "select 1 from family_players where org = $1 and lower(first_name) = lower($2) and lower(last_name) = lower($3) and birthdate = $4::date",
        [org, first, last, birth],
      );
      if (clash.rows[0]) return { ok: false as const, message: "That player is already on a family's account. Ask the Director to add you to them." };
      playerId = (
        await q.query<{ id: string }>(
          `insert into family_players (org, first_name, last_name, birthdate, gender, grade, school, street, city, state, zip, medical, created_by, created_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id::text`,
          [org, first, last, birth, gender, grade, school, street, city, state, zip, medical, parent.coachId, now],
        )
      ).rows[0].id;
    }
    await q.query(
      `insert into family_guardians (player_id, cell, role, added_by, added_at) values ($1, $2, $3, $4, $5)
       on conflict (player_id, cell) do update set role = excluded.role`,
      [playerId, parent.cell, role, parent.coachId, now],
    );
    return { ok: true as const, id: playerId };
  });
}

export type RegisterInput = {
  programId: unknown;
  playerId: unknown; // a family player's id (saved first with savePlayer)
  parent2Cell: unknown;
  coachInterest: unknown;
  interestedLevels?: unknown; // the team levels they're interested in
  waivers: unknown;
  signature: unknown;
  playerSignature: unknown;
  source?: unknown; // a tracked link's source, from its cookie (set by the server, /t/<season>/<source>)
};

// Register one of the parent's players for a Season's tryouts (every tryout of their gender and grade): the sign-up and
// waivers through lib/tryout-signup, with the parent's details from their own login.
export async function registerPlayer(deps: Deps, viewer: SessionUser, input: RegisterInput) {
  if (viewer.actingBy) return { ok: false as const, message: VIEW_ONLY };
  const parent = await parentOf(deps.pool, viewer);
  if (!parent) return { ok: false as const, message: "Your login has no cell number. Ask the Director to add it." };
  if (!parent.email) return { ok: false as const, message: "Your login has no email. Log out and back in to add and verify one." };
  const page = await tryoutPage(deps.pool, String(input.programId ?? ""), deps.now());
  if (!page) return { ok: false as const, message: "This tryout registration isn't open." };
  const p = (await familyPlayers(deps.pool, page.org, parent.cell, null)).find((x) => x.id === input.playerId && !x.id.startsWith("reg-"));
  if (!p) return { ok: false as const, message: "That player isn't on your account." };
  if (!p.school || !p.street || !p.city || !p.state || !p.zip || !p.role)
    return { ok: false as const, message: `Finish ${p.first}'s details first (school, address and your relationship).` };
  const p2 = typeof input.parent2Cell === "string" && input.parent2Cell.trim() ? normalizeCell(input.parent2Cell) : "";
  if (p2 === null) return { ok: false as const, message: "Enter the 2nd parent's 10-digit cell (or leave it blank)." };
  const r = await signUpForTryout(
    deps,
    {
      programId: page.programId,
      source: input.source,
      gender: p.gender,
      grade: p.grade,
      firstName: p.first,
      lastName: p.last,
      birthdate: p.birthdate,
      school: p.school,
      parentFirst: parent.first,
      parentLast: parent.last,
      parentRole: p.role,
      parentCell: parent.cell,
      parentEmail: parent.email,
      parent2Cell: p2,
      street: p.street,
      city: p.city,
      state: p.state,
      zip: p.zip,
      medical: p.medical ?? "",
      coachInterest: input.coachInterest,
      interestedLevels: input.interestedLevels,
      waivers: input.waivers,
      signature: input.signature,
      playerSignature: input.playerSignature,
    },
    { playerId: p.id, emailVerified: parent.verified },
  );
  if (r.ok && p2)
    await deps.pool.query(
      "insert into family_guardians (player_id, cell, role, added_by, added_at) values ($1, $2, null, $3, $4) on conflict do nothing",
      [p.id, p2, parent.coachId, deps.now()],
    );
  return r;
}

// Whether this login has players on their family account in an organization (their cell on a player): the Parent role
// in the new view (Earl, Dec 21: 👪 My family).
export async function hasFamilyPlayers(q: Pick<Queryable, "query">, coachId: string, org: string): Promise<boolean> {
  const r = await q.query(
    `select 1 from users u join family_guardians g on g.cell = u.cell join family_players p on p.id = g.player_id
      where u.coach_id = $1 and p.org = $2 limit 1`,
    [coachId, org],
  );
  return r.rows.length > 0;
}

// + Add a parent (another guardian) to one of their players, by cell: they see the player when they log in with it, and
// sign their own parent waivers then. Only a parent already on the player may.
export async function addParent(
  deps: Pick<Deps, "pool" | "now">,
  viewer: SessionUser,
  org: string,
  playerId: unknown,
  cellInput: unknown,
  roleInput: unknown,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (viewer.actingBy) return { ok: false, message: VIEW_ONLY };
  const parent = await parentOf(deps.pool, viewer);
  if (!parent) return { ok: false, message: "Your login has no cell number. Ask the Director to add it." };
  const cell = typeof cellInput === "string" ? normalizeCell(cellInput) : null;
  if (!cell) return { ok: false, message: "Enter their 10-digit cell number." };
  if (cell === parent.cell) return { ok: false, message: "That's your own cell." };
  const role = roleInput ? (PARENT_ROLES.find((r) => r === roleInput) ?? null) : null;
  if (roleInput && !role) return { ok: false, message: "Pick their relationship to the player." };
  const own = await deps.pool.query(
    "select 1 from family_guardians g join family_players p on p.id = g.player_id where g.player_id::text = $1 and g.cell = $2 and p.org = $3",
    [String(playerId ?? ""), parent.cell, org],
  );
  if (!own.rows[0]) return { ok: false, message: "That player isn't on your account." };
  await deps.pool.query(
    `insert into family_guardians (player_id, cell, role, added_by, added_at) values ($1, $2, $3, $4, $5)
     on conflict (player_id, cell) do update set role = coalesce(excluded.role, family_guardians.role)`,
    [String(playerId), cell, role, parent.coachId, deps.now()],
  );
  return { ok: true };
}
