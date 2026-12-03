import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AuthAlternative, AuthHeading } from "@/components/shells/auth-shell";
import { safeNext } from "@/lib/redirect";

import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <AuthHeading title="Welcome back">
        Log in to your Pitchype account.
      </AuthHeading>
      {/* The form paints at once; a valid ?next= (a creator's rate card line
          a brand was about to request) then rides along with the login. */}
      <Suspense fallback={<LoginForm />}>
        <WithNext searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function WithNext({
  searchParams,
}: {
  searchParams: PageProps<"/login">["searchParams"];
}) {
  const { next: rawNext } = await searchParams;
  const next = safeNext(typeof rawNext === "string" ? rawNext : undefined);
  const signUp = next
    ? `/signup?role=business&next=${encodeURIComponent(next)}`
    : "/signup";
  return (
    <>
      <LoginForm next={next ?? undefined} />
      <AuthAlternative>
        New to Pitchype?{" "}
        <Link href={signUp} className="link">
          Create an account
        </Link>
      </AuthAlternative>
    </>
  );
}
