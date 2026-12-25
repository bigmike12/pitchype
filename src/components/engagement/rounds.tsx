import { formatDay } from "@/lib/campaign";
import { metricsText } from "@/lib/checkpoint-words";
import { formatDateTime } from "@/lib/creator-profile";
import type { LinkScanState } from "@/lib/db/link-scans";
import type { SubmissionStatus, SubmissionView } from "@/lib/db/submissions";

import {
  RemoveAttachmentForm,
  type RemoveAttachment,
} from "@/components/campaigns/remove-attachment-form";
import { RemovedNote } from "@/components/media/removed-note";
import { VideoPlayer } from "@/components/media/video-player";
import { DeliverableLinks } from "@/components/ugc/deliverable-links";

import { ProofLinks, ProofShots } from "./proof-list";

const STATUS_WORDS: Record<SubmissionStatus, string> = {
  pending_review: "Waiting for review",
  accepted: "Accepted",
  denied: "Sent back",
  auto_accepted: "Released automatically",
};

/**
 * The rounds of proof sent in for one job, in the order given: each round's
 * number and date, its links, screenshots, video, note, and the figures and report
 * the campaign asked for, and for a round that was sent back, the reasons. Rows only (no frame): put it in a `SectionCard`.
 */
export function Rounds({
  rounds,
  linkNotes,
  ugcScans,
  removeVideo,
  pieceCount,
}: {
  rounds: SubmissionView[];
  /** Admins only: takes a creator's video off with a reason both people read. */
  removeVideo?: RemoveAttachment;
  /** Creator's page only: a line under a link, by the link. */
  linkNotes?: Record<string, string>;
  /**
   * Given on a UGC hire's business page: the delivered links are drawn as
   * previews, with what the scanners said about each (by link).
   */
  ugcScans?: Record<string, LinkScanState>;
  /**
   * UGC hires whose campaign also asks for live posts: how many leading links
   * are pieces; the rest are the creator's live posts and are drawn apart
   * under "Live posts". Left out, every link is a piece.
   */
  pieceCount?: number;
}) {
  return (
    <ol className="divide-y divide-hairline">
      {rounds.map((round, index) => (
        <li key={round.id} className="space-y-3 px-4 py-4 text-sm sm:px-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="font-semibold text-ink">
              Round {round.round}
              <span className="font-normal text-muted">
                {" "}
                · {STATUS_WORDS[round.status]}
              </span>
            </p>
            <time dateTime={round.createdAt} className="text-muted">
              {formatDateTime(round.createdAt)}
            </time>
          </div>

          {ugcScans ? (
            <>
              <DeliverableLinks
                links={round.links.slice(0, pieceCount)}
                scans={ugcScans}
                reminder={index === 0}
              />
              {pieceCount !== undefined && round.links.length > pieceCount && (
                <div className="space-y-2">
                  <p className="font-semibold text-ink">Live posts</p>
                  <DeliverableLinks
                    links={round.links.slice(pieceCount)}
                    scans={ugcScans}
                    reminder={false}
                    kind="post"
                  />
                </div>
              )}
            </>
          ) : (
            <ProofLinks links={round.links} notes={linkNotes} />
          )}
          <ProofShots files={round.files} label={`round ${round.round}`} />
          {round.video &&
            ("removed" in round.video ? (
              <RemovedNote words="Video removed" />
            ) : (
              <div>
                <VideoPlayer
                  view={round.video.view}
                  download={round.video.download}
                  name={`round ${round.round} video`}
                />
                {removeVideo && (
                  <RemoveAttachmentForm
                    action={removeVideo}
                    what="file"
                    id={round.video.id}
                    name={`round ${round.round} video`}
                    reasonLabel="Reason both people see"
                  />
                )}
              </div>
            ))}

          {round.note && (
            <p className="whitespace-pre-line text-body">{round.note}</p>
          )}

          {round.metrics && (
            <div>
              <p className="font-semibold text-ink">
                Figures reported by the creator
                {round.capturedOn
                  ? ` · captured ${formatDay(round.capturedOn)}`
                  : ""}
              </p>
              <p className="mt-1 whitespace-pre-line text-body">
                {metricsText(round.metrics)}
              </p>
            </div>
          )}

          {round.report && (
            <div>
              <p className="font-semibold text-ink">Final report</p>
              <p className="mt-1 whitespace-pre-line text-body">
                {round.report}
              </p>
            </div>
          )}

          {round.status === "denied" && round.denialReasons.length > 0 && (
            <div className="rounded-xl bg-surface-soft p-3">
              <p className="font-semibold text-ink">Why it was sent back</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-body">
                {round.denialReasons.map((reason, index) => (
                  <li key={index}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
