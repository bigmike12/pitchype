"use client";

// The rate card's platform switcher: one tab per social the creator prices,
// each showing only that platform's lines, so a long card isn't one long page.
// The panels arrive already drawn by the server (RateCardList); this only
// switches between them. Tone "hub" uses the Hub page's own --hub-* tokens.

import type { ReactNode } from "react";

import { PlatformIcon } from "@/components/creators/platform-icon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Platform } from "@/lib/creator-profile";
import { cn } from "@/lib/utils";

export type PlatformGroup = {
  platform: Platform;
  label: string;
  count: number;
  panel: ReactNode;
};

export function PlatformTabs({
  groups,
  defaultPlatform,
  tone,
}: {
  groups: PlatformGroup[];
  /** The tab open first: the platform of the line a visitor arrived on. */
  defaultPlatform: Platform;
  tone: "hub" | "site";
}) {
  const hub = tone === "hub";
  return (
    <Tabs defaultValue={defaultPlatform}>
      <TabsList
        aria-label="Rate card by platform"
        className={cn(
          hub && "rounded-(--hub-radius) bg-(--hub-card) ring-(--hub-hairline)",
        )}
      >
        {groups.map((group) => (
          <TabsTrigger
            key={group.platform}
            value={group.platform}
            className={cn(
              hub &&
                "rounded-[calc(var(--hub-radius)-0.25rem)] text-(--hub-muted) hover:text-(--hub-ink) data-[state=active]:bg-(--hub-accent) data-[state=active]:text-(--hub-accent-text) data-[state=active]:shadow-none data-[state=active]:ring-0",
            )}
          >
            <PlatformIcon platform={group.platform} className="size-4" />
            {group.label}
            <span
              className={cn(
                "rounded-full px-1.5 text-xs tabular-nums",
                hub
                  ? "bg-(--hub-hairline) group-data-[state=active]:bg-white/25"
                  : "bg-surface-card group-data-[state=active]:bg-brand-lilac",
              )}
            >
              {group.count}
            </span>
          </TabsTrigger>
        ))}
      </TabsList>
      {groups.map((group) => (
        <TabsContent
          key={group.platform}
          value={group.platform}
          className="mt-3"
        >
          {group.panel}
        </TabsContent>
      ))}
    </Tabs>
  );
}
