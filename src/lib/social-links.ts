import { instagramShortcode as shortcodeIn } from "./instagram.ts";

// Reads the video ID from a TikTok link a creator submitted. Short links
// (vt.tiktok.com) are not resolved: they would need a network call.
const TIKTOK_HOSTS = new Set(["tiktok.com", "www.tiktok.com", "m.tiktok.com"]);
const TIKTOK_VIDEO_PATH = /^\/@[^/]+\/video\/(\d+)\/?$/;

/** Any link to TikTok, short links (vt., vm.) included. */
export function isTikTokLink(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return hostname === "tiktok.com" || hostname.endsWith(".tiktok.com");
  } catch {
    return false;
  }
}

export function tiktokVideoId(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !TIKTOK_HOSTS.has(parsed.hostname))
    return null;
  const match = TIKTOK_VIDEO_PATH.exec(parsed.pathname);
  return match ? match[1] : null;
}

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
]);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_SHORT_PATH = /^\/shorts\/([^/]+)\/?$/;
const YOUTU_BE_PATH = /^\/([^/]+)\/?$/;

/**
 * The 11-character video ID in a link to one YouTube video (watch, Shorts or
 * youtu.be); null for anything else: channels, playlists, other hosts, http.
 * The ID is in the address, so no network call is needed.
 */
export function youtubeVideoId(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;

  let id: string | null = null;
  if (YOUTUBE_HOSTS.has(parsed.hostname)) {
    if (/^\/watch\/?$/.test(parsed.pathname)) {
      id = parsed.searchParams.get("v");
    } else {
      id = YOUTUBE_SHORT_PATH.exec(parsed.pathname)?.[1] ?? null;
    }
  } else if (parsed.hostname === "youtu.be") {
    id = YOUTU_BE_PATH.exec(parsed.pathname)?.[1] ?? null;
  }
  return id !== null && YOUTUBE_ID.test(id) ? id : null;
}

/** A link to one YouTube video; other YouTube pages are not video links. */
export function isYoutubeLink(url: string): boolean {
  return youtubeVideoId(url) !== null;
}

const INSTAGRAM_HOSTS = new Set(["instagram.com", "www.instagram.com"]);
const INSTAGRAM_POST_PATH = /^\/(?:reel|p|tv)\//;

/**
 * The shortcode in a link to one Instagram post or Reel; null for anything
 * else. instagram.ts's extractor isn't anchored to the start of the address, so
 * the host and the start of the path are checked here first, and it is shown
 * only the path (never the query, where an address can hide another link).
 */
export function instagramShortcode(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !INSTAGRAM_HOSTS.has(parsed.hostname))
    return null;
  if (!INSTAGRAM_POST_PATH.test(parsed.pathname)) return null;
  return shortcodeIn(`https://instagram.com${parsed.pathname}`);
}

/** A link to one Instagram post or Reel. */
export function isInstagramLink(url: string): boolean {
  return instagramShortcode(url) !== null;
}
