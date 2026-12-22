import assert from "node:assert/strict";
import { test } from "node:test";

import { createR2Store } from "./object-store-r2.ts";

const config = {
  accountId: "acct123",
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "secretsecretsecretsecretsecretsecret",
  publicBucket: "pitchype-media",
  privateBucket: "pitchype-private",
  publicBaseUrl: "https://media.example.test",
};

type Call = { method: string; url: URL; headers: Headers; body: unknown };

/** A store whose network is a list of canned answers; records every request. */
function storeWith(...answers: Response[]) {
  const calls: Call[] = [];
  const fetchFn = async (input: Request | string | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    calls.push({
      method: request.method,
      url: new URL(request.url),
      headers: request.headers,
      body: request.body === null ? null : await request.arrayBuffer(),
    });
    const next = answers.shift();
    if (!next) throw new Error("no canned answer left");
    return next;
  };
  return { store: createR2Store(config, fetchFn as typeof fetch), calls };
}

const ok = (body = "", status = 200, headers: HeadersInit = {}) =>
  new Response(body, { status, headers });

test("publicUrl is the media host plus the key, never an r2.dev address", () => {
  const { store } = storeWith();
  assert.equal(
    store.publicUrl("abc/1.webp"),
    "https://media.example.test/abc/1.webp",
  );
});

test("put writes to the public bucket and refuses to overwrite", async () => {
  const { store, calls } = storeWith(ok());
  await store.put("public", "abc/1.webp", Buffer.from("x"), {
    contentType: "image/webp",
    cacheControl: "public, max-age=31536000, immutable",
  });
  assert.equal(calls[0].method, "PUT");
  assert.equal(
    calls[0].url.href,
    "https://acct123.r2.cloudflarestorage.com/pitchype-media/abc/1.webp",
  );
  assert.equal(calls[0].headers.get("if-none-match"), "*");
  assert.equal(calls[0].headers.get("content-type"), "image/webp");
  assert.equal(
    calls[0].headers.get("cache-control"),
    "public, max-age=31536000, immutable",
  );
  assert.match(calls[0].headers.get("authorization") ?? "", /^AWS4-HMAC-SHA256/);
});

test("put throws when the object already exists", async () => {
  const { store } = storeWith(ok("", 412));
  await assert.rejects(
    store.put("public", "abc/1.webp", Buffer.from("x"), {
      contentType: "image/webp",
    }),
    /already exists/,
  );
});

test("private areas share one bucket under their own prefix", async () => {
  const { store, calls } = storeWith(ok(), ok());
  await store.put("proof", "owner/f.webp", Buffer.from("x"), {
    contentType: "image/webp",
  });
  await store.put("campaign", "f.jpg", Buffer.from("x"), {
    contentType: "image/jpeg",
  });
  assert.equal(
    calls[0].url.pathname,
    "/pitchype-private/work-proof/owner/f.webp",
  );
  assert.equal(calls[1].url.pathname, "/pitchype-private/campaign-files/f.jpg");
});

test("get answers null for a missing object and throws for any other failure", async () => {
  const { store } = storeWith(ok("<Error/>", 404), ok("boom", 500));
  assert.equal(await store.get("campaign", "gone.pdf"), null);
  await assert.rejects(store.get("campaign", "x.pdf"), /500/);
});

test("get returns the bytes", async () => {
  const { store } = storeWith(ok("hello"));
  const bytes = await store.get("campaign", "a.pdf");
  assert.equal(Buffer.from(bytes ?? []).toString(), "hello");
});

test("head reads the size and answers null when missing", async () => {
  const { store, calls } = storeWith(
    ok("", 200, { "content-length": "1234" }),
    ok("", 404),
  );
  assert.deepEqual(await store.head("campaign", "a.mp4"), { bytes: 1234 });
  assert.equal(calls[0].method, "HEAD");
  assert.equal(await store.head("campaign", "b.mp4"), null);
});

test("getRange asks for only the first bytes", async () => {
  const { store, calls } = storeWith(ok("abcdefghijkl", 206));
  const bytes = await store.getRange("campaign", "a.mp4", 12);
  assert.equal(calls[0].headers.get("range"), "bytes=0-11");
  assert.equal(bytes?.length, 12);
});

test("remove deletes every key in one request", async () => {
  const { store, calls } = storeWith(
    ok(
      "<DeleteResult><Deleted><Key>campaign-files/a.jpg</Key></Deleted></DeleteResult>",
    ),
  );
  await store.remove("campaign", ["a.jpg", "b.jpg"]);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url.search, "?delete=");
  const body = Buffer.from(calls[0].body as ArrayBuffer).toString();
  assert.match(body, /<Key>campaign-files\/a\.jpg<\/Key>/);
  assert.match(body, /<Key>campaign-files\/b\.jpg<\/Key>/);
});

test("remove throws when the answer reports an error for a key", async () => {
  const { store } = storeWith(
    ok(
      "<DeleteResult><Error><Key>campaign-files/a.jpg</Key><Code>InternalError</Code></Error></DeleteResult>",
    ),
  );
  await assert.rejects(store.remove("campaign", ["a.jpg"]), /delete failed/);
});

test("remove with no keys sends nothing", async () => {
  const { store, calls } = storeWith();
  await store.remove("proof", []);
  assert.equal(calls.length, 0);
});

test("list returns keys relative to the area and follows pages", async () => {
  const { store, calls } = storeWith(
    ok(
      "<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>tok</NextContinuationToken><Contents><Key>abc/link-1-1.webp</Key></Contents></ListBucketResult>",
    ),
    ok(
      "<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>abc/link-2-1.webp</Key></Contents></ListBucketResult>",
    ),
  );
  assert.deepEqual(await store.list("public", "abc/link-"), [
    "abc/link-1-1.webp",
    "abc/link-2-1.webp",
  ]);
  assert.equal(calls[0].url.searchParams.get("prefix"), "abc/link-");
  assert.equal(calls[1].url.searchParams.get("continuation-token"), "tok");
});

test("copy asks R2 to copy inside the bucket", async () => {
  const { store, calls } = storeWith(ok("<CopyObjectResult/>"));
  await store.copy("campaign", "incoming/a.mp4", "a.mp4");
  assert.equal(calls[0].method, "PUT");
  assert.equal(calls[0].url.pathname, "/pitchype-private/campaign-files/a.mp4");
  assert.equal(
    calls[0].headers.get("x-amz-copy-source"),
    "/pitchype-private/campaign-files/incoming/a.mp4",
  );
});

test("signedGetUrl is signed in the query, expires, and carries the download name", async () => {
  const { store, calls } = storeWith();
  const url = new URL(
    await store.signedGetUrl("proof", "owner/f.webp", 600, {
      downloadName: "proof.webp",
    }),
  );
  assert.equal(calls.length, 0);
  assert.equal(url.pathname, "/pitchype-private/work-proof/owner/f.webp");
  assert.equal(url.searchParams.get("X-Amz-Expires"), "600");
  assert.ok(url.searchParams.get("X-Amz-Signature"));
  assert.match(
    url.searchParams.get("response-content-disposition") ?? "",
    /attachment; filename="proof\.webp"/,
  );
});

test("signedPutUrl signs the declared type and length into the link", async () => {
  const { store } = storeWith();
  const url = new URL(
    await store.signedPutUrl("campaign", "incoming/a.mp4", 600, {
      contentType: "video/mp4",
      bytes: 5_000_000,
    }),
  );
  assert.equal(url.searchParams.get("X-Amz-Expires"), "600");
  const signed = (url.searchParams.get("X-Amz-SignedHeaders") ?? "").split(";");
  assert.ok(signed.includes("content-length"), `signed: ${signed}`);
  assert.ok(signed.includes("content-type"), `signed: ${signed}`);
});

test("a presigned link refuses a lifetime over a week", async () => {
  const { store } = storeWith();
  await assert.rejects(
    store.signedGetUrl("proof", "a", 8 * 24 * 3600),
    /lifetime/,
  );
});

test("signedPutUrl without a size signs only the type", async () => {
  const { store } = storeWith();
  const url = new URL(
    await store.signedPutUrl("campaign", "incoming/a.pdf", 600, {
      contentType: "application/pdf",
    }),
  );
  const signed = (url.searchParams.get("X-Amz-SignedHeaders") ?? "").split(";");
  assert.ok(signed.includes("content-type"));
  assert.ok(!signed.includes("content-length"));
});
