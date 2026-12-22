import "server-only";

// Supabase Storage behind the ObjectStore interface (object-store.ts). Deleted
// once the move to R2 is final (docs/cloudflare-migration.md, contraction).
// Server-only writes with the secret key; the buckets have no storage policies.

import { createAdminClient } from "@/lib/supabase/admin";

import type { ObjectStore, StoreArea } from "./object-store.ts";
import { publicObjectUrl } from "./object-store-select.ts";

// Created by the three bucket migrations (profile photos, submissions,
// campaign attachments).
const BUCKETS: Record<StoreArea, string> = {
  public: "profile-photos",
  proof: "work-proof",
  campaign: "campaign-files",
};

// Supabase takes the cache lifetime in seconds; callers pass a Cache-Control value.
const maxAgeSeconds = (cacheControl: string | undefined) =>
  cacheControl?.match(/max-age=(\d+)/)?.[1];

export function createSupabaseStore(): ObjectStore {
  const bucket = (area: StoreArea) =>
    createAdminClient().storage.from(BUCKETS[area]);

  // Supabase answers a missing object with statusCode "404"; a missing bucket
  // is the same code but a setup fault, not a missing object.
  const isMissing = (error: { message: string }) => {
    const status = "statusCode" in error ? error.statusCode : undefined;
    return status === "404" && !/bucket/i.test(error.message);
  };

  async function signedUrl(area: StoreArea, key: string): Promise<string> {
    const { data, error } = await bucket(area).createSignedUrl(key, 60);
    if (error) {
      if (isMissing(error)) throw new MissingObject();
      throw new Error(`object url failed: ${error.message}`);
    }
    return data.signedUrl;
  }

  return {
    publicUrl: (key) => publicObjectUrl(key),

    async put(area, key, bytes, options) {
      const { error } = await bucket(area).upload(key, bytes, {
        contentType: options.contentType,
        cacheControl: maxAgeSeconds(options.cacheControl),
        upsert: false,
      });
      if (error) throw new Error(`object upload failed: ${error.message}`);
    },

    async get(area, key) {
      const { data, error } = await bucket(area).download(key);
      if (error) {
        if (isMissing(error)) return null;
        throw new Error(`object read failed: ${error.message}`);
      }
      return new Uint8Array(await data.arrayBuffer());
    },

    async getRange(area, key, length) {
      let url: string;
      try {
        url = await signedUrl(area, key);
      } catch (error) {
        if (error instanceof MissingObject) return null;
        throw error;
      }
      const response = await fetch(url, {
        headers: { Range: `bytes=0-${length - 1}` },
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`object read failed (${response.status})`);
      return new Uint8Array(await response.arrayBuffer());
    },

    async head(area, key) {
      let url: string;
      try {
        url = await signedUrl(area, key);
      } catch (error) {
        if (error instanceof MissingObject) return null;
        throw error;
      }
      const response = await fetch(url, { method: "HEAD" });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`object lookup failed (${response.status})`);
      return { bytes: Number(response.headers.get("content-length") ?? 0) };
    },

    async remove(area, keys) {
      if (keys.length === 0) return;
      const { error } = await bucket(area).remove(keys);
      if (error) throw new Error(`object delete failed: ${error.message}`);
    },

    async list(area, prefix) {
      // Supabase lists one folder at a time and filters by a name search.
      const slash = prefix.lastIndexOf("/");
      const folder = slash === -1 ? "" : prefix.slice(0, slash);
      const search = prefix.slice(slash + 1);
      const { data, error } = await bucket(area).list(folder, {
        search,
        limit: 1000,
      });
      if (error) throw new Error(`object list failed: ${error.message}`);
      return data
        .map((file) => (folder === "" ? file.name : `${folder}/${file.name}`))
        .filter((key) => key.startsWith(prefix));
    },

    async copy(area, from, to) {
      const { error } = await bucket(area).copy(from, to);
      if (error) throw new Error(`object copy failed: ${error.message}`);
    },

    async signedGetUrl(area, key, seconds, options) {
      const { data, error } = await bucket(area).createSignedUrl(
        key,
        seconds,
        options?.downloadName ? { download: options.downloadName } : undefined,
      );
      if (error) throw new Error(`object url failed: ${error.message}`);
      return data.signedUrl;
    },

    async signedPutUrl(area, key) {
      // Supabase fixes the lifetime (2 hours) and can't pin the size or type;
      // the caller re-checks the stored object.
      const { data, error } = await bucket(area).createSignedUploadUrl(key);
      if (error) throw new Error(`upload url failed: ${error.message}`);
      return data.signedUrl;
    },
  };
}

class MissingObject extends Error {}
