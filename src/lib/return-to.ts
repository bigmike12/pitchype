// Where a business was heading when it had to sign up first (a creator's
// rate card line, `?next=`). Sign-up remembers it in a short-lived cookie,
// because the person leaves for their inbox and comes back through the
// confirmation link and onboarding; the end of onboarding reads it once.
// Only paths on this site are kept (src/lib/redirect.ts).

import "server-only";

import { cookies } from "next/headers";

import { safeNext } from "./redirect";

const COOKIE = "pitchype_next";
const ONE_HOUR = 60 * 60;

/** Remembers `raw` for an hour if it is a path on this site; otherwise nothing. */
export async function rememberNext(raw: string): Promise<void> {
  const next = safeNext(raw);
  if (!next) return;
  (await cookies()).set(COOKIE, next, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: ONE_HOUR,
    path: "/",
  });
}

/** The remembered path, once: it is cleared as it is read. Null when there is none. */
export async function takeNext(): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(COOKIE)?.value;
  if (raw === undefined) return null;
  store.delete(COOKIE);
  return safeNext(raw);
}
