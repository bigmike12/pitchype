"use client";

import { useActionState } from "react";

import { PlatformIcon } from "@/components/creators/platform-icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
import { PLATFORM_RULES } from "@/lib/creator-profile";
// Types only: the module itself needs node:crypto.
import type { SocialCardView, SocialNotice } from "@/lib/social-card";
import type { SocialPlatform } from "@/lib/social-rows";

import {
  disconnectSocialAction,
  setSocialSharingAction,
  updateSocialFiguresAction,
  type SocialState,
} from "./actions";

// What each platform lets us read, for the card's explanation.
const READS: Record<SocialPlatform, string> = {
  tiktok: "follower count and recent video views",
  youtube: "subscriber count and recent long-video views",
  instagram: "follower count and recent Reel views",
};

/**
 * One platform's connection, above the creator's platforms. Everything shown
 * is worked out on the server (lib/social-card.ts); this only draws it and
 * runs the two buttons. `notice` is how the last sign-in ended.
 */
export function SocialConnection({
  platform,
  view,
  notice,
}: {
  platform: SocialPlatform;
  view: SocialCardView;
  notice: SocialNotice | null;
}) {
  const name = PLATFORM_RULES[platform].label;
  // Held here, not in the forms, so a message survives the card changing.
  const [updated, updateAction, updating] = useActionState<
    SocialState,
    FormData
  >(updateSocialFiguresAction, { status: "idle" });
  const [removed, removeAction, removing] = useActionState<
    SocialState,
    FormData
  >(disconnectSocialAction, { status: "idle" });
  const [shared, shareAction, sharing] = useActionState<SocialState, FormData>(
    setSocialSharingAction,
    { status: "idle" },
  );

  return (
    <div className="mb-4 space-y-3 rounded-card panel p-4 sm:p-5">
      <div className="flex items-center gap-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-card text-ink">
          <PlatformIcon platform={platform} className="size-5" />
        </span>
        <h3 className="min-w-0 font-semibold text-ink">Connected {name}</h3>
      </div>

      {notice && (
        <FormMessage status={notice.status} message={notice.message} />
      )}
      <FormMessage status={removed.status} message={removed.message} />

      {view.kind === "connected" ? (
        <>
          <div>
            <p className="font-medium text-ink">{view.status}</p>
            <p className="break-all text-ink">
              {view.handle
                ? `@${view.handle}`
                : `You’ve removed ${name} from your platforms.`}
            </p>
            <p className="text-sm text-muted">{view.lastRead}</p>
          </div>

          {view.next === "verify" && platform !== "instagram" && (
            <p className="text-sm text-body">
              We can’t read figures until your {name} handle is verified. Verify
              it below, or disconnect.
            </p>
          )}
          {/* Connecting verifies an Instagram handle, so what's left is an
              account renamed or a handle changed since: reconnecting fixes it. */}
          {view.next === "verify" && platform === "instagram" && (
            <p className="text-sm text-body">
              We can’t read figures until the connected account matches the
              Instagram handle on your profile. Reconnect it, or update the
              handle below to match.
            </p>
          )}

          <div className="flex flex-wrap gap-3">
            {view.next === "update" && (
              <form action={updateAction}>
                <input type="hidden" name="platform" value={platform} />
                <Button type="submit" disabled={updating || removing}>
                  {updating ? "Updating…" : "Update figures"}
                  <span className="sr-only"> {name}</span>
                </Button>
              </form>
            )}
            {(view.next === "reconnect" ||
              (view.next === "verify" &&
                platform === "instagram" &&
                view.handle)) && (
              <ConnectLink platform={platform} label={`Reconnect ${name}`} />
            )}
            <form action={removeAction}>
              <input type="hidden" name="platform" value={platform} />
              <Button
                type="submit"
                variant="secondary"
                disabled={updating || removing}
              >
                {removing ? "Disconnecting…" : "Disconnect"}
                <span className="sr-only"> {name}</span>
              </Button>
            </form>
          </div>
          <FormMessage status={updated.status} message={updated.message} />

          {view.canShare ? (
            <div className="space-y-2 border-t border-hairline pt-3">
              <p className="font-medium text-ink">
                {view.sharing
                  ? `Businesses you work with can see your ${name} figures`
                  : `Your ${name} figures are private`}
              </p>
              <p className="max-w-xl text-sm text-body">
                {view.sharing
                  ? `Businesses that you’ve applied to, or that have hired you, see the follower count and views we read from ${name}. Stop sharing and they see only the range you reported.`
                  : `Only you see what we read from ${name}. Businesses see the follower range you reported. Share your figures and businesses that you’ve applied to, or that have hired you, can see what we read.`}
              </p>
              <form action={shareAction}>
                <input type="hidden" name="platform" value={platform} />
                <input
                  type="hidden"
                  name="allow"
                  value={view.sharing ? "false" : "true"}
                />
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={sharing || updating || removing}
                >
                  {sharing
                    ? "Saving…"
                    : view.sharing
                      ? "Stop sharing"
                      : "Share my figures"}
                  <span className="sr-only"> {name}</span>
                </Button>
              </form>
              <FormMessage status={shared.status} message={shared.message} />
            </div>
          ) : (
            <p className="text-sm text-muted">
              Only you see what we read from {name}. Businesses see the range
              you reported.
            </p>
          )}
          <p className="text-sm text-muted">
            Disconnecting deletes the access {name} gave us
            {platform === "youtube"
              ? " and the figures we read from your channel."
              : ". Figures already read stay."}
          </p>
        </>
      ) : (
        <>
          <p className="max-w-xl text-sm text-body">
            Connect your account and we’ll verify your handle and read your{" "}
            {READS[platform]} from {name} itself.
            {platform === "youtube"
              ? " Only you see what we read. "
              : " You choose whether businesses you work with see it. "}
            It’s optional, and you can disconnect at any time.
          </p>
          {view.kind === "connect" ? (
            <ConnectLink platform={platform} label={`Connect ${name}`} />
          ) : (
            <p className="text-sm font-medium text-ink">
              Add your {name} handle first, in the {name} card below.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function ConnectLink({
  platform,
  label,
}: {
  platform: SocialPlatform;
  label: string;
}) {
  return (
    // A plain <a>, never next/link: a prefetch would overwrite the state cookie.
    <a href={`/api/connect/${platform}/start`} className={buttonVariants()}>
      {label}
    </a>
  );
}
