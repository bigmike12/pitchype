import assert from "node:assert/strict";
import { test } from "node:test";

import { fetchPublic, FetchRefused, safeLookup } from "./link-fetch.ts";

test("only https addresses on the usual port are fetched", async () => {
  for (const url of [
    "http://example.com/",
    "ftp://example.com/",
    "https://example.com:8443/",
    "not a url",
  ]) {
    await assert.rejects(
      fetchPublic(url, { maxBytes: 1000 }),
      FetchRefused,
      url,
    );
  }
});

test("an address that is a private or local IP is refused before connecting", async () => {
  for (const url of [
    "https://127.0.0.1/",
    "https://169.254.169.254/latest/meta-data/",
    "https://10.0.0.5/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
  ]) {
    await assert.rejects(
      fetchPublic(url, { maxBytes: 1000 }),
      FetchRefused,
      url,
    );
  }
});

test("a name that resolves to a private address is refused", async () => {
  // localhost resolves to 127.0.0.1 (or ::1) everywhere, with no network.
  const error = await new Promise<Error | null>((resolve) =>
    safeLookup("localhost", {}, (err) => resolve(err)),
  );
  assert.ok(error instanceof FetchRefused);
  await assert.rejects(
    fetchPublic("https://localhost/", { maxBytes: 1000 }),
    FetchRefused,
  );
});
