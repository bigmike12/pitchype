// Correcting a verification a creator earned by connecting their account, and
// the corrections still in force. An approval never takes a connected badge
// (migration 20261213300000), so this is the only way one ends: an admin, with
// a written reason the creator reads, who is then also told when it is lifted.

import Link from "next/link";

import { PlatformIcon } from "@/components/creators/platform-icon";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { SectionCard } from "@/components/ui/section-card";
import { PLATFORM_RULES, formatDateTime } from "@/lib/creator-profile";
import type { ConnectionCorrection } from "@/lib/db/verification";

import {
  correctConnectedVerificationAction,
  liftConnectionCorrectionAction,
} from "../actions";

/** The form under a connected verified platform. */
export function CorrectVerificationForm({
  requestId,
  idPrefix,
}: {
  requestId: string;
  idPrefix: string;
}) {
  return (
    <form
      action={correctConnectedVerificationAction}
      className="mt-2 flex max-w-md flex-col gap-2"
    >
      <p className="text-[0.8125rem] text-muted">
        Use this only when the connected account isn’t the creator’s. It removes
        their badge, tells them why, and stops this account from verifying this
        handle by connecting until you lift it below.
      </p>
      <input type="hidden" name="requestId" value={requestId} />
      <TextField
        compact
        id={`${idPrefix}-${requestId}`}
        label="Reason (the creator sees this)"
        name="reason"
        required
        minLength={2}
        maxLength={200}
      />
      <Button type="submit" variant="secondary" size="sm">
        Remove the badge
      </Button>
    </form>
  );
}

/** Corrections not yet lifted, each with a form to lift it. */
export function ConnectionCorrections({
  corrections,
}: {
  corrections: ConnectionCorrection[];
}) {
  return (
    <SectionCard
      id="connection-corrections-title"
      title="Corrections in force"
      className="mt-6"
      aside={
        <span className="rounded-full bg-surface-card px-2 py-0.5 text-xs font-semibold text-ink tabular-nums">
          {corrections.length.toLocaleString("en-NG")}
          <span className="sr-only"> in force</span>
        </span>
      }
    >
      <p className="border-b border-hairline px-4 py-3 text-[0.8125rem] text-muted sm:px-5">
        Creators whose connected badge you removed. They can’t verify the handle
        by connecting while it’s here. Lifting lets them connect again and
        verifies nothing itself; they’re told.
      </p>
      {corrections.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted sm:px-5">
          Nothing in force.
        </p>
      ) : (
        <ul className="divide-y divide-hairline">
          {corrections.map((c) => {
            const rules = PLATFORM_RULES[c.platform];
            return (
              <li key={c.requestId} className="p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <PlatformIcon platform={c.platform} className="mt-1 size-5" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink">
                      {rules.label}: @{c.handle}
                    </p>
                    <p className="text-sm text-muted">
                      {c.creator.slug ? (
                        <Link
                          href={`/creators/${c.creator.slug}`}
                          className="link"
                        >
                          {c.creator.displayName}
                        </Link>
                      ) : (
                        c.creator.displayName
                      )}
                      , removed {formatDateTime(c.correctedAt)}
                    </p>
                    <p className="mt-1 text-sm text-ink">Reason: {c.reason}</p>
                  </div>
                </div>
                <form
                  action={liftConnectionCorrectionAction}
                  className="mt-3 flex max-w-md flex-col gap-2"
                >
                  <input type="hidden" name="requestId" value={c.requestId} />
                  <TextField
                    compact
                    id={`lift-${c.requestId}`}
                    label="Reason for lifting (the creator sees this)"
                    name="reason"
                    required
                    minLength={2}
                    maxLength={200}
                  />
                  <Button type="submit" variant="secondary" size="sm">
                    Let them connect again
                  </Button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
