// Pure rules for a Hub link's thumbnail: where its picture is, and which
// network addresses our server may fetch it from. The fetching is in
// link-fetch.ts and the storing in link-thumbnails.ts.

import { BlockList, isIP } from "node:net";

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function hostIs(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * A YouTube video's thumbnail, from the video id in its address (watch,
 * youtu.be, shorts, live or embed), or null. YouTube serves every video's
 * picture at a fixed address, so the video's page is never fetched.
 */
export function youtubeThumbnail(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const path = url.pathname.split("/").filter(Boolean);
  let id: string | null = null;
  if (host === "youtu.be") {
    id = path[0] ?? null;
  } else if (hostIs(host, "youtube.com")) {
    if (path[0] === "watch") id = url.searchParams.get("v");
    else if (["shorts", "live", "embed"].includes(path[0] ?? "")) {
      id = path[1] ?? null;
    }
  }
  return id && YOUTUBE_ID.test(id)
    ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
    : null;
}

// The tags pages use to name the picture shown when they're shared, best
// first. secure_url is the https copy when og:image is http.
const IMAGE_KEYS = ["og:image:secure_url", "og:image", "twitter:image"];

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
  "&lt;": "<",
  "&gt;": ">",
};

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(
    `\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3] ?? null) : null;
}

/**
 * The address of the picture a page names for sharing (Open Graph, then
 * Twitter's card), made absolute against the page; null when it names none
 * or it isn't https. Reads <meta> tags with a pattern rather than a parser:
 * a page that hides its tag from it simply gets no thumbnail.
 */
export function previewImageFromHtml(
  html: string,
  pageUrl: string,
): string | null {
  const found = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = (attribute(tag, "property") ?? attribute(tag, "name"))
      ?.trim()
      .toLowerCase();
    const content = attribute(tag, "content");
    if (key && content && IMAGE_KEYS.includes(key) && !found.has(key)) {
      found.set(key, content);
    }
  }
  for (const key of IMAGE_KEYS) {
    const raw = found
      .get(key)
      ?.replace(/&(?:amp|quot|#39|#x27|lt|gt);/g, (e) => ENTITIES[e])
      .trim();
    if (!raw) continue;
    try {
      const url = new URL(raw, pageUrl);
      if (url.protocol === "https:") return url.toString();
    } catch {
      // A broken address: try the next tag.
    }
  }
  return null;
}

// Everywhere a fetch must never reach: this machine, private networks, the
// cloud metadata service, and addresses that aren't real destinations.
const BLOCKED = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  BLOCKED.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  BLOCKED.addSubnet(net, prefix, "ipv6");
}

/** True for an address on the public internet; false for anything else. */
export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !BLOCKED.check(ip, "ipv4");
  if (family !== 6) return false;
  const lower = ip.toLowerCase();
  // An IPv4 address written as IPv6 (::ffff:a.b.c.d or ::ffff:7f00:1).
  if (lower.startsWith("::ffff:")) {
    const rest = lower.slice(7);
    if (isIP(rest) === 4) return isPublicAddress(rest);
    const parts = rest.split(":");
    if (parts.length === 2) {
      const high = parseInt(parts[0], 16);
      const low = parseInt(parts[1], 16);
      if (Number.isNaN(high) || Number.isNaN(low)) return false;
      return isPublicAddress(
        [high >> 8, high & 255, low >> 8, low & 255].join("."),
      );
    }
    return false;
  }
  return !BLOCKED.check(ip, "ipv6");
}

const RETRY_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Whether the thumbnail job should look at a link: it has never been looked
 * at, its address changed since, or nothing was found over a day ago (the
 * page may have been down). A picture found for the current address stays.
 */
export function needsThumbnailCheck(
  link: {
    url: string;
    thumbnailUrl: string | null;
    version: number | null;
    checkedAt: string | null;
  },
  now: Date,
): boolean {
  if (link.thumbnailUrl !== link.url) return true;
  if (link.version !== null) return false;
  if (link.checkedAt === null) return true;
  return now.getTime() - new Date(link.checkedAt).getTime() > RETRY_AFTER_MS;
}
