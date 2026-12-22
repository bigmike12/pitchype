"use client";

import { useState } from "react";

import { FieldMessages } from "@/components/ui/field";
import { DRAFT_SILENCE_NOTICE } from "@/lib/drafts";

/**
 * The switch on a campaign form: hired creators send a draft for the
 * business's approval before they post. Whenever it is ticked, including when
 * a saved campaign opens with it already ticked, the notice about what silence
 * means shows directly beneath it, so nobody turns it on without knowing that
 * an unanswered draft is approved after 3 days.
 *
 * The checkbox is named `draftsRequired`, read by `parseDraftsRequired()`. A
 * disabled field isn't sent with the form. Forms don't render this for a
 * pay-per-click campaign (it has no final submission to hold).
 */
export function DraftsField({
  defaultChecked,
  disabled = false,
  error,
}: {
  defaultChecked: boolean;
  disabled?: boolean;
  /** Why a save was refused (for example `drafts_not_available`), in words. */
  error?: string;
}) {
  const [checked, setChecked] = useState(defaultChecked);
  return (
    <div className="rounded-card bg-canvas p-4 ring-1 ring-hairline">
      <label
        className={
          disabled
            ? "flex items-start gap-3 opacity-60"
            : "flex cursor-pointer items-start gap-3"
        }
      >
        <input
          type="checkbox"
          name="draftsRequired"
          checked={checked}
          disabled={disabled}
          onChange={(event) => setChecked(event.target.checked)}
          aria-describedby={
            [checked ? "drafts-notice" : "", error ? "drafts-error" : ""]
              .filter(Boolean)
              .join(" ") || undefined
          }
          className="mt-1 size-5 shrink-0 accent-ink"
        />
        <span>
          <span className="block font-semibold text-ink">
            Creators send a draft for my approval before they post
          </span>
          <span className="mt-0.5 block text-sm text-muted">
            Each hired creator sends you a link to their draft first.
          </span>
        </span>
      </label>
      <div aria-live="polite">
        {checked && (
          <p
            id="drafts-notice"
            className="mt-3 rounded-card bg-surface-soft p-3 text-sm text-ink sm:ml-8"
          >
            {DRAFT_SILENCE_NOTICE}
          </p>
        )}
      </div>
      <FieldMessages id="drafts" error={error} />
    </div>
  );
}
