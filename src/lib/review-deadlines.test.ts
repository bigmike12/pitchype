import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import {
  cronStatus,
  reviewDeadlinesFailedSteps,
  runReviewDeadlines,
  type ReviewDeadlineDeps,
  type ReviewDeadlinesResult,
} from "./review-deadlines.ts";

const realConsoleError = console.error;
let logged: string[] = [];

beforeEach(() => {
  logged = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
});

afterEach(() => {
  console.error = realConsoleError;
});

const NO_MEDIA = { warned: 0, removed: 0, failed: 0 };

const NO_NOTICES = {
  reminded: 0,
  overdue: 0,
  warned: 0,
  disputeAvailable: 0,
  failed: 0,
};

const NO_DRAFTS = { reminded: 0, autoApproved: 0, failed: 0 };

type Script = {
  released?: { released: number; failed: number } | Error;
  reminded?: number | Error;
  notices?: typeof NO_NOTICES | Error;
  rateRequests?: number | Error;
  rehireOffers?: number | Error;
  drafts?: typeof NO_DRAFTS | Error;
  reveals?: number | Error;
  completed?: number | Error;
  pruned?: number | Error;
  media?: typeof NO_MEDIA | Error;
  orphans?: string[] | Error;
  deleted?: Error;
  campaignOrphans?: string[] | Error;
  campaignDeleted?: Error;
};

function fakes(script: Script = {}) {
  const calls: string[] = [];
  const step =
    <T>(name: string, value: T | Error) =>
    async (): Promise<T> => {
      calls.push(name);
      await Promise.resolve();
      if (value instanceof Error) throw value;
      return value;
    };
  const deps: ReviewDeadlineDeps = {
    releaseOverdueSubmissions: step(
      "release",
      script.released ?? { released: 0, failed: 0 },
    ),
    sendReviewReminders: step("remind", script.reminded ?? 0),
    runCheckpointNotices: step("checkpoints", script.notices ?? NO_NOTICES),
    lapseRateRequests: step("rate-requests", script.rateRequests ?? 0),
    lapseRehireOffers: step("rehire-offers", script.rehireOffers ?? 0),
    runDraftDeadlines: step("draft-deadlines", script.drafts ?? NO_DRAFTS),
    runRatingReveals: step("reveals", script.reveals ?? 0),
    completeFinishedCampaigns: step("campaigns", script.completed ?? 0),
    pruneNotifications: step("prune", script.pruned ?? 0),
    runMediaRetention: step("media", script.media ?? NO_MEDIA),
    deleteOrphanProofFiles: step("orphans", script.orphans ?? []),
    deleteProofObjects: async (paths) => {
      calls.push("delete:" + paths.join(","));
      await Promise.resolve();
      if (script.deleted) throw script.deleted;
    },
    deleteOrphanCampaignFiles: step(
      "campaign-orphans",
      script.campaignOrphans ?? [],
    ),
    deleteCampaignObjects: async (paths) => {
      calls.push("campaign-delete:" + paths.join(","));
      await Promise.resolve();
      if (script.campaignDeleted) throw script.campaignDeleted;
    },
  };
  return { deps, calls };
}

test("runs release, then reminders, then orphans, and reports each count", async () => {
  const { deps, calls } = fakes({
    released: { released: 2, failed: 0 },
    reminded: 3,
    orphans: ["u1/a.webp", "u2/b.webp"],
  });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "delete:u1/a.webp,u2/b.webp",
    "campaign-orphans",
  ]);
  assert.deepEqual(result, {
    released: 2,
    releaseFailed: 0,
    reminded: 3,
    checkpointNotices: NO_NOTICES,
    rateRequestsLapsed: 0,
    rehireOffersLapsed: 0,
    draftDeadlines: NO_DRAFTS,
    ratingReveals: 0,
    campaignsCompleted: 0,
    notificationsPruned: 0,
    mediaRetention: NO_MEDIA,
    orphans: 2,
    proofObjectsFailed: 0,
    campaignOrphans: 0,
    campaignObjectsFailed: 0,
  });
  assert.equal(cronStatus(result), 200);
  assert.equal(logged.length, 0);
});

test("nothing due is a 200 with zeros", async () => {
  const { deps } = fakes();
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(result, {
    released: 0,
    releaseFailed: 0,
    reminded: 0,
    checkpointNotices: NO_NOTICES,
    rateRequestsLapsed: 0,
    rehireOffersLapsed: 0,
    draftDeadlines: NO_DRAFTS,
    ratingReveals: 0,
    campaignsCompleted: 0,
    notificationsPruned: 0,
    mediaRetention: NO_MEDIA,
    orphans: 0,
    proofObjectsFailed: 0,
    campaignOrphans: 0,
    campaignObjectsFailed: 0,
  });
  assert.equal(cronStatus(result), 200);
});

test("a failing release still sends reminders and clears orphans, and answers 500", async () => {
  const { deps, calls } = fakes({
    released: new Error("boom (XX000)"),
    reminded: 1,
    orphans: ["u1/a.webp"],
  });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "delete:u1/a.webp",
    "campaign-orphans",
  ]);
  assert.deepEqual(result, {
    released: null,
    releaseFailed: null,
    reminded: 1,
    checkpointNotices: NO_NOTICES,
    rateRequestsLapsed: 0,
    rehireOffersLapsed: 0,
    draftDeadlines: NO_DRAFTS,
    ratingReveals: 0,
    campaignsCompleted: 0,
    notificationsPruned: 0,
    mediaRetention: NO_MEDIA,
    orphans: 1,
    proofObjectsFailed: 0,
    campaignOrphans: 0,
    campaignObjectsFailed: 0,
  });
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["auto-release failed Error"]);
});

test("a failing reminder step does not stop the orphan step", async () => {
  const { deps, calls } = fakes({
    released: { released: 1, failed: 0 },
    reminded: new Error("review reminders failed (XX000)"),
    orphans: [],
  });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "campaign-orphans",
  ]);
  assert.deepEqual(result, {
    released: 1,
    releaseFailed: 0,
    reminded: null,
    checkpointNotices: NO_NOTICES,
    rateRequestsLapsed: 0,
    rehireOffersLapsed: 0,
    draftDeadlines: NO_DRAFTS,
    ratingReveals: 0,
    campaignsCompleted: 0,
    notificationsPruned: 0,
    mediaRetention: NO_MEDIA,
    orphans: 0,
    proofObjectsFailed: 0,
    campaignOrphans: 0,
    campaignObjectsFailed: 0,
  });
  assert.equal(cronStatus(result), 500);
});

test("a failing orphan step answers 500 after the money steps ran", async () => {
  const { deps } = fakes({
    released: { released: 1, failed: 0 },
    reminded: 1,
    orphans: new Error("orphan files failed (XX000)"),
  });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(result, {
    released: 1,
    releaseFailed: 0,
    reminded: 1,
    checkpointNotices: NO_NOTICES,
    rateRequestsLapsed: 0,
    rehireOffersLapsed: 0,
    draftDeadlines: NO_DRAFTS,
    ratingReveals: 0,
    campaignsCompleted: 0,
    notificationsPruned: 0,
    mediaRetention: NO_MEDIA,
    orphans: null,
    proofObjectsFailed: 0,
    campaignOrphans: 0,
    campaignObjectsFailed: 0,
  });
  assert.equal(cronStatus(result), 500);
});

test("hires that couldn't be released answer 500 with one log line of the count, after the other steps ran", async () => {
  const { deps, calls } = fakes({
    released: { released: 3, failed: 2 },
    reminded: 1,
    orphans: [],
  });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "campaign-orphans",
  ]);
  assert.deepEqual(result, {
    released: 3,
    releaseFailed: 2,
    reminded: 1,
    checkpointNotices: NO_NOTICES,
    rateRequestsLapsed: 0,
    rehireOffersLapsed: 0,
    draftDeadlines: NO_DRAFTS,
    ratingReveals: 0,
    campaignsCompleted: 0,
    notificationsPruned: 0,
    mediaRetention: NO_MEDIA,
    orphans: 0,
    proofObjectsFailed: 0,
    campaignOrphans: 0,
    campaignObjectsFailed: 0,
  });
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["auto-release failed for hires 2"]);
});

test("cronStatus is 200 only when every step worked and no hire failed", () => {
  const ok = {
    released: 1,
    releaseFailed: 0,
    reminded: 0,
    checkpointNotices: NO_NOTICES,
    rateRequestsLapsed: 0,
    rehireOffersLapsed: 0,
    draftDeadlines: NO_DRAFTS,
    ratingReveals: 0,
    campaignsCompleted: 0,
    notificationsPruned: 0,
    mediaRetention: NO_MEDIA,
    orphans: 0,
    proofObjectsFailed: 0,
    campaignOrphans: 0,
    campaignObjectsFailed: 0,
  };
  assert.equal(cronStatus(ok), 200);
  assert.equal(cronStatus({ ...ok, releaseFailed: 1 }), 500);
  assert.equal(cronStatus({ ...ok, released: null, releaseFailed: null }), 500);
  assert.equal(cronStatus({ ...ok, reminded: null }), 500);
  assert.equal(cronStatus({ ...ok, orphans: null }), 500);
  assert.equal(cronStatus({ ...ok, checkpointNotices: null }), 500);
  assert.equal(cronStatus({ ...ok, rehireOffersLapsed: null }), 500);
  assert.equal(cronStatus({ ...ok, rehireOffersLapsed: 3 }), 200);
  assert.equal(cronStatus({ ...ok, draftDeadlines: null }), 500);
  assert.equal(
    cronStatus({
      ...ok,
      draftDeadlines: { reminded: 2, autoApproved: 1, failed: 0 },
    }),
    200,
  );
  assert.equal(
    cronStatus({
      ...ok,
      draftDeadlines: { reminded: 0, autoApproved: 0, failed: 1 },
    }),
    500,
  );
  assert.equal(cronStatus({ ...ok, ratingReveals: null }), 500);
  assert.equal(cronStatus({ ...ok, campaignsCompleted: null }), 500);
  assert.equal(cronStatus({ ...ok, campaignsCompleted: 4 }), 200);
  assert.equal(cronStatus({ ...ok, notificationsPruned: null }), 500);
  assert.equal(cronStatus({ ...ok, notificationsPruned: 12 }), 200);
  assert.equal(cronStatus({ ...ok, mediaRetention: null }), 500);
  assert.equal(
    cronStatus({ ...ok, mediaRetention: { warned: 3, removed: 2, failed: 0 } }),
    200,
  );
  assert.equal(
    cronStatus({ ...ok, mediaRetention: { warned: 0, removed: 0, failed: 1 } }),
    500,
  );
  assert.equal(cronStatus({ ...ok, ratingReveals: 5 }), 200);
  assert.equal(
    cronStatus({ ...ok, checkpointNotices: { ...NO_NOTICES, failed: 1 } }),
    500,
  );
  assert.equal(
    cronStatus({
      ...ok,
      checkpointNotices: { ...NO_NOTICES, overdue: 4, warned: 2 },
    }),
    200,
  );
  assert.equal(cronStatus({ ...ok, proofObjectsFailed: 1 }), 500);
  assert.equal(cronStatus({ ...ok, campaignOrphans: null }), 500);
  assert.equal(cronStatus({ ...ok, campaignObjectsFailed: 1 }), 500);
});

test("logs carry the error class only, never its message", async () => {
  const { deps } = fakes({
    released: new TypeError("secret sk_test_SECRETVALUE"),
  });
  await runReviewDeadlines(deps);
  const text = logged.join("\n");
  assert.match(text, /TypeError/);
  assert.equal(text.includes("SECRETVALUE"), false);
});

test("files are deleted from storage only after their rows were removed, and only when there are some", async () => {
  const { deps, calls } = fakes({ orphans: ["u1/a.webp"] });
  await runReviewDeadlines(deps);
  assert.ok(calls.indexOf("orphans") < calls.indexOf("delete:u1/a.webp"));
  const none = fakes();
  await runReviewDeadlines(none.deps);
  assert.deepEqual(none.calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "campaign-orphans",
  ]);
});

test("a storage delete failure answers 500 with the count only, and the other steps still ran", async () => {
  const { deps, calls } = fakes({
    released: { released: 1, failed: 0 },
    reminded: 1,
    orphans: ["u1/secret-name.webp", "u2/other.webp"],
    deleted: new Error("could not remove u1/secret-name.webp"),
  });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "delete:u1/secret-name.webp,u2/other.webp",
    "campaign-orphans",
  ]);
  assert.deepEqual(result, {
    released: 1,
    releaseFailed: 0,
    reminded: 1,
    checkpointNotices: NO_NOTICES,
    rateRequestsLapsed: 0,
    rehireOffersLapsed: 0,
    draftDeadlines: NO_DRAFTS,
    ratingReveals: 0,
    campaignsCompleted: 0,
    notificationsPruned: 0,
    mediaRetention: NO_MEDIA,
    orphans: 2,
    proofObjectsFailed: 2,
    campaignOrphans: 0,
    campaignObjectsFailed: 0,
  });
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["proof file delete failed for 2"]);
});

test("the checkpoint step runs after the reminders, and its counts are reported", async () => {
  const notices = { ...NO_NOTICES, reminded: 2, overdue: 1 };
  const { deps, calls } = fakes({ notices });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "campaign-orphans",
  ]);
  assert.deepEqual(result.checkpointNotices, notices);
  assert.equal(cronStatus(result), 200);
});

test("a failing checkpoint step does not stop the others, and answers 500", async () => {
  const { deps, calls } = fakes({
    notices: new Error("checkpoint notices failed (XX000)"),
    orphans: ["u1/a.webp"],
  });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "delete:u1/a.webp",
    "campaign-orphans",
  ]);
  assert.equal(result.checkpointNotices, null);
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["checkpoint notices failed Error"]);
});

test("hires whose notices failed answer 500", async () => {
  const { deps } = fakes({ notices: { ...NO_NOTICES, failed: 2 } });
  const result = await runReviewDeadlines(deps);
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["checkpoint notices failed for hires 2"]);
});

test("the rating reveal step runs after the checkpoints, and its count is reported", async () => {
  const { deps, calls } = fakes({ reveals: 3 });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "campaign-orphans",
  ]);
  assert.equal(result.ratingReveals, 3);
  assert.equal(cronStatus(result), 200);
});

test("a failing rating reveal step does not stop the others, and answers 500", async () => {
  const { deps, calls } = fakes({
    released: { released: 1, failed: 0 },
    reveals: new Error("rating reveals failed (XX000)"),
    orphans: ["u1/a.webp"],
  });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "delete:u1/a.webp",
    "campaign-orphans",
  ]);
  assert.equal(result.ratingReveals, null);
  assert.equal(result.released, 1);
  assert.equal(result.orphans, 1);
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["rating reveals failed Error"]);
});

test("campaign files: paths from the database step are deleted from storage, after the proof step", async () => {
  const { deps, calls } = fakes({
    orphans: ["u1/a.webp"],
    campaignOrphans: ["incoming/x.pdf", "y.jpg"],
  });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls.slice(-4), [
    "orphans",
    "delete:u1/a.webp",
    "campaign-orphans",
    "campaign-delete:incoming/x.pdf,y.jpg",
  ]);
  assert.equal(result.campaignOrphans, 2);
  assert.equal(result.campaignObjectsFailed, 0);
  assert.equal(cronStatus(result), 200);
});

test("a campaign file storage failure answers 500 with the count only", async () => {
  const { deps } = fakes({
    campaignOrphans: ["incoming/secret.pdf", "y.jpg"],
    campaignDeleted: new Error("could not remove incoming/secret.pdf"),
  });
  const result = await runReviewDeadlines(deps);
  assert.equal(result.campaignOrphans, 2);
  assert.equal(result.campaignObjectsFailed, 2);
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["campaign file delete failed for 2"]);
});

test("a failing campaign file query answers 500, after the proof step ran", async () => {
  const { deps, calls } = fakes({
    orphans: ["u1/a.webp"],
    campaignOrphans: new Error("campaign files failed (XX000)"),
  });
  const result = await runReviewDeadlines(deps);
  assert.equal(result.campaignOrphans, null);
  assert.equal(result.campaignObjectsFailed, 0);
  assert.ok(calls.includes("delete:u1/a.webp"));
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["orphan campaign files failed Error"]);
});

test("the proof step still runs when the campaign step would fail, and the other way round", async () => {
  const proofFails = fakes({
    orphans: new Error("orphan files failed (XX000)"),
    campaignOrphans: ["y.jpg"],
  });
  const result = await runReviewDeadlines(proofFails.deps);
  assert.equal(result.orphans, null);
  assert.equal(result.campaignOrphans, 1);
  assert.ok(proofFails.calls.includes("campaign-delete:y.jpg"));
  assert.equal(cronStatus(result), 500);
});

test("the rate request step runs after the checkpoints, and its count is reported", async () => {
  const { deps, calls } = fakes({ rateRequests: 3 });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "campaign-orphans",
  ]);
  assert.equal(result.rateRequestsLapsed, 3);
  assert.equal(cronStatus(result), 200);
});

test("a failing rate request step does not stop the others, and answers 500", async () => {
  const { deps, calls } = fakes({
    rateRequests: new Error("rate requests failed (XX000)"),
    orphans: ["u1/a.webp"],
  });
  const result = await runReviewDeadlines(deps);
  assert.deepEqual(calls, [
    "release",
    "remind",
    "checkpoints",
    "rate-requests",
    "rehire-offers",
    "draft-deadlines",
    "reveals",
    "campaigns",
    "prune",
    "media",
    "orphans",
    "delete:u1/a.webp",
    "campaign-orphans",
  ]);
  assert.equal(result.rateRequestsLapsed, null);
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["rate request lapse failed Error"]);
});

test("finished campaigns are completed after the release step, and the count is reported", async () => {
  const { deps, calls } = fakes({ completed: 2 });
  const result = await runReviewDeadlines(deps);
  assert.equal(result.campaignsCompleted, 2);
  assert.ok(calls.indexOf("release") < calls.indexOf("campaigns"));
  assert.equal(cronStatus(result), 200);
});

test("a failing completion step is logged, fails the run and stops nothing else", async () => {
  const { deps, calls } = fakes({
    completed: new Error("complete campaigns failed (XX000)"),
    orphans: ["u1/a.webp"],
  });
  const result = await runReviewDeadlines(deps);
  assert.equal(result.campaignsCompleted, null);
  assert.equal(cronStatus(result), 500);
  assert.ok(calls.includes("delete:u1/a.webp"));
  assert.deepEqual(logged, ["complete finished campaigns failed Error"]);
});

test("old notifications are pruned after the campaign step, and the count is reported", async () => {
  const { deps, calls } = fakes({ pruned: 7 });
  const result = await runReviewDeadlines(deps);
  assert.equal(result.notificationsPruned, 7);
  assert.ok(calls.indexOf("campaigns") < calls.indexOf("prune"));
  assert.equal(cronStatus(result), 200);
});

test("a failing prune step is logged, fails the run and stops nothing else", async () => {
  const { deps, calls } = fakes({
    pruned: new Error("prune notifications failed (XX000)"),
    orphans: ["u1/a.webp"],
  });
  const result = await runReviewDeadlines(deps);
  assert.equal(result.notificationsPruned, null);
  assert.equal(cronStatus(result), 500);
  assert.ok(calls.includes("delete:u1/a.webp"));
  assert.deepEqual(logged, ["prune notifications failed Error"]);
});

test("the rehire offer step runs after the rate request step, and its count is reported", async () => {
  const { deps, calls } = fakes({ rehireOffers: 2 });
  const result = await runReviewDeadlines(deps);
  assert.equal(
    calls.indexOf("rehire-offers"),
    calls.indexOf("rate-requests") + 1,
  );
  assert.equal(result.rehireOffersLapsed, 2);
  assert.equal(cronStatus(result), 200);
});

test("a failing rehire offer step does not stop the others, and answers 500", async () => {
  const { deps, calls } = fakes({
    rehireOffers: new Error("rehire offer lapse failed (XX000)"),
    orphans: ["u1/a.webp"],
  });
  const result = await runReviewDeadlines(deps);
  assert.ok(calls.includes("reveals"));
  assert.ok(calls.includes("delete:u1/a.webp"));
  assert.equal(result.rehireOffersLapsed, null);
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["rehire offer lapse failed Error"]);
});

test("the draft deadline step runs right after the rehire offer step, and its counts are reported", async () => {
  const counts = { reminded: 2, autoApproved: 1, failed: 0 };
  const { deps, calls } = fakes({ drafts: counts });
  const result = await runReviewDeadlines(deps);
  assert.equal(
    calls.indexOf("draft-deadlines"),
    calls.indexOf("rehire-offers") + 1,
  );
  assert.deepEqual(result.draftDeadlines, counts);
  assert.equal(cronStatus(result), 200);
});

test("a failing draft deadline step does not stop the others, and answers 500", async () => {
  const { deps, calls } = fakes({
    drafts: new Error("draft deadlines failed (XX000)"),
    orphans: ["u1/a.webp"],
  });
  const result = await runReviewDeadlines(deps);
  assert.ok(calls.includes("reveals"));
  assert.ok(calls.includes("delete:u1/a.webp"));
  assert.equal(result.draftDeadlines, null);
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["draft deadlines failed Error"]);
});

test("drafts that failed in the database answer 500 and are logged, and the others still run", async () => {
  const { deps, calls } = fakes({
    drafts: { reminded: 0, autoApproved: 1, failed: 2 },
  });
  const result = await runReviewDeadlines(deps);
  assert.ok(calls.includes("campaigns"));
  assert.equal(cronStatus(result), 500);
  assert.deepEqual(logged, ["draft deadlines failed for drafts 2"]);
});

test("a failing media step answers 500 and the orphan steps still run", async () => {
  const { deps, calls } = fakes({ media: new Error("media (XX000)") });
  const result = await runReviewDeadlines(deps);
  assert.equal(result.mediaRetention, null);
  assert.equal(cronStatus(result), 500);
  assert.ok(calls.includes("orphans") && calls.includes("campaign-orphans"));
  assert.deepEqual(logged, ["media retention failed Error"]);
});

const HEALTHY: ReviewDeadlinesResult = {
  released: 0,
  releaseFailed: 0,
  reminded: 0,
  checkpointNotices: NO_NOTICES,
  rateRequestsLapsed: 0,
  rehireOffersLapsed: 0,
  draftDeadlines: NO_DRAFTS,
  ratingReveals: 0,
  campaignsCompleted: 0,
  notificationsPruned: 0,
  mediaRetention: NO_MEDIA,
  orphans: 0,
  proofObjectsFailed: 0,
  campaignOrphans: 0,
  campaignObjectsFailed: 0,
};

test("a healthy run names no failed step", () => {
  assert.deepEqual(reviewDeadlinesFailedSteps(HEALTHY), []);
});

test("every failed step is named once, in the order they run", () => {
  assert.deepEqual(
    reviewDeadlinesFailedSteps({
      ...HEALTHY,
      released: null,
      releaseFailed: null,
      reminded: null,
      checkpointNotices: null,
      rateRequestsLapsed: null,
      rehireOffersLapsed: null,
      draftDeadlines: null,
      ratingReveals: null,
      campaignsCompleted: null,
      notificationsPruned: null,
      mediaRetention: null,
      orphans: null,
      campaignOrphans: null,
    }),
    [
      "releases",
      "reminders",
      "checkpoint-notices",
      "rate-requests",
      "rehire-offers",
      "drafts",
      "rating-reveals",
      "campaign-completion",
      "notification-pruning",
      "media-retention",
      "proof-cleanup",
      "campaign-cleanup",
    ],
  );
});

test("a step that ran but couldn't finish everything is failed too", () => {
  assert.deepEqual(
    reviewDeadlinesFailedSteps({
      ...HEALTHY,
      releaseFailed: 2,
      proofObjectsFailed: 1,
      campaignObjectsFailed: 1,
    }),
    ["releases", "proof-cleanup", "campaign-cleanup"],
  );
});
