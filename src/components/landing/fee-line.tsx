import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { BUSINESS_FEE_BPS, INFLUENCER_FEE_BPS, formatRate } from "@/lib/fees";

const businessRate = formatRate(BUSINESS_FEE_BPS);
const creatorRate = formatRate(INFLUENCER_FEE_BPS);

// One sentence if both sides pay the same rate, both rates if they ever differ.
const FEES =
  businessRate === creatorRate
    ? `${businessRate} from each side, only on paid jobs.`
    : `${businessRate} for businesses and ${creatorRate} for creators, only on paid jobs.`;

/**
 * The home page's whole word on fees; the receipts live on /pricing. The id
 * keeps old links to /#pricing landing here.
 */
export function FeeLine() {
  return (
    <section
      id="pricing"
      aria-labelledby="fee-line-title"
      className="container-page section-y"
    >
      <div className="flex flex-col items-start gap-6 rounded-frame p-6 panel sm:flex-row sm:items-center sm:justify-between sm:p-10">
        <div>
          <h2 id="fee-line-title" className="text-display-lg">
            {FEES}
          </h2>
          <p className="mt-2 text-lg">Free to join. No monthly fees.</p>
        </div>
        <Link
          href="/pricing"
          className="link group inline-flex min-h-11 shrink-0 items-center gap-1.5 font-semibold"
        >
          See pricing
          <ArrowRight
            aria-hidden="true"
            className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
          />
        </Link>
      </div>
    </section>
  );
}
