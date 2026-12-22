// Cloudflare R2 through its S3-compatible API, signed with aws4fetch (the one
// small dependency; hand-rolled request signing is not worth the risk).
// Plain functions, no SDK; the network is injected so tests need no account.
//
// Two buckets: a public one (served through the media domain and Cloudflare's
// cache, never r2.dev) and a private one that only this server's credentials
// can reach. The private areas share a bucket under their own key prefix.

import { createHash } from "node:crypto";

import { AwsClient } from "aws4fetch";

import type { ObjectStore, StoreArea } from "./object-store.ts";

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBucket: string;
  privateBucket: string;
  /** e.g. https://media.pitchype.com, no trailing slash needed. */
  publicBaseUrl: string;
};

// S3 presigned links can't last more than a week.
const MAX_PRESIGN_SECONDS = 7 * 24 * 3600;

const AREAS: Record<StoreArea, { bucket: "public" | "private"; prefix: string }> =
  {
    public: { bucket: "public", prefix: "" },
    proof: { bucket: "private", prefix: "work-proof/" },
    campaign: { bucket: "private", prefix: "campaign-files/" },
  };

const xmlText = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, "g"))].map((m) =>
    m[1]
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&"),
  );

const xmlEscape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function createR2Store(
  config: R2Config,
  fetchFn: typeof fetch = fetch,
): ObjectStore {
  const aws = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const endpoint = `https://${config.accountId}.r2.cloudflarestorage.com`;
  const publicBase = config.publicBaseUrl.replace(/\/+$/, "");

  const place = (area: StoreArea, key: string) => {
    const { bucket, prefix } = AREAS[area];
    const name = bucket === "public" ? config.publicBucket : config.privateBucket;
    return { bucket: name, key: `${prefix}${key}`, prefix };
  };
  const objectUrl = (area: StoreArea, key: string) => {
    const p = place(area, key);
    // Keys are ours (ids and slugs), but encode each part anyway.
    const path = p.key.split("/").map(encodeURIComponent).join("/");
    return new URL(`${endpoint}/${p.bucket}/${path}`);
  };

  async function send(
    url: URL,
    init: { method: string; headers?: HeadersInit; body?: Uint8Array | string },
  ): Promise<Response> {
    const signed = await aws.sign(url, {
      method: init.method,
      headers: init.headers,
      // Uint8Array is a valid request body at runtime; the DOM typings lag.
      body: init.body as BodyInit | undefined,
    });
    return fetchFn(signed);
  }

  const failed = (what: string, response: Response) =>
    new Error(`${what} failed (${response.status})`);

  async function presign(
    url: URL,
    method: "GET" | "PUT",
    seconds: number,
    headers?: Record<string, string>,
  ): Promise<string> {
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > MAX_PRESIGN_SECONDS) {
      throw new Error("presigned lifetime must be 1 second to 7 days");
    }
    url.searchParams.set("X-Amz-Expires", String(seconds));
    const request = await aws.sign(url, {
      method,
      headers,
      aws: { signQuery: true, allHeaders: true },
    });
    return request.url;
  }

  return {
    publicUrl: (key) =>
      `${publicBase}/${key.split("/").map(encodeURIComponent).join("/")}`,

    async put(area, key, bytes, options) {
      const headers: Record<string, string> = {
        "Content-Type": options.contentType,
        // R2 supports conditional writes: this is `upsert: false`.
        "If-None-Match": "*",
      };
      if (options.cacheControl) headers["Cache-Control"] = options.cacheControl;
      const response = await send(objectUrl(area, key), {
        method: "PUT",
        headers,
        body: bytes,
      });
      if (response.status === 412) throw new Error("object already exists");
      if (!response.ok) throw failed("object upload", response);
    },

    async get(area, key) {
      const response = await send(objectUrl(area, key), { method: "GET" });
      if (response.status === 404) return null;
      if (!response.ok) throw failed("object read", response);
      return new Uint8Array(await response.arrayBuffer());
    },

    async getRange(area, key, length) {
      const response = await send(objectUrl(area, key), {
        method: "GET",
        headers: { Range: `bytes=0-${length - 1}` },
      });
      if (response.status === 404) return null;
      if (!response.ok) throw failed("object read", response);
      return new Uint8Array(await response.arrayBuffer());
    },

    async head(area, key) {
      const response = await send(objectUrl(area, key), { method: "HEAD" });
      if (response.status === 404) return null;
      if (!response.ok) throw failed("object lookup", response);
      return { bytes: Number(response.headers.get("content-length") ?? 0) };
    },

    async remove(area, keys) {
      if (keys.length === 0) return;
      const { bucket } = place(area, "");
      const body =
        "<Delete><Quiet>true</Quiet>" +
        keys
          .map((key) => `<Object><Key>${xmlEscape(place(area, key).key)}</Key></Object>`)
          .join("") +
        "</Delete>";
      const url = new URL(`${endpoint}/${bucket}`);
      url.searchParams.set("delete", "");
      const response = await send(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/xml",
          // S3's bulk delete asks for a checksum of the body. MD5 here is the
          // protocol's integrity check, not a security measure.
          "Content-MD5": createHash("md5").update(body).digest("base64"),
        },
        body,
      });
      if (!response.ok) throw failed("object delete", response);
      if (/<Error>/.test(await response.text())) {
        throw new Error("object delete failed (some keys)");
      }
    },

    async list(area, prefix) {
      const { bucket, prefix: areaPrefix } = place(area, "");
      const keys: string[] = [];
      let token: string | null = null;
      do {
        const url = new URL(`${endpoint}/${bucket}`);
        url.searchParams.set("list-type", "2");
        url.searchParams.set("prefix", `${areaPrefix}${prefix}`);
        if (token) url.searchParams.set("continuation-token", token);
        const response = await send(url, { method: "GET" });
        if (!response.ok) throw failed("object list", response);
        const xml = await response.text();
        for (const key of xmlText(xml, "Key")) {
          keys.push(key.slice(areaPrefix.length));
        }
        token =
          xmlText(xml, "IsTruncated")[0] === "true"
            ? (xmlText(xml, "NextContinuationToken")[0] ?? null)
            : null;
      } while (token);
      return keys;
    },

    async copy(area, from, to) {
      const source = place(area, from);
      const response = await send(objectUrl(area, to), {
        method: "PUT",
        headers: {
          "x-amz-copy-source": `/${source.bucket}/${source.key}`,
          "If-None-Match": "*",
        },
      });
      if (response.status === 412) throw new Error("object already exists");
      if (!response.ok) throw failed("object copy", response);
    },

    signedGetUrl(area, key, seconds, options) {
      const url = objectUrl(area, key);
      if (options?.downloadName) {
        const name = options.downloadName.replace(/["\\\r\n]/g, "");
        url.searchParams.set(
          "response-content-disposition",
          `attachment; filename="${name}"`,
        );
      }
      return presign(url, "GET", seconds);
    },

    signedPutUrl(area, key, seconds, options) {
      const headers: Record<string, string> = {
        "Content-Type": options.contentType,
      };
      if (options.bytes !== undefined) {
        headers["Content-Length"] = String(options.bytes);
      }
      return presign(objectUrl(area, key), "PUT", seconds, headers);
    },
  };
}
