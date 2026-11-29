import {
  ArrowDown,
  ArrowRight,
  BadgeCheck,
  Lock,
  Smartphone,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Fragment } from "react";

import { ClayTile, type Tone } from "@/components/brand/stickers";
import { EXAMPLE_PRICE_KOBO } from "@/lib/fees";
import { formatNaira } from "@/lib/money";

// The hero's one picture: how the money moves on a job, in three cards, so a
// visitor sees it without reading a paragraph. It shows only the price both
// sides agree (the ₦50,000 example every other page uses). Showing what the
// business pays and what the creator nets side by side read as a ₦5,000 gap,
// so the fees stay on the fee line and /pricing (owner's call 2026-11-29).
const price = formatNaira(EXAMPLE_PRICE_KOBO);

const STEPS: { icon: LucideIcon; tone: Tone; title: string; line: string }[] = [
  {
    icon: Lock,
    tone: "mint",
    title: `${price} agreed`,
    line: "held safely by Pitchype",
  },
  {
    icon: Smartphone,
    tone: "lilac",
    title: "Creator posts",
    line: "and sends proof",
  },
  {
    icon: BadgeCheck,
    tone: "sun",
    title: "Payment released",
    line: "to the creator’s wallet",
  },
];

const LABEL = `Sample: a business and a creator agree ${price} and Pitchype holds it, the creator posts the work and sends proof, and the payment is released to the creator’s wallet.`;

export function MoneyPicture() {
  return (
    <div
      role="img"
      aria-label={LABEL}
      className="mx-auto flex max-w-[56rem] flex-col items-center gap-2 sm:flex-row sm:items-stretch sm:gap-3"
    >
      {STEPS.map((step, index) => (
        <Fragment key={step.title}>
          {index > 0 && (
            <span
              aria-hidden="true"
              className="grid shrink-0 place-items-center text-muted"
            >
              <ArrowDown className="size-5 sm:hidden" />
              <ArrowRight className="hidden size-5 sm:block" />
            </span>
          )}
          <div
            aria-hidden="true"
            className="flex w-full max-w-[20rem] items-center gap-3 rounded-card p-4 text-left panel sm:flex-1 sm:flex-col sm:items-start sm:p-5"
          >
            <ClayTile icon={step.icon} tone={step.tone} />
            <div>
              <p className="font-display text-lg text-ink tabular-nums sm:text-xl">
                {step.title}
              </p>
              <p className="text-[0.9375rem] text-body">{step.line}</p>
            </div>
          </div>
        </Fragment>
      ))}
    </div>
  );
}
