import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";

import { buttonVariants } from "@/components/ui/button";

import { HeroIcons } from "./hero-icons";
import { MoneyPicture } from "./money-picture";

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

/**
 * The first screen: what Pitchype is for both sides, in one headline, one
 * sentence and a picture of the money moving. Everything else is one tap
 * away (the audience pages, /pricing, /how-escrow-works).
 */
export function Hero() {
  // Pulled up under the floating header so the white runs behind its glass.
  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate -mt-14 overflow-hidden bg-surface pt-14 sm:-mt-16 sm:pt-16"
    >
      <HeroIcons />

      <div className="container-page pt-12 pb-14 text-center sm:pt-20 lg:pt-24 lg:pb-20">
        {/* One block per sentence so lines never break across the full stop. */}
        <h1
          id="hero-title"
          className="mx-auto max-w-[22ch] text-display-xl enter"
          style={delay(60)}
        >
          <span className="block">Brand deals that pay.</span>{" "}
          <span className="block text-gradient">Every time.</span>
        </h1>
        <p
          className="mx-auto mt-5 max-w-[36rem] text-lg text-ink sm:text-xl enter"
          style={delay(120)}
        >
          Businesses hire creators on Pitchype. We hold the payment until the
          work is done, so creators get paid and businesses get the work.
        </p>
        <div
          className="mt-8 flex flex-col justify-center gap-3 sm:flex-row enter"
          style={delay(170)}
        >
          <Link
            href="/signup?role=business"
            className={buttonVariants({ size: "lg", className: "group" })}
          >
            Hire creators
            <ArrowRight
              aria-hidden="true"
              className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
            />
          </Link>
          <Link
            href="/signup?role=influencer"
            className={buttonVariants({ size: "lg", variant: "secondary" })}
          >
            Get paid for content
          </Link>
        </div>

        <div className="mt-12 sm:mt-14 enter" style={delay(230)}>
          <MoneyPicture />
        </div>
      </div>
    </section>
  );
}
