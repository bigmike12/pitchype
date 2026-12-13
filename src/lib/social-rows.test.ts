import assert from "node:assert/strict";
import test from "node:test";

import { mapOwnConnection, mapStored } from "./social-rows.ts";

const ownRow = {
  platform: "tiktok",
  handle: "ada.makes",
  scopes: ["user.info.basic", "video.list"],
  status: "connected",
  connected_at: "2026-12-11T09:00:00+00:00",
  last_read_at: null,
  last_error: null,
  sharing: false,
};

const storedRow = {
  user_id: "00000000-0000-0000-0000-000000000001",
  platform: "tiktok",
  external_id: "open-id-1",
  handle: "ada.makes",
  scopes: ["user.info.basic", "video.list"],
  status: "connected",
  access_token_enc: "sealed-access",
  refresh_token_enc: "sealed-refresh",
  access_expires_at: "2026-12-12T09:00:00+00:00",
  refresh_expires_at: "2027-12-11T09:00:00+00:00",
  last_read_at: "2026-12-11T10:00:00+00:00",
};

test("a creator's own connection carries no token, even if the row did", () => {
  const mapped = mapOwnConnection({
    ...ownRow,
    ...{ access_token_enc: "sealed-access", refresh_token_enc: "sealed" },
  });

  assert.deepEqual(mapped, {
    platform: "tiktok",
    handle: "ada.makes",
    scopes: ["user.info.basic", "video.list"],
    status: "connected",
    connectedAt: "2026-12-11T09:00:00+00:00",
    lastReadAt: null,
    lastError: null,
    sharing: false,
  });
  for (const key of Object.keys(mapped)) {
    assert.doesNotMatch(key, /token|enc/i);
  }
});

test("a stored connection has both tokens opened and no sealed value", () => {
  const opened: string[] = [];
  const mapped = mapStored(storedRow, (sealed) => {
    opened.push(sealed);
    return `opened ${sealed}`;
  });

  assert.deepEqual(opened, ["sealed-access", "sealed-refresh"]);
  assert.deepEqual(mapped, {
    userId: "00000000-0000-0000-0000-000000000001",
    platform: "tiktok",
    externalId: "open-id-1",
    handle: "ada.makes",
    scopes: ["user.info.basic", "video.list"],
    status: "connected",
    accessToken: "opened sealed-access",
    refreshToken: "opened sealed-refresh",
    accessExpiresAt: new Date("2026-12-12T09:00:00Z"),
    refreshExpiresAt: new Date("2027-12-11T09:00:00Z"),
    lastReadAt: new Date("2026-12-11T10:00:00Z"),
  });
});

test("a connection never read has no last read time", () => {
  const mapped = mapStored(
    { ...storedRow, last_read_at: null },
    (sealed) => sealed,
  );

  assert.equal(mapped.lastReadAt, null);
});

test("a status we don't know reads as needing a reconnect", () => {
  const own = mapOwnConnection({ ...ownRow, status: "paused" });
  const stored = mapStored(
    { ...storedRow, status: "paused" },
    (sealed) => sealed,
  );

  assert.equal(own.status, "needs_reconnect");
  assert.equal(stored.status, "needs_reconnect");
});

test("a YouTube connection maps like a TikTok one", () => {
  const own = mapOwnConnection({ ...ownRow, platform: "youtube" });
  assert.equal(own.platform, "youtube");
  const stored = mapStored({ ...storedRow, platform: "youtube" }, (s) => s);
  assert.equal(stored.platform, "youtube");
});
