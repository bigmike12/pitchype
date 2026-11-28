"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import {
  AUDIENCE_POST_FORMAT,
  MAX_RECENT_VIEWS,
  bpsToPercentText,
} from "@/lib/audience";
import type { Platform } from "@/lib/creator-profile";

import {
  recordAudienceCheckAction,
  setAudienceCutoffAction,
  type AudienceCheckState,
  type AudienceCutoffState,
} from "../actions";

/**
 * The recent views box, on the verify form and the add-check form. One number
 * per line: a comma between digits is a thousands separator, so "250,300,400"
 * would read as one number.
 */
export function RecentViewsField({
  id,
  platform,
  defaultValue,
  error,
  optional = false,
}: {
  id: string;
  platform: Platform;
  defaultValue?: string;
  error?: string;
  optional?: boolean;
}) {
  const format = AUDIENCE_POST_FORMAT[platform];
  return (
    <TextAreaField
      id={id}
      name="recentViews"
      label={`Views on recent ${format}`}
      optional={optional}
      rows={4}
      // No inputMode: iOS's numeric pad has no return key, so only one
      // number could be typed. The parser checks the text anyway.
      hint={`Up to ${MAX_RECENT_VIEWS} most recent ${format} from the last 90 days, newest first. One number per line.`}
      defaultValue={defaultValue}
      error={error}
      className="max-w-xs"
    />
  );
}

/**
 * Records a new check on one verified platform: the follower count seen now
 * and the recent views. Answers the platform's open recheck, if any.
 */
export function AudienceCheckForm({
  creatorId,
  platform,
  idPrefix,
  submitLabel = "Save the check",
}: {
  creatorId: string;
  platform: Platform;
  /** Keeps field ids unique when one creator appears in two lists. */
  idPrefix: string;
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState<
    AudienceCheckState,
    FormData
  >(recordAudienceCheckAction, { status: "idle" });
  const id = `${idPrefix}-${creatorId}-${platform}`;

  return (
    <form action={formAction} className="mt-3 space-y-3">
      <input type="hidden" name="creatorId" value={creatorId} />
      <input type="hidden" name="platform" value={platform} />
      <TextField
        id={`${id}-count`}
        label="Followers you see now"
        name="followerCount"
        inputMode="numeric"
        defaultValue={state.values?.followerCount}
        error={state.errors?.followerCount}
        className="max-w-xs"
      />
      <RecentViewsField
        id={`${id}-views`}
        platform={platform}
        defaultValue={state.values?.recentViews}
        error={state.errors?.recentViews}
      />
      <p className="text-[0.8125rem] text-muted">
        Fewer than 5 is recorded as “not enough recent posts”, never a flag.
      </p>
      <FormMessage status={state.status} message={state.message} />
      <Button type="submit" size="sm" disabled={pending}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** One platform's cut-off, as a percent of followers; blank clears it. */
export function AudienceCutoffForm({
  platform,
  label,
  bps,
}: {
  platform: Platform;
  label: string;
  bps: number | null;
}) {
  const [state, formAction, pending] = useActionState<
    AudienceCutoffState,
    FormData
  >(setAudienceCutoffAction, { status: "idle" });
  const saved = bps === null ? "" : bpsToPercentText(bps);

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="platform" value={platform} />
      <div className="flex flex-wrap items-end gap-3">
        <TextField
          // Remount when the saved value changes, so the box shows it.
          key={saved}
          id={`cutoff-${platform}`}
          label={`${label} cut-off (%)`}
          name="percent"
          inputMode="decimal"
          placeholder="No cut-off"
          defaultValue={state.values?.percent ?? saved}
          error={state.errors?.percent}
          className="w-full max-w-56"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          Save
        </Button>
      </div>
      <FormMessage status={state.status} message={state.message} />
    </form>
  );
}
