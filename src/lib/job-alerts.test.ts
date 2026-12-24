import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import {
  alertingOnThrow,
  raiseJobAlerts,
  wholeJobFailures,
} from "./job-alerts.ts";
import type { RaiseAlert } from "./payments.ts";

const realConsoleError = console.error;
let logged: string[] = [];
let calls: string[][] = [];

beforeEach(() => {
  logged = [];
  calls = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
});

afterEach(() => {
  console.error = realConsoleError;
});

const raise: RaiseAlert = async (kind, reference, detail) => {
  calls.push([kind, reference, detail]);
};

const broken: RaiseAlert = async () => {
  throw new Error("database down");
};

test("each failed step is one alert, named by job and step", async () => {
  await raiseJobAlerts("money-checks", ["payouts", "hypes"], raise);
  assert.deepEqual(calls, [
    [
      "job_failed",
      "money-checks/payouts",
      "The money-checks job couldn’t finish this step: payouts.",
    ],
    [
      "job_failed",
      "money-checks/hypes",
      "The money-checks job couldn’t finish this step: hypes.",
    ],
  ]);
});

test("a whole job that failed is named by itself", async () => {
  await raiseJobAlerts("social-reads", [null], raise);
  assert.deepEqual(calls, [
    [
      "job_failed",
      "social-reads",
      "The social-reads job couldn’t finish its work.",
    ],
  ]);
});

test("no failed steps raise nothing", async () => {
  await raiseJobAlerts("settle-clicks", [], raise);
  assert.deepEqual(calls, []);
});

test("one alert that can't be saved doesn't stop the next", async () => {
  let first = true;
  await raiseJobAlerts(
    "money-checks",
    ["payouts", "hypes"],
    async (...args) => {
      if (first) {
        first = false;
        throw new Error("database down");
      }
      await raise(...args);
    },
  );
  assert.deepEqual(
    calls.map((call) => call[1]),
    ["money-checks/hypes"],
  );
  assert.ok(logged.some((line) => line.includes("job alert failed")));
});

test("a job that throws raises an alert and still throws its own error", async () => {
  const boom = new Error("boom");
  await assert.rejects(
    alertingOnThrow(
      "identity-checks",
      async () => {
        throw boom;
      },
      raise,
    ),
    boom,
  );
  assert.equal(calls[0][1], "identity-checks");
});

test("the job's error survives a failing alert", async () => {
  const boom = new Error("boom");
  await assert.rejects(
    alertingOnThrow(
      "identity-checks",
      async () => {
        throw boom;
      },
      broken,
    ),
    boom,
  );
});

test("a job that succeeds passes its answer through", async () => {
  assert.equal(
    await alertingOnThrow("expire-engagements", async () => 7, raise),
    7,
  );
  assert.deepEqual(calls, []);
});

test("a job with one result raises an alert only when something failed", () => {
  const { settleClicks, identityChecks, socialReads, adminSummary } =
    wholeJobFailures;
  assert.deepEqual(settleClicks({ ok: true }), []);
  assert.deepEqual(settleClicks({ ok: false }), [null]);
  assert.deepEqual(identityChecks({ errored: 0 }), []);
  assert.deepEqual(identityChecks({ errored: 1 }), [null]);
  assert.deepEqual(socialReads({ failed: 0 }), []);
  assert.deepEqual(socialReads({ failed: 2 }), [null]);
  assert.deepEqual(adminSummary({ failed: 0 }), []);
  assert.deepEqual(adminSummary({ failed: 1 }), [null]);
});
