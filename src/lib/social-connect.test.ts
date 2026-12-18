import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SITE_URL } from "./site.ts";
import {
  CONNECT_COOKIES,
  callbackMatches,
  connectConfigured,
  connectCookieOptions,
  connectResultUrl,
  connectionStatusText,
  newConnectState,
  parseConnectState,
  serialiseConnectState,
} from "./social-connect.ts";

const ALL_SCOPES = [
  "user.info.basic",
  "user.info.profile",
  "user.info.stats",
  "video.list",
];

describe("connect state", () => {
  it("makes distinct base64url values", () => {
    const a = newConnectState();
    const b = newConnectState();
    assert.notEqual(a.state, b.state);
    assert.notEqual(a.verifier, b.verifier);
    assert.match(a.state, /^[A-Za-z0-9_-]{43}$/);
    assert.match(a.verifier, /^[A-Za-z0-9_-]{43}$/);
  });

  it("round-trips through the cookie value", () => {
    const s = newConnectState();
    assert.deepEqual(parseConnectState(serialiseConnectState(s)), s);
  });

  it("reads a missing or garbled cookie as no state", () => {
    assert.equal(parseConnectState(undefined), null);
    assert.equal(parseConnectState("not json"), null);
  });

  it("reads a cookie of the wrong shape as no state", () => {
    for (const value of [
      "null",
      '"abc"',
      "{}",
      '{"state":"abc"}',
      '{"verifier":"abc"}',
      '{"state":1,"verifier":"abc"}',
      '{"state":"","verifier":"abc"}',
      '{"state":"abc","verifier":""}',
    ]) {
      assert.equal(parseConnectState(value), null, value);
    }
  });
});

describe("callbackMatches", () => {
  it("accepts the state it stored", () => {
    assert.equal(callbackMatches({ state: "abc" }, "abc"), true);
  });

  it("refuses a different, missing or absent state", () => {
    assert.equal(callbackMatches({ state: "abc" }, "abd"), false);
    assert.equal(callbackMatches({ state: "abc" }, null), false);
    assert.equal(callbackMatches(null, "abc"), false);
    assert.equal(callbackMatches(null, null), false);
  });

  it("refuses a state of another length without throwing", () => {
    assert.equal(callbackMatches({ state: "abc" }, "abcd"), false);
    assert.equal(callbackMatches({ state: "abc" }, ""), false);
    // Same number of characters, different number of bytes.
    assert.equal(callbackMatches({ state: "abc" }, "abé"), false);
  });
});

describe("connectConfigured", () => {
  const tiktok = {
    TIKTOK_CLIENT_KEY: "key",
    TIKTOK_CLIENT_SECRET: "secret",
    SOCIAL_TOKEN_KEY: "token-key",
  };
  const youtube = {
    YOUTUBE_CLIENT_ID: "id",
    YOUTUBE_CLIENT_SECRET: "secret",
    SOCIAL_TOKEN_KEY: "token-key",
  };

  const instagram = {
    INSTAGRAM_CLIENT_ID: "id",
    INSTAGRAM_CLIENT_SECRET: "secret",
    SOCIAL_TOKEN_KEY: "token-key",
  };

  it("is true when all three are set", () => {
    assert.equal(connectConfigured(tiktok, "tiktok"), true);
    assert.equal(connectConfigured(youtube, "youtube"), true);
    assert.equal(connectConfigured(instagram, "instagram"), true);
  });

  it("is false when any one is missing or empty", () => {
    for (const [platform, all] of [
      ["tiktok", tiktok],
      ["youtube", youtube],
      ["instagram", instagram],
    ] as const) {
      for (const name of Object.keys(all)) {
        assert.equal(
          connectConfigured({ ...all, [name]: "" }, platform),
          false,
          `${platform} ${name}`,
        );
        assert.equal(
          connectConfigured({ ...all, [name]: undefined }, platform),
          false,
          `${platform} ${name}`,
        );
      }
    }
  });

  it("looks only at that platform's own variables", () => {
    assert.equal(connectConfigured(tiktok, "youtube"), false);
    assert.equal(connectConfigured(youtube, "tiktok"), false);
    assert.equal(connectConfigured({ ...tiktok, ...youtube }, "tiktok"), true);
    assert.equal(connectConfigured({ ...tiktok, ...youtube }, "youtube"), true);
    assert.equal(connectConfigured(tiktok, "instagram"), false);
    assert.equal(connectConfigured(youtube, "instagram"), false);
    assert.equal(connectConfigured(instagram, "tiktok"), false);
    assert.equal(connectConfigured(instagram, "youtube"), false);
  });
});

describe("the cookie and the way back to the profile", () => {
  it("names a different cookie for each platform", () => {
    assert.equal(CONNECT_COOKIES.tiktok, "pit_tiktok_connect");
    assert.equal(CONNECT_COOKIES.youtube, "pit_youtube_connect");
    assert.equal(CONNECT_COOKIES.instagram, "pit_instagram_connect");
  });

  it("keeps the state cookie from scripts and cross-site posts", () => {
    assert.deepEqual(connectCookieOptions("tiktok", 600), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/connect/tiktok",
      maxAge: 600,
    });
    assert.deepEqual(connectCookieOptions("youtube", 0), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/connect/youtube",
      maxAge: 0,
    });
  });

  it("builds a fixed address on our own site", () => {
    assert.equal(
      connectResultUrl("tiktok", "account_mismatch"),
      `${SITE_URL}/profile?tiktok=account_mismatch#platforms`,
    );
    assert.equal(
      connectResultUrl("youtube", "connected"),
      `${SITE_URL}/profile?youtube=connected#platforms`,
    );
  });
});

describe("connectionStatusText for YouTube", () => {
  const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

  it("names YouTube in each state", () => {
    assert.equal(
      connectionStatusText("needs_reconnect", [YOUTUBE_SCOPE], "youtube"),
      "Reconnect YouTube to keep figures up to date",
    );
    assert.equal(
      connectionStatusText("connected", [], "youtube"),
      "Connected, but YouTube didn't share subscriber and view figures",
    );
    assert.equal(
      connectionStatusText("connected", [YOUTUBE_SCOPE], "youtube"),
      "Connected",
    );
  });
});

describe("connectionStatusText for Instagram", () => {
  const SCOPES = [
    "instagram_business_basic",
    "instagram_business_manage_insights",
  ];

  it("names Instagram in each state", () => {
    assert.equal(
      connectionStatusText("needs_reconnect", SCOPES, "instagram"),
      "Reconnect Instagram to keep figures up to date",
    );
    assert.equal(
      connectionStatusText(
        "connected",
        ["instagram_business_basic"],
        "instagram",
      ),
      "Connected, but Instagram didn't share follower and view figures",
    );
    assert.equal(
      connectionStatusText("connected", SCOPES, "instagram"),
      "Connected",
    );
  });
});

describe("connectionStatusText", () => {
  it("says so when stats were declined", () => {
    assert.equal(
      connectionStatusText("connected", ["user.info.basic", "video.list"]),
      "Connected, but TikTok didn't share follower and view figures",
    );
  });

  it("says the same when any one of the scopes is missing", () => {
    for (const missing of ALL_SCOPES) {
      assert.equal(
        connectionStatusText(
          "connected",
          ALL_SCOPES.filter((scope) => scope !== missing),
        ),
        "Connected, but TikTok didn't share follower and view figures",
        missing,
      );
    }
  });

  it("says it's connected when all four scopes were granted", () => {
    assert.equal(connectionStatusText("connected", ALL_SCOPES), "Connected");
  });

  it("asks for a reconnect", () => {
    assert.equal(
      connectionStatusText("needs_reconnect", ["user.info.basic"]),
      "Reconnect TikTok to keep figures up to date",
    );
  });
});
