import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AuthAlternative, AuthHeading } from "@/components/shells/auth-shell";
import { signupRoleFromParam } from "@/lib/credentials";
import { safeNext } from "@/lib/redirect";

import { SignUpForm } from "./signup-form";

export const metadata: Metadata = { title: "Create your account" };

export default function SignUpPage({ searchParams }: PageProps<"/signup">) {
  return (
    <>
      <AuthHeading title="Create your account">Free to join.</AuthHeading>
      {/* The form paints at once; a valid ?role= from the landing or audience
          pages then fixes the account type and hides the picker. */}
      <Suspense fallback={<SignUpForm />}>
        <FormWithRole searchParams={searchParams} />
      </Suspense>
      <AuthAlternative>
        Already have an account?{" "}
        <Link href="/login" className="link">
          Log in
        </Link>
      </AuthAlternative>
    </>
  );
}

async function FormWithRole({
  searchParams,
}: {
  searchParams: PageProps<"/signup">["searchParams"];
}) {
  const { role, handle, next } = await searchParams;
  return (
    <SignUpForm
      initialRole={signupRoleFromParam(role)}
      next={safeNext(typeof next === "string" ? next : undefined) ?? undefined}
      initialHandle={
        typeof handle === "string" ? handle.slice(0, 31) : undefined
      }
    />
  );
}
