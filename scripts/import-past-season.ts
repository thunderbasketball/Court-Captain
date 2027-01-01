// Past Seasons' registrations (Jan 1, 2027; Earl: "there need to be a spring registrations, and there'd be a fall
// registrations ... the spring and the fall for 2026 will be imported data"). Reads a Season's exported registration
// files (TeamSnap-style CSVs, one per level) into past_registrations: history only, kept apart from Winter 26/27's
// registrations. Safe to re-run: a Season's rows are replaced together.
//   npm run import:past-season -- "Spring 2026" "data/import/league registration _2026 thunder spring*" [--dry-run]
import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import { Pool } from "pg";
import { parseCsv } from "../lib/csv";

export type PastRow = {
  registrant_id: string;
  season: string;
  level: string | null;
  team: string | null;
  first_name: string;
  last_name: string;
  gender: "Boys" | "Girls" | null;
  birthdate: string | null;
  parent1_first: string | null; parent1_last: string | null; parent1_cell: string | null; parent1_email: string | null;
  parent2_first: string | null; parent2_last: string | null; parent2_cell: string | null; parent2_email: string | null;
  total_fees: string | null; amount_paid: string | null; amount_remaining: string | null;
  registered_at: string | null;
};

const money = (v: string | undefined) => {
  const s = (v ?? "").replace(/[$,\s]/g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? s : null;
};
const text = (v: string | undefined) => (v ?? "").trim() || null;
const cell = (v: string | undefined) => {
  const d = (v ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? d : null;
};
function date(v: string | undefined): string | null {
  const s = (v ?? "").trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return us ? `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}` : null;
}

export function readPastSeason(season: string, files: string[]): { rows: PastRow[]; problems: string[] } {
  const rows: PastRow[] = [];
  const problems: string[] = [];
  const key = season.toLowerCase().replace(/\s+/g, "-"); // "spring-2026"
  for (const f of files) {
    const level = basename(f).match(/_(developmental|local|regional|national)_/i)?.[1] ?? null;
    const [head, ...body] = parseCsv(readFileSync(f, "utf8"));
    const at = (name: string) => head.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
    const need = ["Registrant Id", "first", "last", "birthdate", "gender"];
    const missing = need.filter((n) => at(n) < 0);
    if (missing.length) {
      problems.push(`${basename(f)}: missing column(s) ${missing.join(", ")}`);
      continue;
    }
    const get = (r: string[], name: string) => (at(name) >= 0 ? r[at(name)] : undefined);
    body.forEach((r, i) => {
      if (!text(get(r, "first")) && !text(get(r, "last"))) return;
      const id = text(get(r, "Registrant Id"));
      if (!id) return problems.push(`${basename(f)} row ${i + 2}: no Registrant Id`);
      const g = (get(r, "gender") ?? "").trim().toLowerCase();
      const roster = text(get(r, "Roster Status"));
      rows.push({
        registrant_id: `${key}-${id}`,
        season,
        level: level && level[0].toUpperCase() + level.slice(1).toLowerCase(),
        team: roster && !/no roster/i.test(roster) ? (roster.match(/\d+[BG] [^(]+/)?.[0].trim() ?? roster) : null,
        first_name: text(get(r, "first"))!,
        last_name: text(get(r, "last")) ?? "",
        gender: g.startsWith("m") || g.startsWith("b") ? "Boys" : g.startsWith("f") || g.startsWith("g") ? "Girls" : null,
        birthdate: date(get(r, "birthdate")),
        parent1_first: text(get(r, "p1fn")), parent1_last: text(get(r, "p1ln")), parent1_cell: cell(get(r, "p1cell")), parent1_email: text(get(r, "p1email")),
        parent2_first: text(get(r, "p2fn")), parent2_last: text(get(r, "p2ln")), parent2_cell: cell(get(r, "p2cell")), parent2_email: text(get(r, "p2email")),
        total_fees: money(get(r, "Total Fees")), amount_paid: money(get(r, "Amount Paid")), amount_remaining: money(get(r, "Amount Remaining")),
        registered_at: text(get(r, "Registration Created At")),
      });
    });
  }
  const ids = new Map<string, number>();
  for (const r of rows) ids.set(r.registrant_id, (ids.get(r.registrant_id) ?? 0) + 1);
  for (const [id, n] of ids) if (n > 1) problems.push(`${id} is in the files ${n} times`);
  return { rows, problems };
}

if (process.argv[1]?.endsWith("import-past-season.ts")) {
  const [season, pattern] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const dry = process.argv.includes("--dry-run");
  if (!season || !pattern) {
    console.log('Usage: npm run import:past-season -- "Spring 2026" "data/import/<start of the file names>*" [--dry-run]');
    process.exit(1);
  }
  const dir = dirname(pattern);
  const start = basename(pattern).replace(/\*$/, "");
  const files = readdirSync(dir).filter((f) => f.startsWith(start) && f.endsWith(".csv")).map((f) => `${dir}/${f}`);
  const { rows, problems } = readPastSeason(season, files);
  const by = (k: keyof PastRow) => Object.entries(rows.reduce<Record<string, number>>((m, r) => ((m[String(r[k] ?? "none")] = (m[String(r[k] ?? "none")] ?? 0) + 1), m), {}));
  console.log(`${season}: ${files.length} file(s), ${rows.length} players`);
  console.log("  by level:", by("level").map(([k, n]) => `${k} ${n}`).join(", "));
  console.log("  by gender:", by("gender").map(([k, n]) => `${k} ${n}`).join(", "));
  console.log(`  on a team: ${rows.filter((r) => r.team).length}; no birthdate: ${rows.filter((r) => !r.birthdate).length}; no parent cell: ${rows.filter((r) => !r.parent1_cell && !r.parent2_cell).length}`);
  if (problems.length) console.log("  problems:", problems);
  if (dry) {
    console.log("Dry run: nothing saved.");
  } else if (problems.length || !rows.length) {
    console.log("Nothing saved: fix the problems above first.");
    process.exit(1);
  } else {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("delete from past_registrations where org = 'thunder' and season = $1", [season]);
      await c.query(
        `insert into past_registrations select (x).* from (select jsonb_populate_record(null::past_registrations,
            r || jsonb_build_object('org', 'thunder', 'imported_by', $2::text, 'imported_at', now())) as x
           from jsonb_array_elements($1::jsonb) r) y`,
        [JSON.stringify(rows), process.env.IMPORTED_BY ?? "Earl Epps (import)"],
      );
      await c.query("commit");
      console.log(`Saved ${rows.length} ${season} registrations.`);
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
      await pool.end();
    }
  }
}
