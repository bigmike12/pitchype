import assert from "node:assert/strict";
import { test } from "node:test";

import {
  expectsReading,
  postReadLine,
  readAgo,
  submittedReadings,
  type PostReading,
} from "./post-readings.ts";

const now = new Date("2026-12-11T12:00:00Z");
const link = "https://www.tiktok.com/@ada/video/1";
const readings: PostReading[] = [
  {
    platform: "tiktok",
    postId: "1",
    url: link,
    views: 10,
    likes: 1,
    comments: 0,
    shares: 0,
    readAt: "2026-12-09T12:00:00Z",
  },
];

test("a link with a reading says it was read, and when", () => {
  for (const expected of [true, false]) {
    assert.equal(
      postReadLine(link, readings, expected, now),
      "Read from your account · 2 days ago",
    );
  }
  // Matched by video ID, so another address of the same video counts.
  assert.equal(
    postReadLine(
      "https://tiktok.com/@ada/video/1?lang=en",
      readings,
      true,
      now,
    ),
    "Read from your account · 2 days ago",
  );
});

test("a video link with no reading is not matched yet", () => {
  assert.equal(
    postReadLine("https://www.tiktok.com/@ada/video/2", readings, true, now),
    "Not matched to your connected account yet",
  );
});

test("a TikTok link with no video ID asks for the full link", () => {
  for (const short of [
    "https://vt.tiktok.com/ZSabc/",
    "https://vm.tiktok.com/ZSabc/",
    "https://www.tiktok.com/t/ZSabc/",
  ]) {
    assert.equal(
      postReadLine(short, readings, true, now),
      "Not matched to your connected account. Use the full video link.",
    );
  }
});

test("no not-matched line once nothing more will be read", () => {
  assert.equal(
    postReadLine("https://www.tiktok.com/@ada/video/2", readings, false, now),
    null,
  );
  assert.equal(
    postReadLine("https://vt.tiktok.com/ZSabc/", readings, false, now),
    null,
  );
});

test("a reading is expected only on a running hire with a working connection", () => {
  const working = {
    platform: "tiktok" as const,
    status: "connected" as const,
    scopes: ["user.info.basic", "video.list"],
  };
  for (const status of ["in_progress", "submitted", "denied"]) {
    assert.equal(expectsReading("tiktok", status, [working]), true);
  }
  for (const status of ["funded", "disputed", "accepted", "refunded"]) {
    assert.equal(expectsReading("tiktok", status, [working]), false);
  }
  assert.equal(expectsReading("tiktok", "in_progress", []), false);
  assert.equal(
    expectsReading("tiktok", "in_progress", [
      { ...working, status: "needs_reconnect" },
    ]),
    false,
  );
  // Connected, but the video list was declined: nothing will ever be read.
  assert.equal(
    expectsReading("tiktok", "in_progress", [
      { ...working, scopes: ["user.info.basic"] },
    ]),
    false,
  );
});

test("links to other sites get no line", () => {
  for (const other of [
    "https://notinstagram.com/p/abc/",
    "https://www.instagram.com/ada/",
    "https://nottiktok.com/@ada/video/1",
    "https://tiktok.com.example.test/@ada/video/1",
    "not a link",
  ]) {
    assert.equal(postReadLine(other, readings, true, now), null);
  }
});

test("how long ago a post was read", () => {
  const ago = (iso: string) => readAgo(iso, now);
  assert.equal(ago("2026-12-11T11:59:30Z"), "just now");
  // A reading stamped a moment ahead of this server's clock.
  assert.equal(ago("2026-12-11T12:00:05Z"), "just now");
  assert.equal(ago("2026-12-11T11:59:00Z"), "1 minute ago");
  assert.equal(ago("2026-12-11T11:15:00Z"), "45 minutes ago");
  assert.equal(ago("2026-12-11T11:00:00Z"), "1 hour ago");
  assert.equal(ago("2026-12-10T13:00:00Z"), "23 hours ago");
  assert.equal(ago("2026-12-10T12:00:00Z"), "1 day ago");
  assert.equal(ago("2026-12-01T12:00:00Z"), "10 days ago");
});

const yt = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const youtubeReadings: PostReading[] = [
  {
    platform: "youtube",
    postId: "dQw4w9WgXcQ",
    url: yt,
    views: 900,
    likes: null,
    comments: 4,
    shares: null,
    readAt: "2026-12-11T09:00:00Z",
  },
];

test("a YouTube link says it was read, whichever address of the video it is", () => {
  for (const url of [
    yt,
    "https://youtu.be/dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
  ]) {
    assert.equal(
      postReadLine(url, youtubeReadings, true, now),
      "Read from your account · 3 hours ago",
    );
  }
});

test("a YouTube video with no reading is not matched yet; a non-video YouTube link gets no line", () => {
  assert.equal(
    postReadLine("https://youtu.be/AAAAAAAAAAA", youtubeReadings, true, now),
    "Not matched to your connected account yet",
  );
  assert.equal(
    postReadLine("https://youtu.be/AAAAAAAAAAA", youtubeReadings, false, now),
    null,
  );
  assert.equal(
    postReadLine("https://www.youtube.com/@ada", youtubeReadings, true, now),
    null,
  );
});

test("a reading on one platform never answers a link on the other", () => {
  const sameId = "https://www.tiktok.com/@ada/video/5";
  const mixed: PostReading[] = [
    { ...readings[0], postId: "5", url: sameId },
    ...youtubeReadings,
  ];
  assert.equal(
    postReadLine(
      yt,
      [{ ...youtubeReadings[0], platform: "tiktok" }],
      true,
      now,
    ),
    "Not matched to your connected account yet",
  );
  assert.deepEqual(
    submittedReadings([sameId, yt, "https://youtu.be/dQw4w9WgXcQ"], mixed).map(
      (r) => [r.platform, r.postId],
    ),
    [
      ["tiktok", "5"],
      ["youtube", "dQw4w9WgXcQ"],
    ],
  );
});

test("a YouTube reading is expected on any working connection, with no scope condition", () => {
  const youtube = {
    platform: "youtube" as const,
    status: "connected" as const,
    scopes: [] as string[],
  };
  assert.equal(expectsReading("youtube", "in_progress", [youtube]), true);
  assert.equal(
    expectsReading("youtube", "in_progress", [
      { ...youtube, status: "needs_reconnect" },
    ]),
    false,
  );
  assert.equal(expectsReading("youtube", "accepted", [youtube]), false);
  // The other platform's connection says nothing about this one.
  const tiktok = {
    platform: "tiktok" as const,
    status: "connected" as const,
    scopes: ["video.list"],
  };
  assert.equal(expectsReading("youtube", "in_progress", [tiktok]), false);
  assert.equal(expectsReading("tiktok", "in_progress", [youtube]), false);
});

const ig = "https://www.instagram.com/reel/Abc_-1/";
const instagramReadings: PostReading[] = [
  {
    platform: "instagram",
    postId: "Abc_-1",
    url: ig,
    views: 10,
    likes: 1,
    comments: 0,
    shares: null,
    readAt: "2026-12-09T12:00:00Z",
  },
];

test("an Instagram post is found by its shortcode, however it was linked", () => {
  const post = "https://instagram.com/p/Abc_-1/?igsh=1";
  assert.equal(
    postReadLine(post, instagramReadings, false, now),
    "Read from your account · 2 days ago",
  );
  assert.deepEqual(
    submittedReadings([ig, post], instagramReadings).map((r) => r.postId),
    ["Abc_-1"],
  );
  assert.equal(
    postReadLine("https://www.instagram.com/p/Other/", [], true, now),
    "Not matched to your connected account yet",
  );
  assert.equal(postReadLine(ig, [], false, now), null);
});

test("an Instagram reading is expected only with the insights permission", () => {
  const working = {
    platform: "instagram" as const,
    status: "connected" as const,
    scopes: ["instagram_business_basic", "instagram_business_manage_insights"],
  };
  assert.equal(expectsReading("instagram", "in_progress", [working]), true);
  assert.equal(expectsReading("instagram", "accepted", [working]), false);
  assert.equal(
    expectsReading("instagram", "in_progress", [
      { ...working, scopes: ["instagram_business_basic"] },
    ]),
    false,
  );
  assert.equal(
    expectsReading("instagram", "in_progress", [
      { ...working, status: "needs_reconnect" },
    ]),
    false,
  );
  // Another platform's connection says nothing about Instagram.
  assert.equal(
    expectsReading("instagram", "in_progress", [
      { ...working, platform: "youtube" },
    ]),
    false,
  );
});
