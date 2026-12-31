// Safety snapshot for the CourtCaptain cleanup (Earl, Dec 31: "I don't want anybody to lose any functionality"): records
// what every organization has today (its features, the abilities the pages check, and its CourtSync part) and compares
// a later run with a saved one. Read-only: it never changes the database.
//   npm run snapshot:orgs              save data/snapshots/orgs-<date>.json (data/ is gitignored)
//   npm run snapshot:orgs -- --compare data/snapshots/orgs-<date>.json   list what changed since; exits 1 if anything was lost
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Pool } from "pg";
import { abilitiesFrom, orgFeatureKeys, syncPart } from "../lib/features";
import type { OrgSlug } from "../lib/orgs";

type OrgShot = { kind: string; features: string[]; abilities: string[]; syncPart: string | null };
type Shot = { takenAt: string; orgs: Record<string, OrgShot> };

async function take(pool: Pool): Promise<Shot> {
  const orgs = await pool.query<{ slug: string; kind: string }>("select slug, kind from organizations order by slug");
  const out: Shot = { takenAt: new Date().toISOString(), orgs: {} };
  for (const o of orgs.rows) {
    const keys = await orgFeatureKeys(pool, o.slug as OrgSlug);
    out.orgs[o.slug] = {
      kind: o.kind,
      features: [...keys].sort(),
      abilities: [...abilitiesFrom(keys, false)].sort(),
      syncPart: keys.has("court-sync") ? syncPart(keys) : null,
    };
  }
  return out;
}

// What an organization had before and doesn't now (lost), and what it has now and didn't (gained).
function compare(before: Shot, now: Shot) {
  const lost: string[] = [];
  const gained: string[] = [];
  for (const [slug, b] of Object.entries(before.orgs)) {
    const n = now.orgs[slug];
    if (!n) {
      lost.push(`${slug}: the organization is gone`);
      continue;
    }
    for (const part of ["features", "abilities"] as const) {
      for (const x of b[part]) if (!n[part].includes(x)) lost.push(`${slug}: ${part.slice(0, -1)} ${x}`);
      for (const x of n[part]) if (!b[part].includes(x)) gained.push(`${slug}: ${part.slice(0, -1)} ${x}`);
    }
    if (b.syncPart !== n.syncPart) lost.push(`${slug}: CourtSync part ${b.syncPart ?? "none"} → ${n.syncPart ?? "none"}`);
    if (b.kind !== n.kind) gained.push(`${slug}: kind ${b.kind} → ${n.kind}`);
  }
  for (const slug of Object.keys(now.orgs)) if (!before.orgs[slug]) gained.push(`${slug}: new organization`);
  return { lost, gained };
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
try {
  const now = await take(pool);
  const i = process.argv.indexOf("--compare");
  if (i > 0) {
    const before = JSON.parse(readFileSync(process.argv[i + 1], "utf8")) as Shot;
    const { lost, gained } = compare(before, now);
    console.log(`Compared with ${before.takenAt}: ${Object.keys(now.orgs).length} organizations.`);
    console.log(lost.length ? `LOST (${lost.length}):\n  ${lost.join("\n  ")}` : "Nothing lost.");
    if (gained.length) console.log(`Gained (${gained.length}):\n  ${gained.join("\n  ")}`);
    process.exitCode = lost.length ? 1 : 0;
  } else {
    mkdirSync("data/snapshots", { recursive: true });
    const file = `data/snapshots/orgs-${now.takenAt.slice(0, 10)}.json`;
    writeFileSync(file, JSON.stringify(now, null, 2));
    const kinds = Object.values(now.orgs).reduce<Record<string, number>>((m, o) => ((m[o.kind] = (m[o.kind] ?? 0) + 1), m), {});
    console.log(`Saved ${file}: ${Object.keys(now.orgs).length} organizations (${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(", ")}).`);
  }
} finally {
  await pool.end();
}
