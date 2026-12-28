import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { currentTryoutSeason } from "@/lib/tryout-marketing";
import { db } from "@/lib/db";
import { tryoutPage } from "@/lib/tryout-signup";
import Link from "next/link";
import OrgLogo from "../../OrgLogo";
import ShareButton from "../../ShareButton";
import { CourtLines } from "../../login/[org]/PublicHero";
import { card } from "../../ui";
import { currentUser } from "@/lib/auth/server";
import { familyPlayers, parentOf } from "@/lib/family-players";
import LoginFlow from "../../login/LoginFlow";
import FamilyTryouts from "./FamilyTryouts";
import InterestMapImage from "./InterestMap";
import { MIN_MAP_TOWNS, mapCounts } from "@/lib/tryout-map";
import { signupSources } from "@/lib/tryout-marketing";

const SITE = process.env.APP_URL?.startsWith("https://")
  ? process.env.APP_URL
  : "https://court-captain.com";

// What a shared link shows on Facebook, Instagram, X and in texts: the Season's tryouts, the organization and its logo.
export async function generateMetadata({
  params,
}: PageProps<"/tryouts/[id]">): Promise<Metadata> {
  const p = await tryoutPage(db, (await params).id, new Date());
  if (!p) return { title: "Tryouts · CourtCaptain" };
  const title = `${p.programName} Tryouts · ${p.orgName}`;
  const description = `Register for ${p.orgName}'s ${p.programName} tryouts. Free. Pick your player's grade to see their tryout dates.`;
  const image = p.logo ? new URL(p.logo, SITE).toString() : undefined;
  return {
    metadataBase: new URL(SITE),
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      url: `/tryouts/${p.programId}`,
      ...(image ? { images: [{ url: image }] } : {}),
    },
    twitter: {
      card: image ? "summary" : "summary",
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
    ...(p.logo ? { icons: { icon: p.logo } } : {}),
  };
}

export default function TryoutsPage({ params }: PageProps<"/tryouts/[id]">) {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 py-6">
      {/* The new view's look (Earl, Dec 21): a dark page, the organization's banner, the form on a white card. */}
      <div className="fixed inset-0 -z-10 bg-zinc-950" aria-hidden />
      <Suspense
        fallback={<p className="text-center text-zinc-400">Loading…</p>}
      >
        <Tryouts params={params} />
      </Suspense>
    </main>
  );
}

// A Season's tryout registration, one link per Season to share (lib/tryout-signup). Families log in (or create their family
// account) to add their players and register them (lib/family-players).
async function Tryouts({
  params,
}: {
  params: PageProps<"/tryouts/[id]">["params"];
}) {
  const key = (await params).id;
  // /tryouts/thunder: the organization's current tryouts (one link for every season).
  if (!/^\d+$/.test(key)) {
    const season = await currentTryoutSeason(db, key, new Date());
    if (season) redirect(`/tryouts/${season}`);
    notFound();
  }
  const p = await tryoutPage(db, key, new Date());
  if (!p) notFound();
  return (
    <>
      <Link
        href={`/login/${p.org}`}
        className="mb-3 inline-block text-sm font-semibold text-white/70 hover:text-white"
      >
        ‹ {p.orgName}
      </Link>
      <header
        className="relative isolate mb-4 overflow-hidden rounded-3xl text-white shadow-lg"
        style={{
          background: `linear-gradient(90deg, rgba(9,13,26,.82) 0%, rgba(9,13,26,.35) 60%, rgba(9,13,26,.1) 100%), radial-gradient(75% 150% at 100% 0%, ${p.color} 0%, transparent 72%), radial-gradient(60% 120% at 0% 110%, ${p.color}88 0%, transparent 70%), #0b1020`,
        }}
      >
        <CourtLines />
        <div className="absolute top-3 right-3">
          <ShareButton
            path={`/tryouts/${p.programId}`}
            title={`${p.programName} Tryouts`}
            label="Share"
            className="!text-white ring-1 ring-white/40 hover:!bg-white/15"
          />
        </div>
        <div className="flex flex-col items-center gap-4 px-5 pt-8 pb-6 text-center">
          <span className="shrink-0 rounded-3xl bg-white p-3 shadow-xl ring-1 ring-black/10">
            <OrgLogo
              src={p.logo}
              name={p.orgName}
              color={p.color}
              className="size-24 rounded-2xl text-4xl"
            />
          </span>
          <div>
            <p className="text-xs font-black tracking-[0.2em] text-amber-300 uppercase">
              🏀 Tryout registration
            </p>
            <h1 className="mt-1 text-3xl font-black tracking-tight">
              {p.programName} Tryouts
            </h1>
            <p className="mt-1 text-sm font-medium text-white/80">
              {p.orgName} · Free
            </p>
          </div>
        </div>
      </header>
      <div id="register" className={`${card} scroll-mt-4 p-5`}>
        {p.tryouts.length ? (
          <Family
            programId={p.programId}
            org={p.org}
            orgName={p.orgName}
            tryouts={p.tryouts}
            levels={p.levels}
          />
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            Tryout registration isn&apos;t open right now. Check back soon.
          </p>
        )}
      </div>
      <Suspense fallback={null}>
        <SourceChart programId={p.programId} />
      </Suspense>
      <Suspense fallback={null}>
        <InterestMap programId={p.programId} open={p.tryouts.length > 0} />
      </Suspense>
      <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-white/60">
        Powered by{" "}
        <span className="font-semibold text-white">CourtCaptain</span>
      </p>
    </>
  );
}

async function Family({
  programId,
  org,
  orgName,
  tryouts,
  levels,
}: {
  programId: string;
  org: string;
  orgName: string;
  tryouts: Parameters<typeof FamilyTryouts>[0]["tryouts"];
  levels: Parameters<typeof FamilyTryouts>[0]["levels"];
}) {
  const viewer = await currentUser();
  const parent = viewer ? await parentOf(db, viewer) : null;
  if (!viewer || !parent)
    return (
      <div className="space-y-3">
        <h2 className="text-lg font-bold">
          Log in or create your family account
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          Enter your cell. New to {orgName}? You&apos;ll make your family
          account (your email gets a code to check it). Then add your children
          and register them for tryouts.
        </p>
        <LoginFlow next={`/tryouts/${programId}`} family />
      </div>
    );
  const players = await familyPlayers(db, org, parent.cell, programId);
  return (
    <FamilyTryouts
      programId={programId}
      org={org}
      tryouts={tryouts}
      levels={levels}
      orgName={orgName}
      parentFirst={parent.first}
      players={players}
    />
  );
}

// 📍 Where our tryout players are from (Earl, Dec 26; Dec 27): one pin per home town and gender (blue Boys, pink Girls),
// no counts and no names, framed wide around the towns. Shown once players come from MIN_MAP_TOWNS towns; before that,
// an invitation to be one of the first. Either way, how many registered in the last 7 days (when any did). All real.
async function InterestMap({ programId, open }: { programId: string; open: boolean }) {
  const c = await mapCounts(db, programId);
  const week = c.week > 0 && (
    <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
      🔥 {c.week} player{c.week === 1 ? "" : "s"} registered this week
    </p>
  );
  if (c.towns < MIN_MAP_TOWNS) {
    if (!open) return null;
    return (
      <div className={`${card} mt-4 space-y-2 p-4 text-center`}>
        <h2 className="font-bold">📍 Be one of the first from your town</h2>
        {week}
        <p className="text-sm text-zinc-600 dark:text-zinc-300">Register above, and your town&apos;s pin goes on our tryout map.</p>
        <a href="#register" className="inline-block rounded-full bg-thunder-blue px-4 py-2 text-sm font-bold text-white hover:bg-blue-700">
          Register now ↑
        </a>
      </div>
    );
  }
  return (
    <div className={`${card} mt-4 space-y-2 p-4`}>
      <h2 className="font-bold">📍 Where our tryout players are from</h2>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        Players from {c.towns} towns so far:{" "}
        <span className="font-semibold text-blue-700 dark:text-blue-400">● Boys</span> ·{" "}
        <span className="font-semibold text-pink-700 dark:text-pink-400">● Girls</span>
      </p>
      {week}
      {/* The link changes with the sign-ups and the map's look, so a phone never shows an older saved picture. */}
      <InterestMapImage src={`/tryouts/${programId}/map.png?v=sq${c.towns}-${c.boys}-${c.girls}`} />
      <p className="text-xs text-zinc-500">Each pin is a home town, not an address. No names are shown.</p>
    </div>
  );
}

// 📈 Where sign-ups come from (Earl, Dec 26): for the organization's staff only (checked on the server), each tracked link
// word's sign-ups as a bar, most first, with withdrawn and link opens beside it.
const SOURCE_NAMES: Record<string, string> = { direct: "Direct (no tracked link)", website: "Website", facebook: "Facebook", x: "X", email: "Email", grok: "Grok", instagram: "Instagram", flyer: "Flyer", text: "Text" };
async function SourceChart({ programId }: { programId: string }) {
  const rows = await signupSources(db, await currentUser(), programId);
  if (!rows?.length) return null;
  const total = rows.reduce((n, r) => n + r.signups, 0);
  const most = Math.max(1, ...rows.map((r) => r.signups));
  return (
    <div className={`${card} mt-4 space-y-3 p-4`}>
      <div>
        <h2 className="font-bold">📈 Where sign-ups come from</h2>
        <p className="text-xs text-zinc-500">Staff only. {total} sign-up{total === 1 ? "" : "s"}, by the link they came through.</p>
      </div>
      <ul className="space-y-2.5">
        {rows.map((r) => {
          const name = SOURCE_NAMES[r.source] ?? r.source;
          const extra = [r.withdrawn ? `${r.withdrawn} withdrew` : "", r.opens ? `${r.opens} link open${r.opens === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
          return (
            <li key={r.source} title={`${name}: ${r.signups} sign-up${r.signups === 1 ? "" : "s"}${extra ? ` (${extra})` : ""}`}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-medium">{name}</span>
                <span className="tabular-nums">
                  <span className="font-semibold">{r.signups}</span>
                  {extra && <span className="text-xs text-zinc-500"> · {extra}</span>}
                </span>
              </div>
              <div className="mt-1 h-2.5 rounded-full bg-zinc-100 dark:bg-white/10">
                <div className="h-2.5 rounded-full bg-thunder-blue" style={{ width: `${r.signups ? Math.max(2, (r.signups / most) * 100) : 0}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-zinc-500">Add links and where they were posted in Programs → the Season → 📣 Tryout registration → 📈 Marketing links and posts.</p>
    </div>
  );
}
