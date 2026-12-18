// Figures read from a creator's connected TikTok, YouTube or Instagram account
// for the posts they sent in on a hire. A post is told apart by its platform
// and the platform's video ID, never by its address, so two addresses of one
// video are one post. No framework imports, so node tests cover it.

import { INSTAGRAM_INSIGHTS_SCOPE } from "./instagram.ts";
import {
  instagramShortcode,
  isInstagramLink,
  isTikTokLink,
  isYoutubeLink,
  tiktokVideoId,
  youtubeVideoId,
} from "./social-links.ts";
import type { OwnSocialConnection, SocialPlatform } from "./social-rows.ts";

/** One row of hire_post_figures(). */
export type PostReading = {
  platform: SocialPlatform;
  postId: string;
  url: string;
  views: number;
  // Null where the platform hides the count or has no such count.
  likes: number | null;
  comments: number | null;
  shares: number | null;
  readAt: string;
};

/** Which platform's video a link names, and its ID; null for any other link. */
function submittedPost(
  url: string,
): { platform: SocialPlatform; id: string } | null {
  const tiktok = tiktokVideoId(url);
  if (tiktok !== null) return { platform: "tiktok", id: tiktok };
  const youtube = youtubeVideoId(url);
  if (youtube !== null) return { platform: "youtube", id: youtube };
  const instagram = instagramShortcode(url);
  if (instagram !== null) return { platform: "instagram", id: instagram };
  return null;
}

/** The latest reading of each video among `links`, in the order of the links. */
export function submittedReadings(
  links: string[],
  readings: PostReading[],
): PostReading[] {
  const seen = new Set<string>();
  return links.flatMap((link) => {
    const post = submittedPost(link);
    if (post === null || seen.has(`${post.platform}:${post.id}`)) return [];
    seen.add(`${post.platform}:${post.id}`);
    const newestFirst = readings
      .filter((r) => r.platform === post.platform && r.postId === post.id)
      .sort((a, b) => Date.parse(b.readAt) - Date.parse(a.readAt));
    return newestFirst.slice(0, 1);
  });
}

const ago = (count: number, unit: string) =>
  `${count} ${unit}${count === 1 ? "" : "s"} ago`;

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function readAgo(readAt: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(readAt)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return ago(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? ago(hours, "hour") : ago(Math.floor(hours / 24), "day");
}

/**
 * Whether a hire's unread links on `platform` could still be read: it is
 * running and the creator's connection on that platform works. TikTok must also
 * have been allowed to list their videos and Instagram to give insights;
 * YouTube has no such scope.
 */
export function expectsReading(
  platform: SocialPlatform,
  hireStatus: string,
  connections: Pick<OwnSocialConnection, "platform" | "status" | "scopes">[],
): boolean {
  return (
    ["in_progress", "submitted", "denied"].includes(hireStatus) &&
    connections.some(
      (c) =>
        c.platform === platform &&
        c.status === "connected" &&
        (platform === "youtube" ||
          c.scopes.includes(
            platform === "tiktok" ? "video.list" : INSTAGRAM_INSIGHTS_SCOPE,
          )),
    )
  );
}

/** What a creator reads under one link they sent in; null for no line. */
export function postReadLine(
  url: string,
  readings: PostReading[],
  expected: boolean,
  now: Date,
): string | null {
  if (!isTikTokLink(url) && !isYoutubeLink(url) && !isInstagramLink(url)) {
    return null;
  }
  const [reading] = submittedReadings([url], readings);
  if (reading) {
    return `Read from your account · ${readAgo(reading.readAt, now)}`;
  }
  if (!expected) return null;
  return submittedPost(url) === null
    ? "Not matched to your connected account. Use the full video link."
    : "Not matched to your connected account yet";
}
