import type { ReactNode } from "react";

import { ProofLinks } from "@/components/engagement/proof-list";
import { DeliverableLinks } from "@/components/ugc/deliverable-links";
import { formatDateTime } from "@/lib/creator-profile";
import type { LinkScanState } from "@/lib/db/link-scans";
import { DRAFT_STATUS_WORDS, type HireDraft } from "@/lib/drafts";

type Viewer = "creator" | "business" | "admin";

/**
 * A hire's drafts, newest first, as rows for a `SectionCard`: each draft's
 * round, how it reads now (waiting, approved, approved automatically, changes
 * asked for, closed), its links, caption and, when it was sent back, the
 * reasons. Read only; the business's answer form comes in as `waitingActions`,
 * drawn under the draft that is waiting for it.
 *
 * `scans` (the business's page) draws the links as playable previews with what
 * the link scanners said; without it the links are plain links, which is what
 * the creator (their own links) and an admin need. A draft that lapsed reads
 * "Approved automatically" here although the daily job may not have written it
 * yet: the database gives the status as it reads now.
 */
export function DraftList({
  drafts,
  viewer,
  otherParty,
  scans,
  waitingActions,
}: {
  drafts: HireDraft[];
  viewer: Viewer;
  /** The business's name for the creator's page, the creator's for the business's. */
  otherParty?: string;
  scans?: Record<string, LinkScanState>;
  waitingActions?: ReactNode;
}) {
  const newestFirst = [...drafts].sort((a, b) => b.round - a.round);
  return (
    <ol className="divide-y divide-hairline">
      {newestFirst.map((draft) => (
        <li key={draft.id} className="space-y-3 px-4 py-4 text-sm sm:px-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="font-semibold text-ink">
              Draft {draft.round}
              <span className="font-normal text-muted">
                {" "}
                · {DRAFT_STATUS_WORDS[draft.effectiveStatus]}
              </span>
            </p>
            <time dateTime={draft.createdAt} className="text-muted">
              Sent {formatDateTime(draft.createdAt)}
            </time>
          </div>

          {scans ? (
            <DeliverableLinks
              links={draft.links}
              scans={scans}
              reminder={false}
            />
          ) : (
            <ProofLinks links={draft.links} />
          )}

          {draft.caption && (
            <p className="whitespace-pre-line text-body">{draft.caption}</p>
          )}

          <p className="text-body">{stateLine(draft, viewer, otherParty)}</p>

          {draft.effectiveStatus === "changes_requested" &&
            draft.changeReasons &&
            draft.changeReasons.length > 0 && (
              <div className="rounded-xl bg-surface-soft p-3">
                <p className="font-semibold text-ink">What to change</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-body">
                  {draft.changeReasons.map((reason, index) => (
                    <li key={index}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}

          {draft.effectiveStatus === "pending_review" && waitingActions}
        </li>
      ))}
    </ol>
  );
}

/** One line on where the draft stands and what happens next, by who is reading. */
function stateLine(
  draft: HireDraft,
  viewer: Viewer,
  otherParty: string | undefined,
): string {
  const by = `${formatDateTime(draft.reviewBy)} (Lagos time)`;
  switch (draft.effectiveStatus) {
    case "pending_review":
      return viewer === "creator"
        ? `${otherParty ?? "The business"} has until ${by} to answer. If they don’t, it’s approved automatically and you can post.`
        : `Answer by ${by}. If it isn’t answered by then, it’s approved automatically and the creator can post.`;
    case "approved":
      return draft.decidedAt
        ? `Approved ${formatDateTime(draft.decidedAt)}.`
        : "Approved.";
    case "auto_approved":
      return `Not answered by ${by}, so it was approved automatically.`;
    case "changes_requested":
      return draft.decidedAt
        ? `Sent back ${formatDateTime(draft.decidedAt)}.`
        : "Sent back.";
    case "closed":
      return "This job ended before the draft was answered, so it is closed.";
  }
}
