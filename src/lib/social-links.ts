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
