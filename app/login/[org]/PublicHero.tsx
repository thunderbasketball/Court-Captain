import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Hero } from "@/lib/public-org";
import OrgLogo from "../../OrgLogo";
import ShareButton from "../../ShareButton";
import HeroActions from "./HeroActions";

// The banner on every organization's main page: its logo, name and the most inviting thing true today, over a dark court
// lit in its color (dark so white text reads on any color), with its ☰ menu (what were its buttons) and Share. (Its season numbers row, teams · divisions · organizations, was taken off Dec 20.)
export default function PublicHero({
  org,
  name,
  color,
  logo,
  hero,
  panels = {},
  open,
}: {
  org: string;
  name: string;
  color: string;
  logo: string | null;
  hero: Hero;
  panels?: Record<string, ReactNode>; // what each button opens in place (by its key)
  open?: { href: string; label: string }; // logged in: Open <name> →, first in the menu
}) {
  return (
    <header
      className="relative isolate overflow-hidden rounded-3xl text-white shadow-lg"
      style={{
        background: `linear-gradient(90deg, rgba(9,13,26,.82) 0%, rgba(9,13,26,.35) 60%, rgba(9,13,26,.1) 100%), radial-gradient(75% 150% at 100% 0%, ${color} 0%, transparent 72%), radial-gradient(60% 120% at 0% 110%, ${color}88 0%, transparent 70%), #0b1020`,
      }}
    >
      <CourtLines />
      <div className="absolute top-3 right-3">
        <ShareButton path={`/login/${org}`} title={name} label={`Share ${name}`} className="!text-white ring-1 ring-white/40 hover:!bg-white/15" />
      </div>
      <div className="flex flex-col items-center gap-5 px-5 pt-8 pb-6 text-center sm:flex-row sm:gap-7 sm:px-8 sm:py-9 sm:text-left">
        <span className="shrink-0 rounded-3xl bg-white p-3 shadow-xl ring-1 ring-black/10">
          <OrgLogo src={logo} name={name} color={color} className="size-28 rounded-2xl text-5xl lg:size-36" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-bold tracking-tight text-balance lg:text-5xl">{name}</h1>
          <p className="mt-2 text-base font-medium text-balance text-white/90 lg:text-lg">{hero.line}</p>
          {/* Tryouts open (Earl, Dec 25): a big Register button right in the banner, not only in the ☰ menu. */}
          {hero.actions
            .filter((a) => a.key.startsWith("tryouts-"))
            .map((a) => (
              <Link
                key={a.key}
                href={a.href}
                className="mt-4 inline-flex items-center gap-3 rounded-2xl bg-amber-400 px-6 py-3.5 text-lg font-black text-zinc-950 shadow-lg ring-2 ring-amber-200/60 hover:bg-amber-300 animate-[spotlight-in_0.3s_ease-out]"
              >
                {a.label} <span aria-hidden>→</span>
              </Link>
            ))}
          <p className="mt-2 flex items-center justify-center gap-1.5 text-xs font-medium text-white/75 sm:justify-start">
            Powered by
            <Image src="/brand/courtcaptain-192.png" alt="" width={192} height={128} className="h-4 w-auto" />
            <span className="font-semibold text-white">CourtCaptain</span>
          </p>
        </div>
      </div>
      {/* ☰ at the top right (beside Share); what it opens shows here, across the whole banner. */}
      <HeroActions actions={hero.actions} panels={panels} open={open} />
    </header>
  );
}

// A half court drawn faintly behind the banner.
export const CourtLines = () => (
  <svg
    aria-hidden
    viewBox="0 0 500 470"
    fill="none"
    stroke="currentColor"
    strokeWidth={3}
    className="pointer-events-none absolute -top-10 -right-24 -z-10 h-[150%] text-white/15 sm:right-0"
  >
    <path d="M30 0v140a220 220 0 0 0 440 0V0" />
    <path d="M170 0v190h160V0" />
    <circle cx="250" cy="190" r="60" />
    <path d="M220 40h60" />
    <circle cx="250" cy="52" r="10" />
    <path d="M190 470a60 60 0 0 1 120 0" />
  </svg>
);
