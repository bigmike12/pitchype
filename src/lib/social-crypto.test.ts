import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { beforeEach, describe, it } from "node:test";

import { openToken, sealToken, SocialCryptoError } from "./social-crypto.ts";

const KEY_A = randomBytes(32).toString("base64");
const KEY_B = randomBytes(32).toString("base64");

describe("sealToken / openToken", () => {
  beforeEach(() => {
    process.env.SOCIAL_TOKEN_KEY = KEY_A;
  });

  it("round-trips a token", () => {
    assert.equal(openToken(sealToken("act.abc123")), "act.abc123");
  });

  it("never stores the plain text", () => {
    const sealed = sealToken("act.abc123");
    assert.ok(!sealed.includes("act.abc123"));
    assert.match(sealed, /^v1:/);
  });

  it("uses a fresh nonce each time", () => {
    assert.notEqual(sealToken("same"), sealToken("same"));
  });

  it("refuses a changed auth tag", () => {
    const parts = sealToken("act.abc123").split(":");
    const last = parts[3]!;
    parts[3] = (last[0] === "A" ? "B" : "A") + last.slice(1);
    assert.throws(() => openToken(parts.join(":")), SocialCryptoError);
  });

  it("refuses a changed ciphertext", () => {
    const parts = sealToken("act.abc123").split(":");
    const bytes = Buffer.from(parts[2]!, "base64");
    bytes[0]! ^= 1;
    parts[2] = bytes.toString("base64");
    assert.throws(() => openToken(parts.join(":")), SocialCryptoError);
  });

  it("refuses a shortened auth tag", () => {
    const parts = sealToken("act.abc123").split(":");
    parts[3] = Buffer.from(parts[3]!, "base64")
      .subarray(0, 4)
      .toString("base64");
    assert.throws(() => openToken(parts.join(":")), SocialCryptoError);
  });

  it("refuses another key", () => {
    const sealed = sealToken("act.abc123");
    process.env.SOCIAL_TOKEN_KEY = KEY_B;
    assert.throws(() => openToken(sealed), SocialCryptoError);
  });

  it("refuses a missing or short key without echoing anything", () => {
    process.env.SOCIAL_TOKEN_KEY = "";
    assert.throws(() => sealToken("x"), SocialCryptoError);
    process.env.SOCIAL_TOKEN_KEY = randomBytes(16).toString("base64");
    assert.throws(
      () => sealToken("x"),
      (e: unknown) =>
        e instanceof SocialCryptoError && !e.message.includes("x"),
    );
  });

  it("refuses a value that isn't in the v1 format", () => {
    assert.throws(() => openToken("nonsense"), SocialCryptoError);
  });
});
