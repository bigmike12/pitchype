"use client";

import { Camera, Lock, Mail, MailCheck, Store } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";

import { HandleField } from "@/components/hub/handle-field";

import { Button } from "@/components/ui/button";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import { Notice } from "@/components/ui/notice";
import { PasswordField } from "@/components/ui/password-field";
import {
  MIN_PASSWORD_LENGTH,
  signupStep,
  type SignupRole,
} from "@/lib/credentials";
import { HUB_URL } from "@/lib/site";

import { signUpAction, type SignUpState } from "./actions";

const HUB_DOMAIN = HUB_URL.replace(/^https?:\/\//, "");

// What each account is for, in a line, because the choice can't be changed
// later (one role per account).
const ROLES = [
  {
    value: "business",
    label: "A business",
    description: "Post campaigns, choose creators and pay through escrow.",
    icon: Store,
    tone: "mint",
  },
  {
    value: "influencer",
    label: "A creator",
    description: "Find paid campaigns and get paid when your work is approved.",
    icon: Camera,
    tone: "lilac",
  },
] as const;

export function SignUpForm({
  initialRole,
  initialHandle,
  next,
}: {
  /** From the "I'm a business / creator" links and the audience pages: the account type is already chosen. */
  initialRole?: SignupRole;
  /** From the hub's claim page: the handle the visitor already checked. */
  initialHandle?: string;
  /** From a creator's rate card line: where a new business ends up after onboarding. */
  next?: string;
}) {
  // The handle the live check said was free, once the creator pressed
  // Continue; until then a creator sees only the handle box.
  const [confirmedHandle, setConfirmedHandle] = useState<string | null>(null);
  // What was last typed in the handle box, so Change brings it back to edit.
  const [lastHandle, setLastHandle] = useState<string | null>(null);
  // The handle box's latest answer: a handle while it's free, otherwise null.
  const [availableHandle, setAvailableHandle] = useState<string | null>(null);
  const [state, formAction, pending] = useActionState<SignUpState, FormData>(
    async (previous, form) => {
      const result = await signUpAction(previous, form);
      // Taken between the check and the send: back to the handle screen,
      // where the error shows.
      if (result.errors?.handle) setConfirmedHandle(null);
      return result;
    },
    { status: "idle" },
  );
  // Which account type is picked, so the handle box shows only for creators.
  const [pickedRole, setPickedRole] = useState<string | undefined>(
    initialRole ?? state.values?.role,
  );
  const role = initialRole ?? state.values?.role ?? pickedRole;
  const step = signupStep(role, confirmedHandle);
  const creatorAccountStep = role === "influencer" && step === "account";

  if (state.status === "success") {
    return (
      // Sign-up answers the same whether or not the email already has an
      // account (so it never reveals who is registered), and an existing
      // account gets no email. The words have to be true in both cases.
      <Notice icon={MailCheck} title="Check your email">
        <p>
          If <strong className="text-ink">{state.values?.email}</strong> is new
          to Pitchype, we’ve sent it a link to confirm your address and finish
          setting up. It expires in an hour.
        </p>
        <p className="mt-3 text-sm text-muted">
          Nothing in your inbox or spam? You may already have an account.{" "}
          <Link href="/login" className="link">
            Log in instead
          </Link>
          , and if your email still needs confirming we’ll send a fresh link.
        </p>
      </Notice>
    );
  }

  return (
    <form
      action={formAction}
      className="space-y-5"
      onSubmit={(event) => {
        // On the handle screen, Continue (or Enter) moves on instead of
        // sending the form, and only once the handle is known to be free.
        if (step !== "handle") return;
        event.preventDefault();
        if (availableHandle) {
          setConfirmedHandle(availableHandle);
          setLastHandle(availableHandle);
        }
      }}
      onChange={(event) => {
        const target = event.target;
        if (target instanceof HTMLInputElement && target.name === "role") {
          setPickedRole(target.value);
        }
      }}
    >
      {next && <input type="hidden" name="next" value={next} />}
      {initialRole || creatorAccountStep ? (
        <>
          {/* A plain hidden field, so the role is submitted even before
              JavaScript has loaded. The server still validates it. */}
          <input type="hidden" name="role" value={role} />
          <p className="text-lg text-ink">
            Signing up as{" "}
            <strong>{role === "business" ? "a business" : "a creator"}</strong>.{" "}
            <Link href="/signup" className="link">
              Change
            </Link>
          </p>
        </>
      ) : (
        <ChoiceGroup
          legend="I’m joining as"
          name="role"
          options={ROLES}
          variant="cards"
          defaultValue={state.values?.role}
          required
          error={state.errors?.role}
        />
      )}

      {step === "handle" ? (
        <HandleField
          required
          defaultValue={
            lastHandle ?? state.values?.handle ?? initialHandle ?? ""
          }
          error={state.errors?.handle}
          onAvailableChange={setAvailableHandle}
        />
      ) : (
        <>
          {confirmedHandle && (
            <div className="flex items-center justify-between gap-3 rounded-control bg-canvas px-4 py-3 ring-1 ring-hairline">
              <input type="hidden" name="handle" value={confirmedHandle} />
              <p className="min-w-0 truncate text-base text-ink">
                <span className="text-muted">{HUB_DOMAIN}/</span>
                <strong>{confirmedHandle}</strong>
              </p>
              <button
                type="button"
                className="link inline-flex min-h-11 shrink-0 items-center text-sm lg:min-h-8"
                onClick={() => setConfirmedHandle(null)}
              >
                Change handle
              </button>
            </div>
          )}

          <TextField
            label="Email address"
            name="email"
            type="email"
            icon={Mail}
            inputMode="email"
            autoComplete="email"
            required
            maxLength={254}
            defaultValue={state.values?.email}
            error={state.errors?.email}
          />

          <PasswordField
            label="Password"
            name="password"
            icon={Lock}
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
            error={state.errors?.password}
          />
        </>
      )}

      <FormMessage status={state.status} message={state.message} />

      {step === "handle" ? (
        <Button
          type="submit"
          size="lg"
          disabled={!availableHandle}
          className="w-full"
        >
          Continue
        </Button>
      ) : (
        <Button type="submit" size="lg" disabled={pending} className="w-full">
          {pending ? "Creating your account…" : "Create account"}
        </Button>
      )}
    </form>
  );
}
