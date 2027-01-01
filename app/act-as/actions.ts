"use server";

import { redirect } from "next/navigation";
import { currentUser, setActingAs } from "@/lib/auth/server";
import { CONTEXT_COOKIE, userContexts } from "@/lib/contexts";
import { db } from "@/lib/db";
import { isOrgSlug } from "@/lib/orgs";
import { cookies } from "next/headers";

// Where the Admin was when they started viewing as someone (their role chip), so Stop brings them back there.
const RETURN_COOKIE = "courtcaptain_view_return";
// A League page to go to (View as from, or Stop on, the League page preview): only /league/… paths, never another site.
const leaguePath = (x: unknown) => (typeof x === "string" && /^\/league\/[a-z0-9-]+(\/preview)?(\?[A-Za-z0-9=&%._-]*)?$/.test(x) ? x : null);
const cookieOpts = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/" };

// Admins only (checked in lib/auth/service). Starts on the person's home page in the organization the Admin is in
// (their first role there), else in their first role. `next`: a League page to start on instead (the League page
// preview's Staff card: back on that page as the person sees it); only /league/… paths, never another site.
export async function actAs(coachId: string, next?: unknown) {
  const before = await currentUser();
  const r = await setActingAs(String(coachId));
  if (!r.ok) return r;
  const jar = await cookies();
  const mine = jar.get(CONTEXT_COOKIE)?.value;
  // Already viewing as someone (View as again from their view): Stop still brings the Admin back to where they began.
  if (mine && !before?.actingBy) jar.set(RETURN_COOKIE, mine, { ...cookieOpts, maxAge: 60 * 60 * 24 });
  // The organization picked (Earl, Jan 1: View as Scenic City's Owner from Thunder opened Thunder): the one the League
  // page is for (?as=), else the one the Admin is in.
  const to = leaguePath(next);
  const picked = to ? new URLSearchParams(to.split("?")[1] ?? "").get("as") : null;
  const org =
    picked && isOrgSlug(picked)
      ? picked
      : mine?.startsWith("org:")
        ? mine.slice(4)
        : mine?.startsWith("scenic:")
          ? "scenic-city"
          : "thunder";
  const them = await currentUser(); // now the person being viewed
  // CourtCaptain staff (support) start in the person's first role, whatever organization it's in.
  const theirs = them ? await userContexts(db, them) : [];
  const start = theirs.find((c) => c.org === org) ?? (mine === "platform" ? theirs[0] : undefined);
  if (start) jar.set(CONTEXT_COOKIE, start.key, { ...cookieOpts, maxAge: 60 * 60 * 24 * 365 });
  else jar.delete(CONTEXT_COOKIE);
  // Home picks the view as it does at login (Earl, Dec 31: View as opened the old view): the new view for that role,
  // unless they're in the Classic view; Home sends anyone the new view has nothing for to their role's page.
  redirect(leaguePath(next) ?? "/");
}

// Back to yourself, in the role and organization you started from (its Home; the CourtCaptain page for its staff).
// `form`'s next (the League page preview's Stop): back to that page instead.
export async function stopActing(form?: FormData) {
  await setActingAs(null);
  const jar = await cookies();
  const back = jar.get(RETURN_COOKIE)?.value;
  jar.delete(RETURN_COOKIE);
  if (back) jar.set(CONTEXT_COOKIE, back, { ...cookieOpts, maxAge: 60 * 60 * 24 * 365 });
  else jar.delete(CONTEXT_COOKIE);
  // The chip is only a preference: pages still check the real roles, and /switch-style checks pick another if it's gone.
  const to = leaguePath(form?.get("next"));
  if (to) redirect(to);
  redirect(
    back === "platform"
      ? "/platform"
      : back?.startsWith("org:") && isOrgSlug(back.slice(4))
        ? `/org/${back.slice(4)}?open=members&sub=staff#members`
        : back?.startsWith("scenic:")
          ? "/org/scenic-city"
          : "/org/thunder?open=members&sub=staff#members",
  );
}
