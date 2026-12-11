import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  callbackMatches,
  connectConfigured,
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
  const all = {
    TIKTOK_CLIENT_KEY: "key",
    TIKTOK_CLIENT_SECRET: "secret",
    SOCIAL_TOKEN_KEY: "token-key",
  };

  it("is true when all three are set", () => {
    assert.equal(connectConfigured(all), true);
  });

  it("is false when any one is missing or empty", () => {
    for (const name of Object.keys(all)) {
      assert.equal(connectConfigured({ ...all, [name]: "" }), false, name);
      assert.equal(
        connectConfigured({ ...all, [name]: undefined }),
        false,
        name,
      );
    }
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
