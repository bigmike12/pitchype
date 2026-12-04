"use server";

import { signUp } from "@/lib/auth";
import { clientIp } from "@/lib/client-ip";
import { parseSignUpForm } from "@/lib/credentials";
import { checkHandleAvailability, reserveHandle } from "@/lib/db/handles";
import type { FormState } from "@/lib/form-data";
import {
  checkHandleShape,
  HANDLE_MESSAGES,
  normaliseHandle,
  type HandleAvailability,
} from "@/lib/handles";
import { createRateLimiter } from "@/lib/rate-limit";
import { rememberNext } from "@/lib/return-to";

export type SignUpState = FormState<"email" | "password" | "role" | "handle">;

const isRateLimited = createRateLimiter({
  name: "signup",
  maxAttempts: 5,
  windowMs: 10 * 60 * 1000,
});

// Generous: it runs as someone types, 400 ms after they stop.
const isHandleCheckLimited = createRateLimiter({
  name: "handle-check",
  maxAttempts: 60,
  windowMs: 10 * 60 * 1000,
});

const MESSAGES = {
  weak_password:
    "Choose a stronger password: at least 8 characters, and not one that’s easy to guess.",
  email_rejected:
    "We can’t send email to that address. Check it, or use a different one.",
  rate_limited: "Too many tries. Wait a few minutes, then try again.",
  unavailable:
    "We couldn’t create your account just now. Please try again in a minute.",
} as const;

export async function signUpAction(
  _previous: SignUpState,
  form: FormData,
): Promise<SignUpState> {
  const parsed = parseSignUpForm(form);
  if (!parsed.ok) {
    return { status: "error", errors: parsed.errors, values: parsed.values };
  }

  const { email, role, handle } = parsed.value;
  const values = { email, role, ...(handle ? { handle } : {}) };
  if (await isRateLimited(await clientIp())) {
    return { status: "error", message: MESSAGES.rate_limited, values };
  }

  // The handle was free when they typed it; someone may have taken it since.
  // Reserve it before the account exists so it's theirs when onboarding
  // creates the profile.
  if (handle) {
    const reserved = await reserveHandle(handle, email);
    if (reserved !== "reserved") {
      return {
        status: "error",
        errors: {
          handle:
            reserved === "taken"
              ? "That handle was just taken. Try another."
              : HANDLE_MESSAGES[reserved === "available" ? "taken" : reserved],
        },
        values,
      };
    }
  }

  const result = await signUp(parsed.value);
  if (!result.ok) {
    return { status: "error", message: MESSAGES[result.reason], values };
  }
  // A brand that came from a creator's rate card finishes onboarding on
  // that creator's page (the end of onboarding reads this once).
  if (role === "business")
    await rememberNext(form.get("next")?.toString() ?? "");
  return { status: "success", values: { email } };
}

/**
 * Whether a handle is free, for the live check under a handle field. Answers
 * "invalid" when the visitor is over the limit, so the limit reveals nothing.
 */
export async function checkHandleAction(
  raw: string,
): Promise<HandleAvailability> {
  const handle = normaliseHandle(typeof raw === "string" ? raw : "");
  const shape = checkHandleShape(handle);
  if (shape) return shape;
  if (await isHandleCheckLimited(await clientIp())) return "invalid";
  return checkHandleAvailability(handle);
}
