// Which of a hire's submitted links are the creator's own TikTok videos. No
// framework imports, so node tests cover it.

import { tiktokVideoId } from "./social-links.ts";
import type { TikTokVideo } from "./tiktok.ts";

/**
 * `ownVideos` is keyed by video ID and holds only videos TikTok says are the
 * creator's. A video is matched once, by its first link.
 */
export function matchPosts(
  links: string[],
  ownVideos: Map<string, TikTokVideo>,
): { matched: { url: string; video: TikTokVideo }[]; unmatched: string[] } {
  const matched = new Map<string, { url: string; video: TikTokVideo }>();
  const unmatched: string[] = [];
  for (const url of new Set(links)) {
    const id = tiktokVideoId(url);
    const video = id === null ? undefined : ownVideos.get(id);
    if (!video) unmatched.push(url);
    else if (!matched.has(video.id)) matched.set(video.id, { url, video });
  }
  return { matched: [...matched.values()], unmatched };
}
