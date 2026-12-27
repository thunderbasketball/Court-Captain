"use server";

import { regSourceCookie } from "@/lib/registration-links";
import { currentUser } from "@/lib/auth/server";
import { cookies } from "next/headers";
import { deps, setSessionCookie } from "@/lib/auth/server";
import { CONTEXT_COOKIE } from "@/lib/contexts";
import { featureRefusal } from "@/lib/features-server";
import { stripeApi } from "@/lib/stripe/client";
import * as signup from "@/lib/team-signup";
import { after } from "next/server";
import { actionBase } from "../../stripe/deps";
import { sendInvoice } from "../../stripe/invoice-mail";

// Register a team (no login yet: the Head Coach proves their email with a code). Every check is in lib/team-signup.
// Logged in: where to go next, or (`payInPage`) Stripe's form to show in the page first, with `next` for Cancel.
type ClientStep =
  | Exclude<signup.TeamStep, { step: "loggedIn" }>
  | { step: "loggedIn"; next: string; payInPage?: { clientSecret: string; account: string }; slug?: string; coaches?: signup.NewCoach[] };

async function run(fn: () => Promise<Awaited<ReturnType<typeof signup.teamSignupComplete>>>): Promise<ClientStep> {
  if (await featureRefusal("scenic-city", "team-registration"))
    return { step: "error", message: "Team registration isn't open." };
  try {
    const s = await fn();
    if (s.step !== "loggedIn") return s;
    await setSessionCookie(s.token, s.expiresAt);
    // Head Coaches who aren't the person registering: the steps to get them logged in, shown before going on.
    const extra = "coaches" in s && s.coaches.length ? { slug: s.slug, coaches: s.coaches } : {};
    // Next: Stripe Checkout when its teams are paid for now; else its organization (its Teams page shows where it's
    // registered).
    // In their cart (started from their login): back to the event's page, where the cart pays for it all.
    if ("inCart" in s && s.inCart) return { step: "loggedIn", next: s.inCart, ...extra };
    if ("payInPage" in s && s.payInPage)
      return {
        step: "loggedIn",
        // Cancel: back to the event's page when nothing's made until it's paid (it waits in their cart).
        next: "back" in s && s.back ? s.back : `/org/${encodeURIComponent(s.slug)}?open=teams&paid=cancelled`,
        payInPage: s.payInPage,
        ...extra,
      };
    if ("back" in s && s.back && !("pay" in s && s.pay)) return { step: "loggedIn", next: s.back, ...extra }; // Stripe didn't open: in their cart
    const next = "pay" in s && s.pay ? s.pay : "slug" in s && s.slug ? `/switch?org=${s.slug}` : "/";
    return { step: "loggedIn", next, ...extra };
  } catch (e) {
    console.error("Team registration step failed:", e);
    return { step: "error", message: "Something went wrong (the email may not have sent). Please try again." };
  }
}

export async function lookupCell(cell: string) {
  return run(() => signup.teamSignupLookup(deps, cell));
}
// `programId`: One team on an event's form: their teams come back, to pick one or a New team.
export async function pinTeamSignup(cell: string, pin: string, programId?: string) {
  return run(() => signup.teamSignupPin(deps, cell, pin, programId));
}
export async function forgotTeamPin(cell: string) {
  return run(() => signup.teamSignupForgot(deps, cell));
}
export async function resetTeamPin(cell: string, code: string, pin1: string, pin2: string) {
  return run(() => signup.teamSignupReset(deps, cell, code, pin1, pin2));
}
// An email already verified skips the code: registered (and Stripe opened) right here, as after the code.
// `loggedIn`: the form started from their login: who they are comes from the session (never the browser), no PIN.
export async function startTeamSignup(input: signup.TeamSignupInput, inPage = false, loggedIn = false) {
  const base = await actionBase();
  const me = loggedIn === true ? await sessionMe() : undefined;
  if (me === null) return { step: "error" as const, message: "Log in again, then try once more." };
  return run(async () => {
    // The tracked link they came through (its cookie, set by /r/<event>/<source>), never the browser's say-so.
    const source = (await cookies()).get(regSourceCookie(String(input?.programId)))?.value ?? null;
    const s = await signup.teamSignupStart(
      deps,
      { ...(me ? { ...input, cell: me.cell } : input), source },
      { stripe: stripeApi(), base, inPage: inPage === true },
      me?.coachId,
    );
    if (s.step === "loggedIn" && !s.pay && !s.payInPage && !s.inCart && !s.back) after(() => sendInvoice(s.programId, s.slug, base));
    return s;
  });
}
// `inPage`: Stripe's form opens in the page instead of Stripe's own page.
export async function completeTeamSignup(cell: string, code: string, inPage = false) {
  const base = await actionBase();
  return run(async () => {
    const s = await signup.teamSignupComplete(deps, cell, code, { stripe: stripeApi(), base, inPage: inPage === true });
    // Registered now (nothing to pay by card): its invoice to its new Owner.
    if (s.step === "loggedIn" && !s.pay && !s.payInPage && !s.inCart && !s.back) after(() => sendInvoice(s.programId, s.slug, base));
    return s;
  });
}

// The logged-in person (not while viewing as someone): their login, for the form. null: not logged in.
async function sessionMe() {
  const viewer = await currentUser();
  if (!viewer || viewer.actingBy) return null;
  const me = await signup.signupMe(deps.pool, viewer.coachId);
  return me && { ...me, coachId: viewer.coachId };
}

// One team, logged in: their teams for this event (as after the PIN).
export async function myTeamsHere(programId: string): Promise<signup.MyTeam[]> {
  const me = await sessionMe();
  if (!me || typeof programId !== "string" || !/^\d+$/.test(programId)) return [];
  return signup.myTeamsFor(deps, me.coachId, programId);
}

// A returning coach's choice (their CourtSolo team, their organization, or switching to CourtOrg): logged in, in that
// account, on its Teams page.
export async function goTeamSignup(cell: string, pin: string, target: signup.GoTarget): Promise<ClientStep> {
  if (await featureRefusal("scenic-city", "team-registration"))
    return { step: "error", message: "Team registration isn't open." };
  try {
    const s = await signup.teamSignupGo(deps, cell, pin, target);
    if (s.step !== "loggedIn") return s;
    await setSessionCookie(s.token, s.expiresAt);
    (await cookies()).set(CONTEXT_COOKIE, `org:${s.slug}`, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return { step: "loggedIn", next: s.next };
  } catch (e) {
    console.error("Team registration choice failed:", e);
    return { step: "error", message: "Something went wrong. Please try again." };
  }
}
