// CourtCaptain features (SPEC.md section 14). CourtCaptain is the platform; each organization subscribes and turns on the
// features it uses (later each one is bought as an upgrade). Which organization has which lives in `org_features`;
// Alerts come with every organization. The server checks before showing a page or making a change.
//
// Two levels:
// - FEATURES: what an organization has and buys (CourtPlayers, CourtEvents, …), stored in `org_features`.
// - Feature (abilities): the finer parts the pages check (programs, uniforms, practice, …), worked out from the features
//   it has (`abilitiesFrom`).
import { memo, remembering } from "./request-memo";
import type { Queryable } from "./sql";
import type { OrgSlug } from "./orgs";

// The layout agreed Nov 11, 2026 (SPEC.md section 14, "Where we're going"). `always`: every organization has it (free,
// part of CourtOrg). `free`: no charge, but turned on for the organization (CourtSync; by CourtCaptain staff while testing). The rest
// are paid upgrades.
export const FEATURES = [
  {
    key: "court-players",
    name: "CourtPlayers",
    about:
      "Player registration programs: players register; evaluations, tryouts and open gyms with check-in. Includes CourtPractice, Team and Parents chats, chats with your coaches, and Directors.",
  },
  {
    key: "court-uniforms",
    name: "CourtUniforms",
    about:
      "Uniforms for your rostered players: numbers and sizes, orders to your vendor, spares, a New uniform design date and a Uniform fee. Requires CourtPlayers; CourtCaptain staff turn it on.",
  },
  {
    key: "court-credit",
    name: "CourtCredit",
    about:
      "Your teams' tournament schedules: a list of tournaments (level, Boys and Girls grades, entry fee) that coaches pick from with the organization's credits (entry fee ÷ 100). Staff add tournaments; coaches suggest them for approval.",
  },
  {
    key: "court-teams", // stored under its first name, CourtTeams
    name: "CourtEvents",
    about:
      "Events teams register for (Leagues, Circuits, Tournaments, Shootouts): divisions, the Scheduler and publishing. Includes chat with the registered teams' coaches, and Directors.",
  },
  {
    key: "court-practice",
    name: "CourtPractice",
    about: "Practice slots, booking limits and your own gyms' practices. Comes with CourtPlayers.",
  },
  {
    key: "court-officials",
    name: "CourtOfficials",
    about:
      "For officials groups: keep your referees, and (with CourtSync) assign them to the games of the leagues you work with.",
  },
  {
    key: "court-sync",
    name: "CourtSync",
    about:
      "Scheduler (with CourtEvents): other organizations host your games. Host: offer your gyms for others' games once a Scheduler approves you. Officials (with CourtOfficials): work leagues' games. Includes Scheduler ↔ Host chat.",
    free: true,
  },
  {
    key: "court-club",
    name: "CourtClub",
    about:
      "Your teams, coaches and rosters; register your teams into CourtEvents programs that are open to you. A team is active from its program registration until 30 days after it ends. A stand-alone team is a club of one.",
    always: true,
  },
  {
    key: "court-facilities",
    name: "CourtFacilities",
    about: "Gyms, courts and blackouts; offer game space (CourtSync) and practice times (CourtPractice).",
    always: true,
  },
  {
    key: "court-playbook",
    name: "CourtPlaybook",
    about: "Each team's playbook: Offense, Defense, Inbounds and Drills, kept by its coaches.",
  },
  {
    key: "court-centers",
    name: "CourtCenters",
    about:
      "For an organization with several sites under it (a city's community centers): each team belongs to a Center; a Director of Centers keeps the Centers and their teams.",
    free: true,
  },
  {
    key: "court-games",
    name: "CourtGames",
    about:
      "Games your teams play in another league at your courts (court, time, grade and level), for an officials group that accepted you in CourtSync: they go on its Games to officiate board with the League's games, never on top of a League game. Requires CourtSync.",
    free: true,
  },
  { key: "alerts", name: "Alerts", about: "Announcements and reminders. Comes with every organization.", always: true },
] as const;

export type FeatureKey = (typeof FEATURES)[number]["key"];
export const isFeatureKey = (v: unknown): v is FeatureKey => FEATURES.some((f) => f.key === v);
export const isAlways = (f: (typeof FEATURES)[number]) => "always" in f && f.always;
export const isFree = (f: (typeof FEATURES)[number]) => isAlways(f) || ("free" in f && f.free);

// The abilities the pages check. Kept the same as before the CourtCaptain features were named, so each page's check stays.
export type Feature =
  | "player-registration"
  | "team-building" // add teams and coaches, rosters
  | "uniforms"
  | "practice"
  | "events"
  | "chat" // the organization's chats: Directors (CourtPlayers or CourtEvents)
  | "team-chat" // team, Parents and own-coach chats (CourtPlayers)
  | "hosting-available" // CourtSync Host
  | "team-registration"
  | "hosting-partners" // CourtSync Scheduler
  | "programs"
  | "officials"
  | "playbook" // CourtPlaybook: each team's plays
  | "centers" // CourtCenters: the organization's Centers, each with its teams
  | "games" // CourtGames: other league games for an officials group
  | "credits" // CourtCredit: tournaments for teams' schedules
  | "alerts";

export const GIVES: Record<FeatureKey, Feature[]> = {
  "court-players": ["player-registration", "events", "team-building", "practice", "chat", "team-chat"],
  "court-uniforms": ["uniforms"], // its own feature since Dec 24 (285_court_uniforms.sql); needs CourtPlayers
  "court-credit": ["credits"], // Dec 25 (294_court_credit_tournaments.sql)
  "court-teams": ["team-registration", "programs", "chat"],
  "court-practice": ["practice"],
  "court-officials": ["officials"],
  "court-sync": [], // its Scheduler or Host part, below (Scheduler ↔ Host chat comes later)
  "court-club": ["team-building"], // a stand-alone team (kind 'Team') has one
  "court-facilities": [],
  "court-playbook": ["playbook"],
  "court-centers": ["centers"],
  "court-games": ["games"],
  alerts: ["alerts"],
};

// CourtSync's part: Scheduler with CourtEvents (others host your games), Officials with CourtOfficials and no gyms (an
// Officials Group working leagues' games), else Host (your gyms host others' games; a host may keep officials too).
export type SyncPart = "Schedule" | "Officials" | "Host";
export const syncPart = (has: ReadonlySet<string>): SyncPart =>
  has.has("court-teams")
    ? "Schedule"
    : has.has("court-officials") && !has.has("court-facilities")
      ? "Officials"
      : "Host";

// `withAlways` false: `stored` already holds the always-on ones it has (orgFeatureKeys: an Officials Group has fewer).
export function abilitiesFrom(stored: Iterable<string>, withAlways = true): Set<Feature> {
  const has = new Set<string>(stored);
  if (withAlways) for (const f of FEATURES) if (isAlways(f)) has.add(f.key);
  const out = new Set<Feature>();
  for (const f of FEATURES) if (has.has(f.key)) for (const a of GIVES[f.key]) out.add(a);
  for (const [f, needs] of Object.entries(REQUIRES)) if (has.has(f) && !has.has(needs!)) for (const a of GIVES[f as FeatureKey]) out.delete(a);
  const part = syncPart(has);
  if (has.has("court-sync") && part !== "Officials") out.add(part === "Host" ? "hosting-available" : "hosting-partners");
  return out;
}

// A feature that needs another one (Earl, Dec 6): turning it on turns that on too; turning that off turns it off too.
export const REQUIRES: Partial<Record<FeatureKey, FeatureKey>> = { "court-games": "court-sync", "court-uniforms": "court-players" };
// Of those, the ones whose need isn't turned on with them (Earl, Dec 24: CourtUniforms only for organizations that already have
// CourtPlayers, a paid feature): turning one on is refused until that's on.
export const NEEDS_FIRST = new Set<FeatureKey>(["court-uniforms"]);

// Features that work for any organization today; the rest are built for Thunder or Scenic City so far, and a new
// organization's sign-up records them as requested (SPEC.md section 14).
export const READY_FOR_ANY_ORG = new Set<FeatureKey>(["court-sync", "court-club", "court-facilities", "court-officials", "court-playbook", "court-centers", "court-games", "court-credit", "alerts"]);

// Keys stored before the CourtCaptain features were named (left in place for the live site until it gets this code;
// ignored here). Delete those rows after pushing.
export const RETIRED_KEYS = [
  "court-scheduler", // became part of CourtEvents (110_feature_layout.sql)
  "court-facility", // became CourtFacilities (free) + CourtPractice
  "court-org", // CourtOrg and CourtSolo became CourtClub (106_court_club.sql)
  "court-solo",
  "player-registration",
  "team-building",
  "uniforms",
  "practice",
  "events",
  "chat",
  "hosting-available",
  "team-registration",
  "hosting-partners",
  "programs",
  "officials",
];

// The features an organization has (stored keys, plus the ones every organization has). An Officials Group has no teams or
// gyms: of the always-on ones, only Alerts.
export async function orgFeatureKeys(pool: Pick<Queryable, "query">, org: OrgSlug): Promise<Set<FeatureKey>> {
  // Asked many times on one page (and for every organization in the header's menus): while a page is being built, every
  // organization's features are read in one query and reused; saving a change, or inside a transaction, reads fresh.
  if ("totalCount" in pool && remembering()) {
    const all = await memo(pool, `features:${version}`, () => loadAllFeatureRows(pool));
    return new Set<FeatureKey>(all.get(org) ?? (await loadFeatureRows(pool, org)));
  }
  return new Set<FeatureKey>(await loadFeatureRows(pool, org));
}

// Bumped by every change to an organization's features or kind, so a page load reads them fresh afterwards.
let version = 0;
export function featuresChanged() {
  version++;
}

const alwaysFor = (officials: boolean) =>
  FEATURES.filter(isAlways)
    .map((f) => f.key)
    .filter((k) => !officials || k === "alerts");

// Every organization's features at once: slug → its keys (with the always-on ones it has).
async function loadAllFeatureRows(pool: Pick<Queryable, "query">): Promise<Map<string, FeatureKey[]>> {
  const r = await pool.query<{ slug: string; officials: boolean; features: (string | null)[] }>(
    `select o.slug, o.kind = 'Officials' as officials, array_agg(f.feature) as features
       from organizations o left join org_features f on f.org = o.slug group by o.slug, o.kind`,
  );
  return new Map(r.rows.map((x) => [x.slug, [...alwaysFor(x.officials), ...x.features.filter(isFeatureKey)]]));
}

async function loadFeatureRows(pool: Pick<Queryable, "query">, org: string): Promise<FeatureKey[]> {
  const r = await pool.query<{ feature: string | null; officials: boolean }>(
    `select f.feature, o.kind = 'Officials' as officials
       from organizations o left join org_features f on f.org = o.slug where o.slug = $1
     union all select null, false where not exists (select 1 from organizations where slug = $1)`,
    [org],
  );
  return [...alwaysFor(!!r.rows[0]?.officials), ...r.rows.map((x) => x.feature).filter(isFeatureKey)];
}

// The abilities an organization has.
export async function orgFeatures(pool: Pick<Queryable, "query">, org: OrgSlug): Promise<Set<Feature>> {
  return abilitiesFrom(await orgFeatureKeys(pool, org), false);
}

export async function hasFeature(pool: Pick<Queryable, "query">, org: OrgSlug, feature: Feature): Promise<boolean> {
  return feature === "alerts" || (await orgFeatures(pool, org)).has(feature);
}

export const NO_FEATURE = "Your organization doesn't have this feature. Ask CourtCaptain to add it.";

// CourtSync is free. While CourtCaptain is being tested (SPEC.md section 14, Sign-up while testing) only CourtCaptain staff
// turn it on or off (Feature Settings, where its Owners and Admins see whether it's on). Off keeps its
// partnerships and game space as they are; they just don't show until it's on again.
export async function setCourtSync(
  deps: { pool: Pick<Queryable, "query">; now: () => Date },
  viewer: { coachId: string; firstName: string; lastName: string },
  org: OrgSlug,
  on: unknown,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (typeof on !== "boolean") return { ok: false, message: "Pick on or off." };
  const staff = await deps.pool.query("select 1 from platform_admins where coach_id = $1", [viewer.coachId]);
  if (!staff.rowCount) return { ok: false, message: "Only CourtCaptain can turn CourtSync on or off for now. Ask us in Support." };
  if (on)
    await deps.pool.query(
      `insert into org_features (org, feature, source, turned_on_by, turned_on_at) values ($1, 'court-sync', 'org', $2, $3)
       on conflict (org, feature) do nothing`,
      [org, `${viewer.firstName} ${viewer.lastName}`, deps.now()],
    );
  else await deps.pool.query("delete from org_features where org = $1 and feature = 'court-sync'", [org]);
  featuresChanged();
  return { ok: true };
}
