"use server";

import { cookies } from "next/headers";
import { VIEW_ONLY, currentUser } from "@/lib/auth/server";
import { CONTEXT_COOKIE } from "@/lib/contexts";
import { db } from "@/lib/db";
import { switchSoloToOrg } from "@/lib/court-solo";
import { setOrgGradeRules } from "@/lib/grade-rules";
import { createOrganization, renameOrg, setOrgAbbr, setOrgColor, setOrgDefaultAlt, setOrgLogo, type Logo } from "@/lib/org-signup";
import { deleteOrganization } from "@/lib/org-delete";
import { savePublicProfile } from "@/lib/public-profile";
import { MAX_PHOTO_BYTES, addPhoto, movePhoto, removePhoto } from "@/lib/public-photos";

const deps = { pool: db, now: () => new Date() };

async function logoFrom(form: FormData): Promise<Logo> {
  const f = form.get("logo");
  if (!(f instanceof File) || !f.size) return null;
  if (f.size > 600 * 1024) return { bytes: new Uint8Array(f.size), type: f.type }; // refused as too big by the rules
  return { bytes: new Uint8Array(await f.arrayBuffer()), type: f.type };
}

// Register a new organization (logged in; checked again in lib/org-signup). Opens it in the new organization.
export async function registerOrganization(form: FormData) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    const r = await createOrganization(
      deps,
      user,
      {
        name: form.get("name"),
        short: form.get("short"),
        kind: form.get("kind"),
        color: form.get("color"),
        features: form.getAll("features"),
      },
      await logoFrom(form),
    );
    if (r.ok)
      (await cookies()).set(CONTEXT_COOKIE, `org:${r.slug}`, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    return r;
  } catch (e) {
    console.error("Register organization failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Organization settings → General: the Default Alternate name (Admins; checked in lib/org-signup).
export async function changeOrgDefaultAlt(org: string, value: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await setOrgDefaultAlt(deps, user, String(org), value);
  } catch (e) {
    console.error("Default Alternate name change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

export async function changeOrgAbbr(org: string, abbr: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await setOrgAbbr(deps, user, String(org), abbr);
  } catch (e) {
    console.error("Abbreviation change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

export async function changeOrgColor(org: string, color: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await setOrgColor(deps, user, String(org), color);
  } catch (e) {
    console.error("Color change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

export async function changeOrgLogo(org: string, form: FormData) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await setOrgLogo(deps, user, String(org), await logoFrom(form));
  } catch (e) {
    console.error("Logo change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Owners: change the name and short name; the web address follows the name (the page moves there).
export async function renameOrganization(org: string, name: string, short: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    const r = await renameOrg(deps, user, String(org), { name, short });
    if (r.ok && r.slug !== org) {
      // The remembered role chip follows the organization to its new address.
      const jar = await cookies();
      if (jar.get(CONTEXT_COOKIE)?.value === `org:${org}`)
        jar.set(CONTEXT_COOKIE, `org:${r.slug}`, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: "/",
          maxAge: 60 * 60 * 24 * 365,
        });
    }
    return r;
  } catch (e) {
    console.error("Organization rename failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Owners: delete their organization once it has no teams (typing its name; checked again in lib/org-delete).
export async function deleteOwnOrganization(org: string, typedName: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    const r = await deleteOrganization(deps, user, String(org), typedName);
    // The remembered role chip pointed at it: forget it.
    const jar = await cookies();
    if (r.ok && jar.get(CONTEXT_COOKIE)?.value === `org:${org}`) jar.delete(CONTEXT_COOKIE);
    return r;
  } catch (e) {
    console.error("Organization delete failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Switch the person's CourtSolo account to CourtOrg, bringing its team (lib/court-solo). Opens it on its Teams page.
export async function switchSoloAccount(slug: string, name: string, short: string) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  const r = await switchSoloToOrg(deps, user, slug, { name, short: short || name.slice(0, 20) });
  if (r.ok)
    (await cookies()).set(CONTEXT_COOKIE, `org:${r.slug}`, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  return r;
}

// Admins (checked in lib/grade-rules): the organization's grade requirements, or adopt its League's.
export async function changeOrgGradeRules(org: string, rules: unknown, adopt: boolean) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await setOrgGradeRules(deps, user, String(org), { adopt: adopt === true, rules });
  } catch (e) {
    console.error("Grade requirements change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Organization settings → Public page (Owners and Admins; checked in lib/public-profile).
export async function changePublicProfile(org: string, input: { tagline: string; about: string; links: Record<string, string> }) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await savePublicProfile(deps, user, String(org), input ?? {});
  } catch (e) {
    console.error("Public page save failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}

// Organization settings → Public page → Photos (Owners and Admins; checked in lib/public-photos).
async function photoAction(run: (user: NonNullable<Awaited<ReturnType<typeof currentUser>>>) => Promise<{ ok: boolean; message?: string }>) {
  const user = await currentUser();
  if (!user) return { ok: false as const, message: "Please log in again." };
  if (user.actingBy) return { ok: false as const, message: VIEW_ONLY };
  try {
    return await run(user);
  } catch (e) {
    console.error("Public page photo change failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
export async function addPublicPhoto(org: string, form: FormData) {
  return photoAction(async (user) => {
    const f = form.get("photo");
    const bytes = f instanceof File && f.size <= MAX_PHOTO_BYTES * 2 ? new Uint8Array(await f.arrayBuffer()) : f instanceof File ? new Uint8Array(MAX_PHOTO_BYTES + 1) : null;
    return addPhoto(deps, user, String(org), bytes);
  });
}
export async function removePublicPhoto(org: string, id: string) {
  return photoAction((user) => removePhoto(deps, user, String(org), String(id)));
}
export async function movePublicPhoto(org: string, id: string, dir: number) {
  return photoAction((user) => movePhoto(deps, user, String(org), String(id), dir));
}
