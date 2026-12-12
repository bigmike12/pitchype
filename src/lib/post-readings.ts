// Figures read from a creator's connected TikTok account for the posts they
// sent in on a hire. A post is told apart by TikTok's video ID, never by its
// address, so two addresses of one video are one post. No framework imports,
// so node tests cover it.

import { isTikTokLink, tiktokVideoId } from "./social-links.ts";
import type { OwnSocialConnection } from "./social-rows.ts";

/** One row of hire_post_figures(). */
export type PostReading = {
  postId: string;
  url: string;
  views: number;
  // Null where the platform hides the count.
  likes: number | null;
  comments: number | null;
  shares: number | null;
  readAt: string;
};

/** The latest reading of each video among `links`, in the order of the links. */
export function submittedReadings(
  links: string[],
  readings: PostReading[],
): PostReading[] {
  return [...new Set(links.map(tiktokVideoId))].flatMap((id) => {
    const newestFirst = readings
      .filter((r) => r.postId === id)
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
 * Whether a hire's unread links could still be read: it is running and the
 * creator's TikTok connection works and may list their videos.
 */
export function expectsReading(
  hireStatus: string,
  connections: Pick<OwnSocialConnection, "platform" | "status" | "scopes">[],
): boolean {
  return (
    ["in_progress", "submitted", "denied"].includes(hireStatus) &&
    connections.some(
      (c) =>
        c.platform === "tiktok" &&
        c.status === "connected" &&
        c.scopes.includes("video.list"),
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
  if (!isTikTokLink(url)) return null;
  const [reading] = submittedReadings([url], readings);
  if (reading) {
    return `Read from your account · ${readAgo(reading.readAt, now)}`;
  }
  if (!expected) return null;
  return tiktokVideoId(url) === null
    ? "Not matched to your connected account. Use the full video link."
    : "Not matched to your connected account yet";
}
