"use server";

import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { signUpForTryout, type TryoutSignupInput } from "@/lib/tryout-signup";

// The public tryout form (no login): every check is in lib/tryout-signup.
export async function tryoutSignup(input: TryoutSignupInput) {
  try {
    return await signUpForTryout({ pool: db, now: () => new Date(), send: sendMail }, input ?? ({} as TryoutSignupInput));
  } catch (e) {
    console.error("Tryout sign-up failed:", e);
    return { ok: false as const, message: "Something went wrong. Please try again." };
  }
}
