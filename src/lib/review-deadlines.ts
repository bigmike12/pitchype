// The daily review-deadline job (Stage 7; CLAUDE.md §6 rule 9): release
// submitted work the business didn't review within 7 days, remind businesses
// before the deadline, and clear proof uploads and campaign files that were
// never attached.
//
// Invariants:
//   - Safe to run twice or late: each database function only acts on what is
//     due, re-checks under its locks, and marks what it did (auto_release
//     migration).
//   - Rate-card requests nobody answered in 5 days are marked lapsed and their
//     brands told, one step after the checkpoints (lapse_rate_requests()). It
//     moves no money: nothing is paid until a request is accepted.
//   - Rehire offers nobody answered in 5 days are marked lapsed and their
//     businesses told, right after the rate-card step (lapse_rehire_offers()).
//     Same rule: no money moves, nothing is paid until an offer is accepted.
//   - Post drafts nobody answered in 3 days are approved for the business, and
//     the business is reminded once when 2 days or less are left, right after
//     the rehire step (run_draft_deadlines()). Draft deadlines send notices
//     and write a draft's own status and reminded_at only: no money, no
//     engagement status, no review deadline. A hire that isn't in progress is
//     skipped, each draft runs in its own subtransaction (a failure is
//     counted, never blocks the rest) and a repeat run adds nothing.
//   - Checkpoint notices (reminders, overdue notices, warnings) are one more
//     step after the review reminders. They only send notices and write the
//     checkpoint trail: no money, no status, no review deadline.
//   - Finished campaigns are marked `completed` after the rating reveals
//     (complete_finished_campaigns()): a status only, once every hire on an
//     open campaign has ended and nobody can be hired any more. It moves no
//     money and changes no hire.
//   - Rating reveals come after the checkpoint notices: they tell each rated
//     person once that a rating revealed by time (14 days after settling) is
//     visible, and mark it told. Notices only, nothing else changes.
//   - Stored videos are warned about and then deleted by runMediaRetention()
//     (lib/media-retention.ts) after the notification prune and before the
//     orphan clean-up. It touches only video files and notifies people; no
//     money, status or review clock.
//   - The steps run in order and one failing never stops the others: the
//     release (money) comes first, and orphan clean-up is last because
//     nothing depends on it (proof files, then campaign files). (A reminder
//     is never sent for work already past its deadline because the reminders
//     query itself excludes deadlines in the past, not because of the order.)
//   - Orphan clean-up has two parts: the database rows go first and hand back
//     their paths, then the files are deleted from the work-proof bucket (or,
//     for campaign files, the campaign-files bucket). A file that can't be
//     deleted is not retried (its row is already gone) but is reported, so
//     someone can clear it by hand.
//   - Any failed step makes the cron answer 500 so the scheduler's log shows
//     it, and so does any hire the release step couldn't settle (each is
//     rolled back on its own, the rest are still released, and the next run
//     retries it). Logs carry the step and the error class, or a count of
//     failed hires or files, never messages or paths.
//
// The database comes in through `deps`, so node tests pass fakes.

/** What the daily draft step did; `failed` counts drafts it couldn't finish (retried next run). */
export type DraftDeadlineCounts = {
  reminded: number;
  autoApproved: number;
  failed: number;
};

/** What the daily checkpoint step sent; `failed` counts hires it couldn't finish (retried next run). */
import type { MediaRetentionResult } from "./media-retention.ts";

export type CheckpointNoticeCounts = {
  reminded: number;
  overdue: number;
  warned: number;
  disputeAvailable: number;
  failed: number;
};

export type ReviewDeadlineDeps = {
  releaseOverdueSubmissions: () => Promise<{
    released: number;
    failed: number;
  }>;
  sendReviewReminders: () => Promise<number>;
  runCheckpointNotices: () => Promise<CheckpointNoticeCounts>;
  lapseRateRequests: () => Promise<number>;
  lapseRehireOffers: () => Promise<number>;
  runDraftDeadlines: () => Promise<DraftDeadlineCounts>;
  runRatingReveals: () => Promise<number>;
  completeFinishedCampaigns: () => Promise<number>;
  pruneNotifications: () => Promise<number>;
  runMediaRetention: () => Promise<MediaRetentionResult>;
  deleteOrphanProofFiles: () => Promise<string[]>;
  deleteProofObjects: (paths: string[]) => Promise<void>;
  deleteOrphanCampaignFiles: () => Promise<string[]>;
  deleteCampaignObjects: (paths: string[]) => Promise<void>;
};

/** Each count, or null when that step failed. */
export type ReviewDeadlinesResult = {
  released: number | null;
  /** Overdue hires that couldn't be released this run. */
  releaseFailed: number | null;
  reminded: number | null;
  /** Checkpoint reminders, overdue notices and warnings sent; null when the step failed. */
  checkpointNotices: CheckpointNoticeCounts | null;
  /** Rate-card requests marked lapsed this run; null when the step failed. */
  rateRequestsLapsed: number | null;
  /** Rehire offers marked lapsed this run; null when the step failed. */
  rehireOffersLapsed: number | null;
  /** Drafts auto-approved and reminders sent this run; null when the step failed. */
  draftDeadlines: DraftDeadlineCounts | null;
  /** People told a rating they received is now visible; null when the step failed. */
  ratingReveals: number | null;
  /** Open campaigns marked completed this run; null when the step failed. */
  campaignsCompleted: number | null;
  /** Old notifications deleted this run; null when the step failed. */
  notificationsPruned: number | null;
  /** Videos warned about and removed this run; null when the step failed. `failed` are retried next run. */
  mediaRetention: MediaRetentionResult | null;
  orphans: number | null;
  /** Orphan files that couldn't be deleted from storage this run. */
  proofObjectsFailed: number;
  /** Unattached campaign files removed (rows and abandoned uploads); null when the step failed. */
  campaignOrphans: number | null;
  /** Campaign files that couldn't be deleted from storage this run. */
  campaignObjectsFailed: number;
};

// Imported lazily because it loads the Supabase clients, which node tests cannot.
async function realDeps(): Promise<ReviewDeadlineDeps> {
  const submissions = await import("./db/submissions.ts");
  const checkpoints = await import("./db/checkpoints.ts");
  const rateCard = await import("./db/rate-card.ts");
  const rehire = await import("./db/rehire.ts");
  const drafts = await import("./db/drafts.ts");
  const ratings = await import("./db/ratings.ts");
  const campaigns = await import("./db/campaigns.ts");
  const notifications = await import("./db/notifications.ts");
  const media = await import("./db/media.ts");
  const campaignFiles = await import("./db/campaign-files.ts");
  const storage = await import("./storage.ts");
  return {
    releaseOverdueSubmissions: submissions.releaseOverdueSubmissions,
    sendReviewReminders: submissions.sendReviewReminders,
    runCheckpointNotices: checkpoints.runCheckpointNotices,
    lapseRateRequests: rateCard.lapseRateRequests,
    lapseRehireOffers: rehire.lapseRehireOffers,
    runDraftDeadlines: drafts.runDraftDeadlines,
    runRatingReveals: ratings.runRatingReveals,
    completeFinishedCampaigns: campaigns.completeFinishedCampaigns,
    pruneNotifications: notifications.pruneNotifications,
    runMediaRetention: media.runMediaRetentionNow,
    deleteOrphanProofFiles: submissions.deleteOrphanProofFiles,
    deleteProofObjects: storage.deleteProofObjects,
    deleteOrphanCampaignFiles: campaignFiles.deleteOrphanCampaignFiles,
    deleteCampaignObjects: storage.deleteCampaignObjects,
  };
}

/** Runs one step; null and a log line when it throws. */
async function attempt<T>(
  label: string,
  step: () => Promise<T>,
): Promise<T | null> {
  try {
    return await step();
  } catch (error) {
    console.error(label, error instanceof Error ? error.name : "NonError");
    return null;
  }
}

/** The steps that failed or couldn't finish everything, in the order they run. */
export function reviewDeadlinesFailedSteps(
  result: ReviewDeadlinesResult,
): string[] {
  const steps: [string, boolean][] = [
    [
      "releases",
      result.released === null ||
        result.releaseFailed === null ||
        result.releaseFailed > 0,
    ],
    ["reminders", result.reminded === null],
    [
      "checkpoint-notices",
      result.checkpointNotices === null || result.checkpointNotices.failed > 0,
    ],
    ["rate-requests", result.rateRequestsLapsed === null],
    ["rehire-offers", result.rehireOffersLapsed === null],
    [
      "drafts",
      result.draftDeadlines === null || result.draftDeadlines.failed > 0,
    ],
    ["rating-reveals", result.ratingReveals === null],
    ["campaign-completion", result.campaignsCompleted === null],
    ["notification-pruning", result.notificationsPruned === null],
    [
      "media-retention",
      result.mediaRetention === null || result.mediaRetention.failed > 0,
    ],
    ["proof-cleanup", result.orphans === null || result.proofObjectsFailed > 0],
    [
      "campaign-cleanup",
      result.campaignOrphans === null || result.campaignObjectsFailed > 0,
    ],
  ];
  return steps.filter(([, failed]) => failed).map(([name]) => name);
}

/** HTTP status for the cron response: 500 when any step failed. */
export function cronStatus(result: ReviewDeadlinesResult): 200 | 500 {
  return reviewDeadlinesFailedSteps(result).length > 0 ? 500 : 200;
}

export async function runReviewDeadlines(
  deps?: ReviewDeadlineDeps,
): Promise<ReviewDeadlinesResult> {
  const d = deps ?? (await realDeps());
  const release = await attempt(
    "auto-release failed",
    d.releaseOverdueSubmissions,
  );
  if (release && release.failed > 0) {
    console.error("auto-release failed for hires", release.failed);
  }
  const reminded = await attempt(
    "review reminders failed",
    d.sendReviewReminders,
  );
  const checkpointNotices = await attempt(
    "checkpoint notices failed",
    d.runCheckpointNotices,
  );
  if (checkpointNotices && checkpointNotices.failed > 0) {
    console.error(
      "checkpoint notices failed for hires",
      checkpointNotices.failed,
    );
  }
  const rateRequestsLapsed = await attempt(
    "rate request lapse failed",
    d.lapseRateRequests,
  );
  const rehireOffersLapsed = await attempt(
    "rehire offer lapse failed",
    d.lapseRehireOffers,
  );
  const draftDeadlines = await attempt(
    "draft deadlines failed",
    d.runDraftDeadlines,
  );
  if (draftDeadlines && draftDeadlines.failed > 0) {
    console.error("draft deadlines failed for drafts", draftDeadlines.failed);
  }
  const ratingReveals = await attempt(
    "rating reveals failed",
    d.runRatingReveals,
  );
  // After the release step, so a hire auto-released today counts. A status
  // only: it moves no money and changes no hire.
  const campaignsCompleted = await attempt(
    "complete finished campaigns failed",
    d.completeFinishedCampaigns,
  );
  // Housekeeping on notification rows only; it touches no money or status.
  const notificationsPruned = await attempt(
    "prune notifications failed",
    d.pruneNotifications,
  );
  const mediaRetention = await attempt(
    "media retention failed",
    d.runMediaRetention,
  );
  const orphanPaths = await attempt(
    "orphan proof files failed",
    d.deleteOrphanProofFiles,
  );
  let proofObjectsFailed = 0;
  if (orphanPaths && orphanPaths.length > 0) {
    try {
      await d.deleteProofObjects(orphanPaths);
    } catch {
      // The count only: storage errors can name paths.
      proofObjectsFailed = orphanPaths.length;
      console.error("proof file delete failed for", proofObjectsFailed);
    }
  }
  const campaignPaths = await attempt(
    "orphan campaign files failed",
    d.deleteOrphanCampaignFiles,
  );
  let campaignObjectsFailed = 0;
  if (campaignPaths && campaignPaths.length > 0) {
    try {
      await d.deleteCampaignObjects(campaignPaths);
    } catch {
      // The count only: storage errors can name paths.
      campaignObjectsFailed = campaignPaths.length;
      console.error("campaign file delete failed for", campaignObjectsFailed);
    }
  }
  return {
    released: release?.released ?? null,
    releaseFailed: release?.failed ?? null,
    reminded,
    checkpointNotices,
    rateRequestsLapsed,
    rehireOffersLapsed,
    draftDeadlines,
    ratingReveals,
    campaignsCompleted,
    notificationsPruned,
    mediaRetention,
    orphans: orphanPaths ? orphanPaths.length : null,
    proofObjectsFailed,
    campaignOrphans: campaignPaths ? campaignPaths.length : null,
    campaignObjectsFailed,
  };
}
