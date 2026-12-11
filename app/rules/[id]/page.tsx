import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { orgInfo } from "@/lib/org-registry";
import { readRules } from "@/lib/rules-doc";
import RulesSearch from "./RulesSearch";
import AutoPrint from "./AutoPrint";

const read = async (id: string) => {
  await connection();
  return readRules(db, id);
};

export async function generateMetadata({ params }: PageProps<"/rules/[id]">): Promise<Metadata> {
  const { id } = await params;
  const r = await read(id);
  return r ? { title: `${r.name} rules` } : {};
}

// A League's rules (SPEC.md section 13), no login: its Google Doc's text as a page, with a search that shows only the
// sections that match (words highlighted), and Print. `?print=1` (Print from the rules opened inside a card) opens the
// print dialog once the page is ready.
export default function RulesPage({ params, searchParams }: PageProps<"/rules/[id]">) {
  return (
    <main className="rules-doc mx-auto w-full max-w-3xl flex-1 px-4 py-6 print:max-w-none print:p-0">
      <Suspense fallback={<p className="text-center text-zinc-500">Loading…</p>}>
        <Rules params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Rules({ params, searchParams }: { params: PageProps<"/rules/[id]">["params"]; searchParams: PageProps<"/rules/[id]">["searchParams"] }) {
  const { id } = await params;
  const { print } = await searchParams;
  const r = await read(id);
  if (!r) notFound();
  const o = await orgInfo(db, r.org);
  const updated = r.updatedAt
    ? new Date(r.updatedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" })
    : null;
  return (
    <>
      <div className="mb-4 print:hidden">
        <Link href={o ? `/login/${o.slug}` : "/"} className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-white">
          ← {o?.name ?? "Back"}
        </Link>
      </div>
      <style>{`@media print { @page { size: letter; margin: 0.5in; } }`}</style>
      {print === "1" && <AutoPrint pdf={`/rules/${encodeURIComponent(id)}/pdf`} />}
      {/* On paper: the organization above the title, a line under it (Earl, Dec 11). */}
      {o && <p className="hidden text-[10pt] font-semibold tracking-wide uppercase print:block">{o.name}</p>}
      <h1 className="text-2xl font-semibold tracking-tight print:text-[18pt] print:font-bold">{r.name} rules</h1>
      {updated && <p className="mt-1 text-sm text-zinc-500 print:mt-0 print:border-b print:border-black print:pb-1 print:text-[9pt]">Updated {updated}</p>}
      <RulesSearch sections={r.sections} pdf={`/rules/${encodeURIComponent(id)}/pdf`} />
    </>
  );
}
