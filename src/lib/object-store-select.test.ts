import assert from "node:assert/strict";
import { test } from "node:test";

import {
  providerFromEnv,
  publicObjectUrl,
  r2ConfigFromEnv,
} from "./object-store-select.ts";

const r2Env = {
  STORAGE_PROVIDER: "r2",
  R2_ACCOUNT_ID: "acct",
  R2_ACCESS_KEY_ID: "id",
  R2_SECRET_ACCESS_KEY: "secret",
  R2_PUBLIC_BUCKET: "pub",
  R2_PRIVATE_BUCKET: "priv",
  R2_PUBLIC_BASE_URL: "https://media.example.test/",
};

test("the provider defaults to supabase", () => {
  assert.equal(providerFromEnv({}), "supabase");
  assert.equal(providerFromEnv({ STORAGE_PROVIDER: "" }), "supabase");
});

test("r2 is chosen only when asked for", () => {
  assert.equal(providerFromEnv({ STORAGE_PROVIDER: "r2" }), "r2");
});

test("an unknown provider is an error, not a quiet fallback", () => {
  assert.throws(() => providerFromEnv({ STORAGE_PROVIDER: "s3" }), /STORAGE_PROVIDER/);
});

test("r2 config names every missing variable", () => {
  assert.throws(
    () => r2ConfigFromEnv({ STORAGE_PROVIDER: "r2", R2_ACCOUNT_ID: "a" }),
    /R2_ACCESS_KEY_ID[\s\S]*R2_SECRET_ACCESS_KEY/,
  );
});

test("r2 config reads the six variables", () => {
  assert.deepEqual(r2ConfigFromEnv(r2Env), {
    accountId: "acct",
    accessKeyId: "id",
    secretAccessKey: "secret",
    publicBucket: "pub",
    privateBucket: "priv",
    publicBaseUrl: "https://media.example.test/",
  });
});

test("public URLs follow the provider", () => {
  assert.equal(
    publicObjectUrl("abc/1.webp", r2Env),
    "https://media.example.test/abc/1.webp",
  );
  assert.equal(
    publicObjectUrl("abc/1.webp", {
      NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
    }),
    "https://x.supabase.co/storage/v1/object/public/profile-photos/abc/1.webp",
  );
});
