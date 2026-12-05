// A creator's rate card as a list of lines, each with a Request link. Used on
// the Hub (tone "hub": the page's --hub-* tokens; inert in the editor's
// preview) and on the public profile (tone "site": the site's own tokens).
// Both link to the same place: the creator's profile with the line selected,
// where a brand signs in and sends the request (design §5.3).

import Link from "next/link";

import { BrandMark } from "@/components/hub/brand-logos";
import type { RateLineData } from "@/components/hub/types";
import { PlatformTabs } from "@/components/rate-card/platform-tabs";
import { PlatformIcon } from "@/components/creators/platform-icon";
import { buttonVariants } from "@/components/ui/button";
import { PLATFORM_RULES, type Platform } from "@/lib/creator-profile";
import { formatNaira } from "@/lib/money";
import { lineSummary } from "@/lib/rate-card";
import { SITE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

export function RateCardList({
  lines,
  handle,
  tone,
  mode = "public",
  highlightId,
}: {
  lines: RateLineData[];
  handle: string;
  tone: "hub" | "site";
  /** "preview" (the Hub editor): nothing is a link. */
  mode?: "public" | "preview";
  /** The line a visitor arrived on (`?line=`): drawn with a ring. */
  highlightId?: string;
}) {
  if (lines.length === 0) return null;

  // One tab per platform, in the order the creator set the card; a card for a
  // single platform is just its list.
  const platforms = [...new Set(lines.map((line) => line.platform))];
  if (platforms.length > 1) {
    const arrivedOn = lines.find((line) => line.id === highlightId)?.platform;
    return (
      <PlatformTabs
        tone={tone}
        defaultPlatform={arrivedOn ?? platforms[0]}
        groups={platforms.map((platform: Platform) => {
          const own = lines.filter((line) => line.platform === platform);
          return {
            platform,
            label: PLATFORM_RULES[platform].label,
            count: own.length,
            panel: (
              <RateLines
                lines={own}
                handle={handle}
                tone={tone}
                mode={mode}
                highlightId={highlightId}
              />
            ),
          };
        })}
      />
    );
  }
  return (
    <RateLines
      lines={lines}
      handle={handle}
      tone={tone}
      mode={mode}
      highlightId={highlightId}
    />
  );
}

function RateLines({
  lines,
  handle,
  tone,
  mode,
  highlightId,
}: {
  lines: RateLineData[];
  handle: string;
  tone: "hub" | "site";
  mode: "public" | "preview";
  highlightId?: string;
}) {
  const hub = tone === "hub";
  return (
    <ul aria-label="Rate card" className="space-y-3">
      {lines.map((line) => {
        const summary = lineSummary(line);
        const days = `${line.turnaroundDays} ${line.turnaroundDays === 1 ? "day" : "days"}`;
        const href = hub
          ? `${SITE_URL}/creators/${handle}?line=${line.id}#request`
          : `/creators/${handle}?line=${line.id}#request`;
        return (
          <li
            key={line.id}
            className={cn(
              "flex items-center gap-3 p-4",
              hub
                ? "rounded-(--hub-card-radius) border border-(--hub-hairline) bg-(--hub-card)"
                : "rounded-panel panel",
              line.id === highlightId && "ring-2 ring-brand-violet",
            )}
          >
            {hub ? (
              <BrandMark name={line.platform} size="small" />
            ) : (
              <PlatformIcon
                platform={line.platform}
                className="size-6 shrink-0 text-ink"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-semibold wrap-anywhere">{summary}</p>
              <p
                className={cn(
                  "text-sm wrap-anywhere",
                  hub ? "text-(--hub-muted)" : "text-muted",
                )}
              >
                {days}
                {line.note && ` · ${line.note}`}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              <p className="font-semibold tabular-nums">
                {formatNaira(line.priceKobo)}
              </p>
              {mode === "preview" ? (
                <span
                  className={cn(
                    "inline-flex h-9 items-center rounded-(--hub-radius) px-4 text-sm font-semibold",
                    "bg-(--hub-accent) text-(--hub-accent-text)",
                  )}
                >
                  Request
                </span>
              ) : hub ? (
                <a
                  href={href}
                  aria-label={`Request ${summary}`}
                  className="inline-flex h-9 items-center rounded-(--hub-radius) bg-(--hub-accent) px-4 text-sm font-semibold text-(--hub-accent-text)"
                >
                  Request
                </a>
              ) : (
                <Link
                  href={href}
                  aria-label={`Request ${summary}`}
                  className={buttonVariants({ size: "sm" })}
                >
                  Request
                </Link>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
