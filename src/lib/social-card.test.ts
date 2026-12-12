import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  connectNotice,
  readFailureText,
  socialCardView,
} from "./social-card.ts";
import type { OwnSocialConnection } from "./social-rows.ts";

const SCOPES = [
  "user.info.basic",
  "user.info.profile",
  "user.info.stats",
  "video.list",
];

const connection = (
  overrides: Partial<OwnSocialConnection> = {},
): OwnSocialConnection => ({
  platform: "tiktok",
  handle: "stale.handle",
  scopes: SCOPES,
  status: "connected",
  connectedAt: "2026-12-01T09:00:00Z",
  lastReadAt: "2026-12-09T09:00:00Z",
  lastError: null,
  ...overrides,
});

const view = (overrides: Partial<Parameters<typeof socialCardView>[0]> = {}) =>
  socialCardView({
    connection: connection(),
    platformHandle: "ada.cooks",
    verified: true,
    configured: true,
    ...overrides,
  });

describe("socialCardView", () => {
  it("asks for a TikTok handle before offering to connect", () => {
    for (const verified of [true, false]) {
      assert.deepEqual(
        view({ connection: null, platformHandle: null, verified }),
        { kind: "add_handle" },
      );
    }
  });

  // Connecting is what verifies the handle, so it can't wait for that.
  it("offers to connect a handle whether or not it is verified", () => {
    for (const verified of [true, false]) {
      assert.deepEqual(view({ connection: null, verified }), {
        kind: "connect",
      });
    }
  });

  it("shows the profile's handle, not the connection's stored one", () => {
    assert.deepEqual(view(), {
      kind: "connected",
      status: "Connected",
      handle: "ada.cooks",
      lastRead: "Last read on 9 Dec 2026",
      next: "update",
    });
  });

  it("says when nothing has been read yet", () => {
    const shown = view({ connection: connection({ lastReadAt: null }) });
    assert.equal(shown?.kind === "connected" && shown.lastRead, "Not read yet");
  });

  it("offers a reconnect when TikTok stopped accepting the connection", () => {
    const shown = view({
      connection: connection({ status: "needs_reconnect" }),
    });
    assert.ok(shown?.kind === "connected");
    assert.equal(shown.next, "reconnect");
    assert.equal(shown.status, "Reconnect TikTok to keep figures up to date");
  });

  it("offers a reconnect when a permission was declined", () => {
    const shown = view({
      connection: connection({ scopes: ["user.info.basic", "video.list"] }),
    });
    assert.ok(shown?.kind === "connected");
    assert.equal(shown.next, "reconnect");
    assert.match(shown.status, /didn't share follower and view figures/);
  });

  it("keeps the connection on show when the handle was removed or changed", () => {
    for (const platformHandle of ["new.handle", null]) {
      const shown = view({ platformHandle, verified: false });
      assert.ok(shown?.kind === "connected");
      assert.equal(shown.next, "verify");
      assert.equal(shown.handle, platformHandle);
    }
  });
});

describe("socialCardView where TikTok isn't set up", () => {
  it("shows nothing to a creator with no connection", () => {
    for (const verified of [true, false]) {
      assert.equal(
        view({ connection: null, verified, configured: false }),
        null,
      );
    }
  });

  it("keeps an existing connection on show, with nothing but Disconnect", () => {
    const cases = [
      {},
      { connection: connection({ status: "needs_reconnect" }) },
      { connection: connection({ scopes: ["user.info.basic"] }) },
      { verified: false },
    ];
    for (const overrides of cases) {
      const shown = view({ ...overrides, configured: false });
      assert.ok(shown?.kind === "connected");
      assert.equal(shown.next, "none");
    }
  });
});

describe("connectNotice", () => {
  const failures = {
    state: "That sign-in didn’t finish. Press Connect TikTok to start again.",
    declined: "You didn’t allow access, so TikTok isn’t connected.",
    missing_scope:
      "TikTok needs permission to share your profile name. Connect again and allow it.",
    account_mismatch:
      "That TikTok account doesn’t match the handle on your profile. Check both match, then try again.",
    handle_taken: "We couldn’t verify that handle. Contact us if it’s yours.",
    elsewhere:
      "That account can’t be connected here. Contact us if it’s yours.",
    failed: "We couldn’t connect TikTok. Please try again.",
  };

  it("has words for every way a sign-in can fail", () => {
    for (const [outcome, message] of Object.entries(failures)) {
      assert.deepEqual(connectNotice(outcome, false), {
        status: "error",
        message,
      });
    }
  });

  it("says it's connected only while there is a connection", () => {
    assert.deepEqual(connectNotice("connected", true), {
      status: "success",
      message: "TikTok connected.",
    });
    assert.equal(connectNotice("connected", false), null);
  });

  it("shows nothing for a value we never send", () => {
    for (const value of [undefined, "", "nonsense", "toString", ["failed"]]) {
      assert.equal(connectNotice(value, false), null);
    }
  });
});

describe("readFailureText", () => {
  const words = {
    read_too_soon: "You can update figures once a day.",
    needs_reconnect: "Reconnect TikTok to keep figures up to date.",
    not_connected: "Connect your TikTok account first.",
    unavailable: "Something went wrong. Try again.",
    missing_scope:
      "TikTok didn’t share your follower and view figures. Reconnect and allow everything it asks for.",
    handle_changed:
      "Your TikTok handle doesn’t match the one on your profile. Check both match, then try again.",
    not_verified: "Verify this account first.",
    too_few_to_clear:
      "TikTok shows too few recent videos to recheck your views. Request a recheck and we’ll look.",
    quota: "TikTok can’t be read right now. Try again tomorrow.",
    no_follower_count:
      "TikTok didn’t share your follower count, so we can’t read figures yet.",
  } as const;

  it("has words for every reason a read can fail", () => {
    for (const [reason, message] of Object.entries(words)) {
      assert.equal(readFailureText(reason as keyof typeof words), message);
    }
  });

  it("names YouTube, and says what to do about an unverified handle", () => {
    assert.equal(
      readFailureText("quota", "youtube"),
      "YouTube can’t be read right now. Try again tomorrow.",
    );
    assert.equal(
      readFailureText("no_follower_count", "youtube"),
      "YouTube didn’t share your subscriber count, so we can’t read figures yet.",
    );
    assert.equal(
      readFailureText("needs_reconnect", "youtube"),
      "Reconnect YouTube to keep figures up to date.",
    );
    assert.equal(
      readFailureText("not_verified", "youtube"),
      "Verify your YouTube handle first. If your channel hides its subscriber count, we can’t verify it by connecting.",
    );
    assert.equal(
      readFailureText("too_few_to_clear", "youtube"),
      "YouTube shows too few recent long videos to recheck your views. Request a recheck and we’ll look.",
    );
    for (const reason of Object.keys(words)) {
      const text = readFailureText(reason as keyof typeof words, "youtube");
      assert.ok(!text.includes("TikTok"), reason);
    }
  });
});
