// Hub views and link clicks (Creator Hub design §7.6): who counts, the
// visitor's hash, and what the pitchype.me/l/<id> redirect does with a click.
// Pure, with the database passed in, so the decisions can be unit-tested.
// record_hub_view() and record_hub_link_click() count each visitor once per
// Lagos day.

import { createHmac } from "node:crypto";

import { classifyClient } from "./clicks.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A keyed hash of the visitor, never the IP itself. The "hub:" prefix keeps
 * it from matching the same visitor's hash on tracked campaign links.
 */
export function hubVisitorHash(
  secret: string,
  ip: string,
  userAgent: string,
): string {
  return createHmac("sha256", secret)
    .update(`hub:${ip}|${userAgent}`)
    .digest("hex");
}

/** Bots, link previews and prefetches: the same check as tracked links. */
export function isLikelyBot(method: string, headers: Headers): boolean {
  return (
    classifyClient(method, headers.get("user-agent"), {
      purpose: headers.get("purpose"),
      secPurpose: headers.get("sec-purpose"),
    }) !== "human"
  );
}

export type HubLinkDeps = {
  /** CLICK_HASH_SECRET; without it nothing is recorded. */
  secret: string | undefined;
  /**
   * record_hub_link_click(): records the click unless visitor is null, and
   * answers the link's address, or null if it isn't showing.
   */
  click: (linkId: string, visitor: string | null) => Promise<string | null>;
  log: (line: string) => void;
};

export type HubLinkResult = { status: 302; location: string } | { status: 404 };

/**
 * A click on a hub link. The visitor always reaches the link when it exists,
 * even if recording fails: a lost count is better than a broken link.
 */
export async function handleHubLinkHit(
  req: { linkId: string; method: string; ip: string; headers: Headers },
  deps: HubLinkDeps,
): Promise<HubLinkResult> {
  if (!UUID.test(req.linkId)) return { status: 404 };

  let visitor: string | null = null;
  if (!deps.secret) {
    deps.log(
      `hub link ${req.linkId}: CLICK_HASH_SECRET is not set; click not recorded`,
    );
  } else if (!isLikelyBot(req.method, req.headers)) {
    visitor = hubVisitorHash(
      deps.secret,
      req.ip,
      req.headers.get("user-agent") ?? "",
    );
  }

  let location: string | null;
  try {
    location = await deps.click(req.linkId, visitor);
  } catch {
    if (visitor === null) return { status: 404 };
    deps.log(`hub link ${req.linkId}: recording the click failed`);
    try {
      location = await deps.click(req.linkId, null);
    } catch {
      return { status: 404 };
    }
  }
  return location ? { status: 302, location } : { status: 404 };
}
