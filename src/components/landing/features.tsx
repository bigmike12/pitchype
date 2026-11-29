import { BadgeCheck, Check, Clock, Lock, Star } from "lucide-react";
import type { ReactNode } from "react";

import { EXAMPLE_PRICE_KOBO, feeExample } from "@/lib/fees";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";

import { Avatar, Chip, ProductFragment } from "@/components/brand/fragments";

const job = feeExample(EXAMPLE_PRICE_KOBO);

type Feature = {
  title: string;
  text: string;
  // Layout and the corner glow's colour. The spans make a bento: 2+1, 1+2,
  // 2+1 at three columns; 2, 1+1, 1+1, 2 at two.
  card: string;
  fragment: ReactNode;
};

const FEATURES: Feature[] = [
  {
    title: "Money held in escrow",
    text: "The business pays before work starts. Pitchype holds the agreed price until the work is approved or 7 days pass.",
    card: "sm:col-span-2 lg:col-span-2 [--glow:var(--color-brand-peach)]",
    fragment: (
      <ProductFragment
        label={`payment timeline: ${formatNaira(job.businessPaysKobo)} paid, ${formatNaira(job.agreedPriceKobo)} held in escrow, released after approval`}
      >
        <ol className="space-y-2.5 pr-14 text-xs">
          <li className="flex items-center gap-2">
            <span className="grid size-6 place-items-center rounded-full bg-brand-green text-white">
              <Check className="size-3.5" aria-hidden="true" />
            </span>
            <span>
              Paid by business <b>{formatNaira(job.businessPaysKobo)}</b>
            </span>
          </li>
          <li className="flex items-center gap-2">
            <span className="grid size-6 place-items-center rounded-full bg-brand-mint">
              <Lock className="size-3.5" aria-hidden="true" />
            </span>
            <span>
              Held in escrow <b>{formatNaira(job.agreedPriceKobo)}</b>
            </span>
          </li>
          <li className="flex items-center gap-2 text-muted">
            <span className="size-6 rounded-full border-2 border-dashed border-field" />
            Released when work is approved
          </li>
        </ol>
      </ProductFragment>
    ),
  },
  {
    title: "Know who you’re hiring",
    text: "Filter by niche, platform, state, followers and rate, then check verified handles, recent views against followers, and ratings from businesses that hired them.",
    card: "[--glow:var(--color-brand-mint)]",
    fragment: (
      <ProductFragment label="a creator profile: verified TikTok, 18k followers with views that fit the audience, rated 4.8 by 6 businesses, 12 paid jobs">
        <div className="flex items-center gap-2 pr-14">
          <Avatar initials="AO" colour="sun" />
          <span className="min-w-0">
            <span className="block font-semibold">Amaka O.</span>
            <Chip className="mt-1 gap-1">
              <BadgeCheck className="size-3" aria-hidden="true" /> Verified
              TikTok
            </Chip>
          </span>
        </div>
        <ul className="mt-3 space-y-1.5 text-xs">
          <li>18k followers · views fit the audience</li>
          <li className="flex flex-wrap items-center gap-1.5">
            <span className="flex text-ink" aria-hidden="true">
              {Array.from({ length: 5 }, (_, star) => (
                <Star key={star} className="size-3.5 fill-current" />
              ))}
            </span>
            <span>
              <b>4.8</b> from 6 businesses
            </span>
          </li>
          <li>12 paid jobs</li>
        </ul>
      </ProductFragment>
    ),
  },
  {
    title: "Chat and negotiate",
    text: "Agree the price and details before work starts. Phone numbers and email addresses are blocked in chat.",
    card: "[--glow:var(--color-brand-lilac)]",
    fragment: (
      <ProductFragment label="a chat where a business and a creator agree on two reels for ₦60,000">
        <div className="space-y-2 pt-6 text-xs">
          <p className="mr-8 rounded-card rounded-bl-md bg-surface-card px-3 py-2">
            Could you do two reels instead of one?
          </p>
          <p className="ml-8 rounded-card rounded-br-md bg-ink px-3 py-2 text-white">
            Yes, for ₦60,000 total. I can post by Friday.
          </p>
          <p className="mr-8 rounded-card rounded-bl-md bg-surface-card px-3 py-2">
            Deal. Updating the offer now.
          </p>
        </div>
      </ProductFragment>
    ),
  },
  {
    title: "A review deadline",
    text: "Businesses have 7 days from each submission to accept or decline the work. If they don’t respond, the creator is paid automatically.",
    card: "lg:col-span-2 [--glow:var(--color-brand-sun)]",
    fragment: (
      <ProductFragment label="submitted work with 5 of 7 review days used, auto-release in 2 days">
        <p className="flex items-center gap-1.5 pr-14 font-semibold">
          <Clock className="size-4" aria-hidden="true" /> Waiting for review
        </p>
        <div className="mt-3 flex gap-1">
          {Array.from({ length: 7 }, (_, day) => (
            <span
              key={day}
              className={cn(
                "h-2 flex-1 rounded-full",
                day < 5 ? "bg-ink" : "bg-surface-card",
              )}
            />
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          Pays out automatically in 2 days
        </p>
      </ProductFragment>
    ),
  },
  {
    title: "Simple wallet and payouts",
    text: "Earnings land in your wallet. Cash out to your bank, see the transfer fee before you confirm, and our team reviews each payout.",
    card: "lg:col-span-2 [--glow:var(--color-brand-sky)]",
    fragment: (
      <ProductFragment
        label={`a wallet with a balance of ₦97,500 after a payment of ${formatNaira(job.influencerReceivesKobo)}`}
      >
        <p className="text-xs text-muted">Wallet balance</p>
        <p className="font-display text-2xl">₦97,500</p>
        <p className="mt-1 text-xs">
          <span className="font-semibold">
            +{formatNaira(job.influencerReceivesKobo)}
          </span>{" "}
          Brightside Juice campaign
        </p>
        <p className="mt-3 rounded-lg bg-ink py-2 text-center text-xs font-semibold text-white">
          Cash out to bank
        </p>
        <p className="mt-1.5 text-center text-[0.7rem] text-muted">
          Transfer fee shown before you confirm
        </p>
      </ProductFragment>
    ),
  },
  {
    title: "Clear approvals",
    text: "Businesses accept the work or decline it with reasons. No silent rejections.",
    card: "sm:col-span-2 lg:col-span-1 [--glow:var(--color-brand-rose)]",
    fragment: (
      <ProductFragment label="declined work with two reasons: the logo is hidden and the discount code is missing">
        <p className="pr-14 font-semibold">Changes requested</p>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs">
          <li>Logo isn’t visible in the first 3 seconds</li>
          <li>Caption is missing the discount code</li>
        </ul>
        <p className="mt-3 inline-flex rounded-lg bg-ink px-2.5 py-1.5 text-xs font-semibold text-white">
          Resubmit
        </p>
      </ProductFragment>
    ),
  },
];

export function Features() {
  return (
    <section
      aria-labelledby="features-title"
      className="container-page section-y"
    >
      <h2 id="features-title" className="max-w-[18ch] text-display-lg">
        From first message to payout.
      </h2>
      <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((feature) => (
          <li
            key={feature.title}
            className={cn(
              "relative isolate flex flex-col overflow-hidden rounded-panel p-6 panel sm:p-8",
              feature.card,
            )}
          >
            <div
              aria-hidden="true"
              className="absolute -top-24 -right-24 -z-10 size-72 rounded-full bg-[var(--glow)] opacity-70 blur-3xl"
            />
            <h3 className="text-display-md">{feature.title}</h3>
            <p className="mt-2 mb-6 max-w-[34rem]">{feature.text}</p>
            <div className="mt-auto max-w-[26rem]">{feature.fragment}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
