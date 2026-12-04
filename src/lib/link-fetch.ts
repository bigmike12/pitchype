// Fetches a page or picture from an address a creator typed, for a Hub link's
// thumbnail. The address is untrusted, so the fetch must never be pointed at
// this server, its network or the cloud's metadata service: only https on
// port 443, every resolved address checked (redirects included, since each
// hop resolves again inside the connection), a time limit and a size limit.
// Plain node:https, so it needs no dependency and runs on any Node host.

import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import { isIP } from "node:net";

import { isPublicAddress } from "./link-preview.ts";

/** The address is one we won't fetch, or the answer isn't one we'll read. */
export class FetchRefused extends Error {}

const MAX_REDIRECTS = 3;
// A plain name: sites see who is asking, and nothing about the creator.
const USER_AGENT = "PitchypeLinkPreview/1.0 (+https://pitchype.com)";

type LookupCallback = (
  error: Error | null,
  address?: string | LookupAddress[],
  family?: number,
) => void;

/**
 * dns.lookup, refusing a name if any of its addresses isn't public. Passed to
 * the connection itself, so the address checked is the one connected to.
 */
export function safeLookup(
  hostname: string,
  options: { all?: boolean; family?: number },
  callback: LookupCallback,
): void {
  dnsLookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (
      addresses.length === 0 ||
      addresses.some((a) => !isPublicAddress(a.address))
    ) {
      return callback(new FetchRefused(`${hostname} is not public`));
    }
    if (options.all) return callback(null, addresses);
    const wanted =
      addresses.find((a) => !options.family || a.family === options.family) ??
      addresses[0];
    callback(null, wanted.address, wanted.family);
  });
}

function checkAddress(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchRefused("not an address");
  }
  if (url.protocol !== "https:" || (url.port && url.port !== "443")) {
    throw new FetchRefused("https on port 443 only");
  }
  if (url.username || url.password) throw new FetchRefused("no credentials");
  // A literal IP never goes through the lookup, so it's checked here.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) {
    throw new FetchRefused(`${host} is not public`);
  }
  return url;
}

type Answer = {
  status: number;
  location: string | null;
  contentType: string;
  body: Buffer;
  truncated: boolean;
};

function getOnce(
  url: URL,
  maxBytes: number,
  signal: AbortSignal,
  stopAfter: string | null,
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "GET",
        lookup: safeLookup as never,
        signal,
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,image/*;q=0.9,*/*;q=0.5",
          "accept-language": "en",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = res.headers.location ?? null;
        const contentType = String(res.headers["content-type"] ?? "");
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({
            status,
            location,
            contentType,
            body: Buffer.alloc(0),
            truncated: false,
          });
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        let tail = "";
        res.on("data", (chunk: Buffer) => {
          if (truncated) return;
          size += chunk.length;
          if (size > maxBytes) {
            truncated = true;
            chunks.push(chunk.subarray(0, chunk.length - (size - maxBytes)));
            res.destroy();
            resolve({
              status,
              location,
              contentType,
              body: Buffer.concat(chunks),
              truncated,
            });
            return;
          }
          chunks.push(chunk);
          // Enough of the page has arrived: stop downloading the rest.
          if (stopAfter) {
            const seen = (tail + chunk.toString("latin1")).toLowerCase();
            if (seen.includes(stopAfter)) {
              res.destroy();
              resolve({
                status,
                location,
                contentType,
                body: Buffer.concat(chunks),
                truncated: false,
              });
              truncated = true; // ignore anything still in flight
              return;
            }
            tail = seen.slice(-stopAfter.length);
          }
        });
        res.on("end", () =>
          resolve({
            status,
            location,
            contentType,
            body: Buffer.concat(chunks),
            truncated,
          }),
        );
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/**
 * GETs a public https address, following up to 3 redirects, within
 * `timeoutMs` in all. Reads at most `maxBytes`: past that it rejects, unless
 * `keepStart` (a page's <head> is at its start, so the rest isn't needed).
 * Rejects with FetchRefused for an address it won't fetch; other errors are
 * network failures.
 */
export async function fetchPublic(
  raw: string,
  {
    maxBytes,
    timeoutMs = 5000,
    keepStart = false,
    stopAfter = null,
  }: {
    maxBytes: number;
    timeoutMs?: number;
    keepStart?: boolean;
    /** Lowercase text after which the rest isn't needed (a page's "</head>"). */
    stopAfter?: string | null;
  },
): Promise<{ url: string; contentType: string; body: Buffer }> {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = checkAddress(raw);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const answer = await getOnce(url, maxBytes, signal, stopAfter);
    if (answer.status >= 300 && answer.status < 400) {
      if (!answer.location) throw new Error(`redirect without a location`);
      url = checkAddress(new URL(answer.location, url).toString());
      continue;
    }
    if (answer.status !== 200) throw new Error(`answered ${answer.status}`);
    if (answer.truncated && !keepStart) throw new FetchRefused("too large");
    return {
      url: url.toString(),
      contentType: answer.contentType,
      body: answer.body,
    };
  }
  throw new FetchRefused("too many redirects");
}
