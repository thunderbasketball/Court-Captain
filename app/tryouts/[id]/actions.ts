"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { sourceCookie } from "@/lib/tryout-marketing";
import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { registerPlayer, type RegisterInput } from "@/lib/family-players";

// The family's tryout page (Earl, Dec 21): the parent is logged in; every check (whose player, the waivers) is in
// lib/family-players, by their own login.
const LOGIN = {
  ok: false as const,
  message: "Log in to your family account first.",
};

export async function registerFamilyPlayer(input: RegisterInput) {
  const viewer = await currentUser();
  if (!viewer) return LOGIN;
  try {
    const r = await registerPlayer(
      { pool: db, now: () => new Date(), send: sendMail },
      viewer,
      // The tracked link's source comes from its cookie only, never from the browser's input.
      { ...(input ?? ({} as RegisterInput)), source: (await cookies()).get(sourceCookie(String(input?.programId)))?.value ?? null },
    );
    if (r.ok) revalidatePath(`/tryouts/${String(input.programId)}`);
    return r;
  } catch (e) {
    console.error("Tryout sign-up failed:", e);
    return {
      ok: false as const,
      message: "Something went wrong. Please try again.",
    };
  }
}
