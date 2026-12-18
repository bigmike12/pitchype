"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import type { Platform } from "@/lib/creator-profile";

import { reviewVerificationAction, type ReviewState } from "./actions";
import { RecentViewsField } from "./verification/audience-forms";

/**
 * Verify (with the follower count seen, and optionally the recent views, so
 * verifying and checking is one visit) or reject one request.
 */
export function ReviewForm({
  requestId,
  platform,
  movesBadge,
  heldByConnection = false,
  correctionInForce = false,
}: {
  requestId: string;
  platform: Platform;
  /** Another account holds this handle's badge; verifying moves it here. */
  movesBadge: boolean;
  /**
   * Another account holds it because it connected the account: the database
   * refuses an approval, so the button isn't offered. Rejecting still is.
   */
  heldByConnection?: boolean;
  /** This creator's connected badge for the handle was corrected; a bio code can't undo it. */
  correctionInForce?: boolean;
}) {
  const [state, formAction, pending] = useActionState<ReviewState, FormData>(
    reviewVerificationAction,
    { status: "idle" },
  );

  return (
    <form action={formAction} className="mt-4 space-y-3">
      <input type="hidden" name="requestId" value={requestId} />
      <TextField
        id={`count-${requestId}`}
        label="Followers you saw"
        name="followerCount"
        inputMode="numeric"
        hint="Needed to verify, not to reject."
        defaultValue={state.values?.followerCount}
        error={state.errors?.followerCount}
        className="max-w-xs"
      />
      <RecentViewsField
        id={`views-${requestId}`}
        platform={platform}
        defaultValue={state.values?.recentViews}
        error={state.errors?.recentViews}
        optional
      />
      <TextField
        id={`reason-${requestId}`}
        label="Reason for rejecting"
        name="reason"
        hint="Needed to reject, not to verify. The creator sees it on their profile and in an email, e.g. “We couldn’t find @name on TikTok. Check the handle matches your profile, then ask again.”"
        defaultValue={state.values?.reason}
        error={state.errors?.reason}
      />
      <FormMessage status={state.status} message={state.message} />
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          name="decision"
          value="verify"
          disabled={pending || heldByConnection || correctionInForce}
        >
          {heldByConnection
            ? "Held by a connected account"
            : correctionInForce
              ? "Correction in force"
              : movesBadge
                ? "Verify and move the badge here"
                : "Code is there: verify"}
        </Button>
        <Button
          type="submit"
          name="decision"
          value="reject"
          variant="secondary"
          disabled={pending}
        >
          Reject with this reason
        </Button>
      </div>
    </form>
  );
}
