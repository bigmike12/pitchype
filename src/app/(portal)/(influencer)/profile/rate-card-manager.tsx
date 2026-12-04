import { ArrowDown, ArrowUp } from "lucide-react";

import { PlatformIcon } from "@/components/creators/platform-icon";
import { Button } from "@/components/ui/button";
import { DELIVERABLE_KINDS, type DeliverableKind } from "@/lib/campaign";
import type { Platform } from "@/lib/creator-profile";
import type { OwnRateLine } from "@/lib/db/rate-card";
import { formatNaira } from "@/lib/money";
import { lineSummary } from "@/lib/rate-card";

import {
  moveRateLineAction,
  removeRateLineAction,
  toggleRateLineAction,
} from "./rate-card-actions";
import { AddRateLineForm, EditRateLineForm } from "./rate-card-form";

/**
 * The creator's rate card, in the order their page shows it: each line with
 * its price, a switch, move and remove buttons and its details to edit. The
 * add form follows while there's something left to offer.
 */
export function RateCardManager({
  lines,
  platforms,
}: {
  lines: OwnRateLine[];
  platforms: Platform[];
}) {
  // Every platform and kind the creator could still add a price for.
  const open = platforms.flatMap((platform) =>
    (DELIVERABLE_KINDS[platform] as readonly DeliverableKind[])
      .filter(
        (kind) =>
          !lines.some((l) => l.platform === platform && l.kind === kind),
      )
      .map((kind) => ({ platform, kind })),
  );

  return (
    <div className="space-y-6">
      {lines.length === 0 ? (
        <p className="text-sm text-muted">
          Add what you offer and brands can request it from your page.
        </p>
      ) : (
        <ol className="divide-y divide-hairline rounded-card ring-1 ring-hairline">
          {lines.map((line, index) => (
            <li key={line.id} className="p-4">
              <div className="flex items-start gap-3">
                <PlatformIcon
                  platform={line.platform}
                  className="mt-0.5 size-5 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">
                    {lineSummary(line)}
                    <span className="ml-2 font-normal text-muted">
                      {formatNaira(line.priceKobo)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-sm text-muted">
                    {line.turnaroundDays}{" "}
                    {line.turnaroundDays === 1 ? "day" : "days"} to deliver
                    {line.note && ` · ${line.note}`}
                  </p>
                  <p
                    className={
                      line.active
                        ? "mt-1 text-sm font-medium text-brand-green"
                        : "mt-1 text-sm font-medium text-muted"
                    }
                  >
                    {line.active ? "On your page" : "Switched off"}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <form action={toggleRateLineAction}>
                  <input type="hidden" name="lineId" value={line.id} />
                  <input
                    type="hidden"
                    name="active"
                    value={line.active ? "false" : "true"}
                  />
                  <Button type="submit" variant="secondary" size="sm">
                    {line.active ? "Switch off" : "Switch on"}
                  </Button>
                </form>
                <form action={moveRateLineAction}>
                  <input type="hidden" name="lineId" value={line.id} />
                  <input type="hidden" name="direction" value="up" />
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={index === 0}
                  >
                    <ArrowUp aria-hidden="true" />
                    Earlier
                  </Button>
                </form>
                <form action={moveRateLineAction}>
                  <input type="hidden" name="lineId" value={line.id} />
                  <input type="hidden" name="direction" value="down" />
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={index === lines.length - 1}
                  >
                    <ArrowDown aria-hidden="true" />
                    Later
                  </Button>
                </form>
                <form action={removeRateLineAction}>
                  <input type="hidden" name="lineId" value={line.id} />
                  <Button type="submit" variant="ghost" size="sm">
                    Remove
                  </Button>
                </form>
              </div>

              <details className="group mt-3">
                <summary className="link inline-flex min-h-11 cursor-pointer items-center text-sm lg:min-h-8">
                  Edit price and details
                </summary>
                <div className="mt-3 rounded-card bg-canvas p-4 ring-1 ring-hairline">
                  <EditRateLineForm line={line} />
                </div>
              </details>
            </li>
          ))}
        </ol>
      )}

      {platforms.length === 0 ? (
        <p className="text-sm text-muted">
          Add an account on the{" "}
          <a href="#accounts" className="link">
            Platforms tab
          </a>{" "}
          first. Each price is for one of your accounts.
        </p>
      ) : open.length > 0 ? (
        <div
          className={
            lines.length > 0 ? "border-t border-hairline pt-6" : undefined
          }
        >
          <h3 className="font-semibold text-ink">
            {lines.length === 0 ? "Add your first price" : "Add another price"}
          </h3>
          <div className="mt-4">
            <AddRateLineForm open={open} lineCount={lines.length} />
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted">
          You’ve set a price for everything your accounts can offer. Add another
          account under Platforms to offer more.
        </p>
      )}
    </div>
  );
}
