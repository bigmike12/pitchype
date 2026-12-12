"use client";

import { useActionState } from "react";

import { PlatformIcon } from "@/components/creators/platform-icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-message";
// Types only: the module itself needs node:crypto.
import type { SocialCardView, SocialNotice } from "@/lib/social-card";

import {
  disconnectSocialAction,
  updateSocialFiguresAction,
  type SocialState,
} from "./actions";

/**
 * The creator's TikTok connection, above their platforms. Everything shown is
 * worked out on the server (lib/social-card.ts); this only draws it and runs
 * the two buttons. `notice` is how the last TikTok sign-in ended.
 */
export function SocialConnection({
  view,
  notice,
}: {
  view: SocialCardView;
  notice: SocialNotice | null;
}) {
  // Held here, not in the forms, so a message survives the card changing.
  const [updated, updateAction, updating] = useActionState<
    SocialState,
    FormData
  >(updateSocialFiguresAction, { status: "idle" });
  const [removed, removeAction, removing] = useActionState<
    SocialState,
    FormData
  >(disconnectSocialAction, { status: "idle" });

  return (
    <div className="mb-4 space-y-3 rounded-card panel p-4 sm:p-5">
      <div className="flex items-center gap-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-card text-ink">
          <PlatformIcon platform="tiktok" className="size-5" />
        </span>
        <h3 className="min-w-0 font-semibold text-ink">Connected TikTok</h3>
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
                : "You’ve removed TikTok from your platforms."}
            </p>
            <p className="text-sm text-muted">{view.lastRead}</p>
          </div>

          {view.next === "verify" && (
            <p className="text-sm text-body">
              We can’t read figures until your TikTok handle is verified. Verify
              it below, or disconnect.
            </p>
          )}

          <div className="flex flex-wrap gap-3">
            {view.next === "update" && (
              <form action={updateAction}>
                <input type="hidden" name="platform" value="tiktok" />
                <Button type="submit" disabled={updating || removing}>
                  {updating ? "Updating…" : "Update figures"}
                </Button>
              </form>
            )}
            {view.next === "reconnect" && (
              <ConnectLink label="Reconnect TikTok" />
            )}
            <form action={removeAction}>
              <input type="hidden" name="platform" value="tiktok" />
              <Button
                type="submit"
                variant="secondary"
                disabled={updating || removing}
              >
                {removing ? "Disconnecting…" : "Disconnect"}
              </Button>
            </form>
          </div>
          <FormMessage status={updated.status} message={updated.message} />
          <p className="text-sm text-muted">
            Disconnecting deletes the access TikTok gave us. Figures already
            read stay.
          </p>
        </>
      ) : (
        <>
          <p className="max-w-xl text-sm text-body">
            Connect your account and we’ll verify your handle and read your
            follower count and recent video views from TikTok itself, for the
            view figures businesses see. It’s optional, and you can disconnect
            at any time.
          </p>
          {view.kind === "connect" ? (
            <ConnectLink label="Connect TikTok" />
          ) : (
            <p className="text-sm font-medium text-ink">
              Add your TikTok handle first, in the TikTok card below.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function ConnectLink({ label }: { label: string }) {
  return (
    // A plain <a>, never next/link: a prefetch would overwrite the state cookie.
    <a href="/api/connect/tiktok/start" className={buttonVariants()}>
      {label}
    </a>
  );
}
