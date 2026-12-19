import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { tryoutPage } from "@/lib/tryout-signup";
import OrgLogo from "../../OrgLogo";
import { card } from "../../ui";
import TryoutForm from "./TryoutForm";

const SITE = process.env.APP_URL?.startsWith("https://") ? process.env.APP_URL : "https://court-captain.com";

// What a shared link shows on Facebook, Instagram, X and in texts: the Season's tryouts, the organization and its logo.
export async function generateMetadata({ params }: PageProps<"/tryouts/[id]">): Promise<Metadata> {
  const p = await tryoutPage(db, (await params).id, new Date());
  if (!p) return { title: "Tryouts · CourtCaptain" };
  const title = `${p.programName} Tryouts · ${p.orgName}`;
  const description = `Register for ${p.orgName}'s ${p.programName} tryouts. Free. Pick your player's grade to see their tryout time.`;
  const image = p.logo ? new URL(p.logo, SITE).toString() : undefined;
  return {
    metadataBase: new URL(SITE),
    title,
    description,
    openGraph: { title, description, type: "website", url: `/tryouts/${p.programId}`, ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image ? "summary" : "summary", title, description, ...(image ? { images: [image] } : {}) },
    ...(p.logo ? { icons: { icon: p.logo } } : {}),
  };
}

export default function TryoutsPage({ params }: PageProps<"/tryouts/[id]">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-8">
      <Suspense fallback={<p className="text-center text-zinc-500">Loading…</p>}>
        <Tryouts params={params} />
      </Suspense>
    </main>
  );
}

// A Season's public tryout registration (no login), one link per Season to share (lib/tryout-signup).
async function Tryouts({ params }: { params: PageProps<"/tryouts/[id]">["params"] }) {
  const p = await tryoutPage(db, (await params).id, new Date());
  if (!p) notFound();
  return (
    <>
      <div className="mb-6 flex flex-col items-center gap-2 text-center">
        <OrgLogo src={p.logo} name={p.orgName} color={p.color} className="size-24 rounded-2xl text-4xl" />
        <h1 className="text-xl font-semibold tracking-tight">{p.programName} Tryouts</h1>
        <p className="text-sm text-zinc-500">{p.orgName} · Free</p>
      </div>
      <div className={`${card} p-5`}>
        {p.tryouts.length ? (
          <TryoutForm programId={p.programId} tryouts={p.tryouts} />
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-300">Tryout registration isn&apos;t open right now. Check back soon.</p>
        )}
      </div>
    </>
  );
}
