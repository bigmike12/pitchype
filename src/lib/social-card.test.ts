import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  connectNotice,
  readFailureText,
  socialCardView,
} from "./social-card.ts";
import type { OwnSocialConnection } from "./social-rows.ts";
import { INSTAGRAM_SCOPES } from "./instagram.ts";
import { YOUTUBE_SCOPE } from "./youtube.ts";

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
  sharing: false,
  ...overrides,
});

const view = (overrides: Partial<Parameters<typeof socialCardView>[0]> = {}) =>
  socialCardView({
    platform: "tiktok",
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
      canShare: true,
      sharing: false,
    });
  });

  it("shows the creator's choice about businesses seeing their figures", () => {
    const shown = view({ connection: connection({ sharing: true }) });
    assert.equal(shown?.kind === "connected" && shown.sharing, true);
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
    corrected:
      "We removed the verified badge from this handle, so it can’t be connected for now. Contact us if you think that’s wrong.",
    failed: "We couldn’t connect TikTok. Please try again.",
  };

  it("has words for every way a sign-in can fail", () => {
    for (const [outcome, message] of Object.entries(failures)) {
      assert.deepEqual(connectNotice("tiktok", outcome, false), {
        status: "error",
        message,
      });
    }
  });

  it("says it's connected only while there is a connection", () => {
    assert.deepEqual(connectNotice("tiktok", "connected", true), {
      status: "success",
      message: "TikTok connected.",
    });
    assert.equal(connectNotice("tiktok", "connected", false), null);
  });

  it("shows nothing for a value we never send", () => {
    for (const value of [undefined, "", "nonsense", "toString", ["failed"]]) {
      assert.equal(connectNotice("tiktok", value, false), null);
    }
  });
});

describe("socialCardView for YouTube", () => {
  const youtube = (
    overrides: Partial<Parameters<typeof socialCardView>[0]> = {},
  ) =>
    socialCardView({
      platform: "youtube",
      connection: connection({
        platform: "youtube",
        scopes: [YOUTUBE_SCOPE],
      }),
      platformHandle: "adacooks",
      verified: true,
      configured: true,
      ...overrides,
    });

  it("shows no card where YouTube isn't set up and nothing is connected", () => {
    assert.equal(youtube({ connection: null, configured: false }), null);
  });

  it("asks for a handle first, and offers to connect once there is one", () => {
    assert.deepEqual(youtube({ connection: null, platformHandle: null }), {
      kind: "add_handle",
    });
    assert.deepEqual(youtube({ connection: null }), { kind: "connect" });
  });

  it("shows a connected channel with an update button", () => {
    assert.deepEqual(youtube(), {
      kind: "connected",
      status: "Connected",
      handle: "adacooks",
      lastRead: "Last read on 9 Dec 2026",
      next: "update",
      canShare: false,
      sharing: false,
    });
  });

  // YouTube's rules keep its data from anyone but the creator, so the card
  // never offers to share it, whatever the stored choice says.
  it("never offers to share a YouTube channel's figures", () => {
    const shown = youtube({
      connection: connection({
        platform: "youtube",
        scopes: [YOUTUBE_SCOPE],
        sharing: true,
      }),
    });
    assert.equal(shown?.kind === "connected" && shown.canShare, false);
  });

  it("offers a reconnect when Google stopped accepting the connection", () => {
    const shown = youtube({
      connection: connection({
        platform: "youtube",
        scopes: [YOUTUBE_SCOPE],
        status: "needs_reconnect",
      }),
    });
    assert.ok(shown?.kind === "connected");
    assert.equal(shown.next, "reconnect");
    assert.equal(shown.status, "Reconnect YouTube to keep figures up to date");
  });

  it("offers a reconnect when the permission is missing", () => {
    const shown = youtube({
      connection: connection({ platform: "youtube", scopes: [] }),
    });
    assert.ok(shown?.kind === "connected");
    assert.equal(shown.next, "reconnect");
    assert.match(shown.status, /YouTube didn't share/);
  });

  it("explains a connected channel whose handle isn't verified", () => {
    const shown = youtube({ verified: false });
    assert.ok(shown?.kind === "connected");
    assert.equal(shown.next, "verify");
    assert.equal(
      shown.status,
      "Connected, but YouTube didn’t share your follower count, so your handle isn’t verified yet. Ask for a bio-code check instead.",
    );
  });

  it("keeps a connection on show with only Disconnect when not set up", () => {
    const shown = youtube({ configured: false });
    assert.ok(shown?.kind === "connected");
    assert.equal(shown.next, "none");
  });
});

describe("connectNotice for YouTube", () => {
  const failures = {
    state: "That sign-in didn’t finish. Press Connect YouTube to start again.",
    declined: "You didn’t allow access, so YouTube isn’t connected.",
    missing_scope:
      "YouTube needs permission to read your channel. Connect again and allow it.",
    account_mismatch:
      "That YouTube channel doesn’t match the handle on your profile. Check both match, then try again.",
    handle_taken: "We couldn’t verify that handle. Contact us if it’s yours.",
    elsewhere:
      "That account can’t be connected here. Contact us if it’s yours.",
    corrected:
      "We removed the verified badge from this handle, so it can’t be connected for now. Contact us if you think that’s wrong.",
    failed: "We couldn’t connect YouTube. Please try again.",
  };

  it("has words for every way a sign-in can fail", () => {
    for (const [outcome, message] of Object.entries(failures)) {
      assert.deepEqual(connectNotice("youtube", outcome, false), {
        status: "error",
        message,
      });
    }
  });

  it("says it's connected only while there is a connection", () => {
    assert.deepEqual(connectNotice("youtube", "connected", true), {
      status: "success",
      message: "YouTube connected.",
    });
    assert.equal(connectNotice("youtube", "connected", false), null);
  });

  it("shows nothing for a value we never send", () => {
    for (const value of [undefined, "", "nonsense", "toString", ["failed"]]) {
      assert.equal(connectNotice("youtube", value, false), null);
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

describe("socialCardView for Instagram", () => {
  const instagram = (
    overrides: Partial<Parameters<typeof socialCardView>[0]> = {},
  ) =>
    socialCardView({
      platform: "instagram",
      connection: connection({
        platform: "instagram",
        scopes: [...INSTAGRAM_SCOPES],
      }),
      platformHandle: "ada.cooks",
      verified: true,
      configured: true,
      ...overrides,
    });

  it("shows no card where Instagram isn't set up and nothing is connected", () => {
    assert.equal(instagram({ connection: null, configured: false }), null);
  });

  // Unlike the other two, Instagram is not offered to a creator who has no
  // Instagram on their profile, so a TikTok-only creator's cards don't grow.
  it("shows no card without an Instagram handle or a connection", () => {
    assert.equal(instagram({ connection: null, platformHandle: null }), null);
  });

  it("offers to connect once the profile has an Instagram handle", () => {
    for (const verified of [true, false]) {
      assert.deepEqual(instagram({ connection: null, verified }), {
        kind: "connect",
      });
    }
  });

  it("shows a connected account with an update button", () => {
    assert.deepEqual(instagram(), {
      kind: "connected",
      status: "Connected",
      handle: "ada.cooks",
      lastRead: "Last read on 9 Dec 2026",
      next: "update",
      canShare: true,
      sharing: false,
    });
  });

  it("offers a reconnect when Instagram stopped accepting the connection", () => {
    const shown = instagram({
      connection: connection({
        platform: "instagram",
        scopes: [...INSTAGRAM_SCOPES],
        status: "needs_reconnect",
      }),
    });
    assert.ok(shown?.kind === "connected");
    assert.equal(shown.next, "reconnect");
    assert.equal(
      shown.status,
      "Reconnect Instagram to keep figures up to date",
    );
  });

  it("offers a reconnect when the insights permission was withdrawn", () => {
    const shown = instagram({
      connection: connection({
        platform: "instagram",
        scopes: [INSTAGRAM_SCOPES[0]],
      }),
    });
    assert.ok(shown?.kind === "connected");
    assert.equal(shown.next, "reconnect");
    assert.match(shown.status, /Instagram didn't share follower and view/);
  });

  it("keeps the connection on show when the handle changed or was removed", () => {
    for (const platformHandle of ["new.handle", null]) {
      const shown = instagram({ platformHandle, verified: false });
      assert.ok(shown?.kind === "connected");
      assert.equal(shown.next, "verify");
      assert.equal(shown.handle, platformHandle);
    }
  });

  it("keeps a connection on show with only Disconnect when not set up", () => {
    const shown = instagram({ configured: false });
    assert.ok(shown?.kind === "connected");
    assert.equal(shown.next, "none");
  });

  it("leaves the TikTok and YouTube cards as they were", () => {
    // Only Instagram is hidden for want of a handle.
    for (const platform of ["tiktok", "youtube"] as const) {
      assert.deepEqual(
        socialCardView({
          platform,
          connection: null,
          platformHandle: null,
          verified: false,
          configured: true,
        }),
        { kind: "add_handle" },
      );
    }
  });
});

describe("connectNotice for Instagram", () => {
  const failures = {
    state:
      "That sign-in didn’t finish. Press Connect Instagram to start again.",
    declined: "You didn’t allow access, so Instagram isn’t connected.",
    missing_scope:
      "Instagram needs permission to read your account and its insights. Connect again and allow it.",
    account_mismatch:
      "That Instagram account doesn’t match the handle on your profile. Check both match, then try again.",
    account_type_unsupported:
      "Instagram needs a professional account. Switch in Instagram settings, then try again.",
    handle_taken: "We couldn’t verify that handle. Contact us if it’s yours.",
    elsewhere:
      "That account can’t be connected here. Contact us if it’s yours.",
    corrected:
      "We removed the verified badge from this handle, so it can’t be connected for now. Contact us if you think that’s wrong.",
    failed: "We couldn’t connect Instagram. Please try again.",
  };

  it("has words for every way a sign-in can fail", () => {
    for (const [outcome, message] of Object.entries(failures)) {
      assert.deepEqual(connectNotice("instagram", outcome, false), {
        status: "error",
        message,
      });
    }
  });

  it("says it's connected only while there is a connection", () => {
    assert.deepEqual(connectNotice("instagram", "connected", true), {
      status: "success",
      message: "Instagram connected.",
    });
    assert.equal(connectNotice("instagram", "connected", false), null);
  });

  it("never names another platform in the words for Instagram", () => {
    for (const outcome of Object.keys(failures)) {
      const message = connectNotice("instagram", outcome, false)?.message;
      assert.ok(message && !/TikTok|YouTube/.test(message), outcome);
    }
  });

  it("names the right platform in the other two", () => {
    for (const platform of ["tiktok", "youtube"] as const) {
      const name = platform === "tiktok" ? "TikTok" : "YouTube";
      for (const outcome of ["missing_scope", "account_mismatch"]) {
        const message = connectNotice(platform, outcome, false)?.message;
        assert.ok(message?.includes(name), `${platform} ${outcome}`);
        assert.ok(!message?.includes("Instagram"), `${platform} ${outcome}`);
      }
    }
  });
});

describe("readFailureText for Instagram", () => {
  it("names Instagram, its followers and its Reels", () => {
    assert.equal(
      readFailureText("needs_reconnect", "instagram"),
      "Reconnect Instagram to keep figures up to date.",
    );
    assert.equal(
      readFailureText("missing_scope", "instagram"),
      "Instagram didn’t share your follower and view figures. Reconnect and allow everything it asks for.",
    );
    assert.equal(
      readFailureText("no_follower_count", "instagram"),
      "Instagram didn’t share your follower count, so we can’t read figures yet.",
    );
    assert.equal(
      readFailureText("too_few_to_clear", "instagram"),
      "Instagram shows too few recent Reels to recheck your views. Request a recheck and we’ll look.",
    );
    assert.equal(
      readFailureText("quota", "instagram"),
      "Instagram can’t be read right now. Try again tomorrow.",
    );
  });

  // A renamed Instagram account is not the profile's handle having changed.
  it("tells a renamed account apart from a changed profile handle", () => {
    const renamed = readFailureText("not_verified", "instagram");
    const changed = readFailureText("handle_changed", "instagram");
    assert.equal(
      renamed,
      "The Instagram account you connected has a different username now. Reconnect Instagram, or update the handle on your profile to match.",
    );
    assert.equal(
      changed,
      "Your Instagram handle doesn’t match the one on your profile. Check both match, then try again.",
    );
    assert.notEqual(renamed, changed);
  });

  it("never names another platform", () => {
    for (const reason of [
      "read_too_soon",
      "needs_reconnect",
      "not_connected",
      "unavailable",
      "missing_scope",
      "handle_changed",
      "not_verified",
      "too_few_to_clear",
      "quota",
      "no_follower_count",
    ] as const) {
      const text = readFailureText(reason, "instagram");
      assert.ok(!/TikTok|YouTube/.test(text), reason);
    }
  });
});
