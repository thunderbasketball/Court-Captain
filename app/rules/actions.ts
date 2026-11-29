"use server";

import { db } from "@/lib/db";
import { readRules } from "@/lib/rules-doc";

// A League's rules, to open in place (📖 League rules). Public, like the rules page: anyone may read them.
export async function loadRules(id: string) {
  const r = await readRules(db, String(id));
  return r ? { ok: true as const, sections: r.sections, updatedAt: r.updatedAt } : { ok: false as const, message: "These rules aren't in the app yet." };
}
