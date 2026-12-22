// Picks the object store from environment variables (STORAGE_PROVIDER,
// `supabase` by default so local development and tests need no R2 account).
// No server-only import so the choice itself can be tested; the Supabase
// implementation is loaded only when it is used.

import type { ObjectStore } from "./object-store.ts";
import { createR2Store, type R2Config } from "./object-store-r2.ts";

type Env = Record<string, string | undefined>;

export function providerFromEnv(env: Env = process.env): "supabase" | "r2" {
  const value = env.STORAGE_PROVIDER?.trim() || "supabase";
  if (value === "supabase" || value === "r2") return value;
  throw new Error(`STORAGE_PROVIDER must be "supabase" or "r2", not "${value}".`);
}

export function r2ConfigFromEnv(env: Env = process.env): R2Config {
  const names = {
    accountId: "R2_ACCOUNT_ID",
    accessKeyId: "R2_ACCESS_KEY_ID",
    secretAccessKey: "R2_SECRET_ACCESS_KEY",
    publicBucket: "R2_PUBLIC_BUCKET",
    privateBucket: "R2_PRIVATE_BUCKET",
    publicBaseUrl: "R2_PUBLIC_BASE_URL",
  } as const;
  const missing = Object.values(names).filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing ${missing.join(", ")}. See .env.example.`);
  }
  return {
    accountId: env[names.accountId]!,
    accessKeyId: env[names.accessKeyId]!,
    secretAccessKey: env[names.secretAccessKey]!,
    publicBucket: env[names.publicBucket]!,
    privateBucket: env[names.privateBucket]!,
    publicBaseUrl: env[names.publicBaseUrl]!,
  };
}

/**
 * The permanent address of a public picture (a creator's photo, cover, …).
 * Synchronous because pages build these while rendering.
 */
export function publicObjectUrl(key: string, env: Env = process.env): string {
  if (providerFromEnv(env) === "r2") {
    const base = r2ConfigFromEnv(env).publicBaseUrl.replace(/\/+$/, "");
    return `${base}/${key}`;
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL must be set. See .env.example.");
  return `${url}/storage/v1/object/public/profile-photos/${key}`;
}

let cached: Promise<ObjectStore> | null = null;

/** The store for this process (built once). */
export function getStore(): Promise<ObjectStore> {
  cached ??= (async () => {
    if (providerFromEnv() === "r2") return createR2Store(r2ConfigFromEnv());
    const { createSupabaseStore } = await import("./object-store-supabase.ts");
    return createSupabaseStore();
  })();
  return cached;
}
