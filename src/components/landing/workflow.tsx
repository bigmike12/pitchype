import {
  BadgeCheck,
  CheckCircle2,
  Clock,
  Link2,
  LockKeyhole,
  Megaphone,
  Search,
} from "lucide-react";
import Image from "next/image";
import { Fragment, type CSSProperties, type ReactNode } from "react";

import { Avatar, Chip, ProductFragment } from "@/components/brand/fragments";
import { BUSINESS_FEE_BPS, EXAMPLE_PRICE_KOBO, formatRate } from "@/lib/fees";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";

import { WorkflowTabs } from "./workflow-tabs";

// How a job runs on Pitchype, one step per panel, for both sides (design
// docs/superpowers/specs/2026-11-30-home-creators-and-workflow-design.md).
// Only what's built. The pictures are sample screens with made-up data.

const price = formatNaira(EXAMPLE_PRICE_KOBO);
const fee = formatRate(BUSINESS_FEE_BPS);

type Step = {
  id: string;
  tab: string;
  title: string;
  business: string;
  creators: string;
  chips: string[];
  tone: string;
  picture: ReactNode;
};

// A step card's height from 1024px: 32rem, less on short screens so the
// stacked card still fits under the pinned heading and tab bar.
const PANEL_HEIGHT = "min(32rem, calc(100dvh - 19rem))";
// Each stuck card sits this much lower than the one before it.
const STACK_STEP_REM = 0.75;

const STEPS: Step[] = [
  {
    id: "find",
    tab: "Find creators",
    title: "Find the right creator",
    business:
      "Search by niche, place and platform, and see who’s verified before you reach out.",
    creators: "Get found by businesses, with no follower minimum.",
    chips: ["Free to search", "Verified badges", "Filter by platform"],
    tone: "bg-brand-lilac",
    picture: <FindPicture />,
  },
  {
    id: "campaign",
    tab: "Post a campaign",
    title: "Post a campaign. Let creators come to you.",
    business: "Write the brief, list the deliverables and set the price.",
    creators: "Apply to paid campaigns at the listed price or your own.",
    chips: ["Clear deliverables", "Your price", "Pay per click option"],
    tone: "bg-brand-mint",
    picture: <CampaignPicture />,
  },
  {
    id: "chat",
    tab: "Chat & agree",
    title: "Agree before any money moves",
    business: "Message creators and settle the details and the price first.",
    creators: "Chat stays on Pitchype, so the deal stays protected.",
    chips: ["In-app chat", "Agree first", "Price locked when you hire"],
    tone: "bg-brand-peach",
    picture: <ChatPicture />,
  },
  {
    id: "escrow",
    tab: "Pay into escrow",
    title: "Pay once. We hold it.",
    business: `Pay the agreed price plus our ${fee} fee. The money is held, not sent, until the work is done.`,
    creators: "Start work only once the payment is held.",
    chips: [
      "Held, not sent",
      "Fee shown before you pay",
      "Cancel before work starts",
    ],
    tone: "bg-brand-sky",
    picture: <EscrowPicture />,
  },
  {
    id: "review",
    tab: "Review the work",
    title: "Approve the work, or ask for changes",
    business: "The creator sends proof. Approve it, or say what to change.",
    creators: "No reply within 7 days? The payment is released to you.",
    chips: ["Proof of work", "Reasons for changes", "Dispute help"],
    tone: "bg-brand-sun",
    picture: <ReviewPicture />,
  },
  {
    id: "paid",
    tab: "Get paid",
    title: "Paid to your wallet, then your bank",
    business: "Businesses see every payment in their wallet history.",
    creators:
      "Approved pay lands in your wallet, ready to withdraw to your bank.",
    chips: ["Wallet", "Bank payouts", "Transfer fee shown first"],
    tone: "bg-brand-rose",
    picture: <PayoutPicture />,
  },
];

/**
 * The step-by-step section under the hero. Its heading and tab bar stick
 * under the header together, and the tabs follow the step in view
 * (WorkflowTabs). From 1024px each panel
 * sticks too, a little lower than the last, so the next one slides over it
 * like a deck; below that the panels simply stack. Nothing animates, so
 * reduced motion changes nothing, and the tabs are plain links.
 */
export function Workflow() {
  return (
    <section
      aria-labelledby="workflow-title"
      className="section-y"
      style={{ "--panel-h": PANEL_HEIGHT } as CSSProperties}
    >
      {/* From 1024px everything must let go together, or the last card
          scrolls up under the still-pinned heading or stops out of line.
          - A card lets go when its box's end reaches its own margin, so each
            card's bottom margin is 4rem plus what the cards after it are
            stacked lower (--rest): all six reach that point at once, and the
            4rem lets the last card settle onto the stack first.
          - The heading lets go when this box ends, so this box (flow-root,
            so no margin collapses through it) ends one card height plus
            8.5rem before the cards' box; the spacer after it gives back all
            but the last card's 4rem, so the next section sits where it did. */}
      <div className="lg:flow-root">
        {/* The heading and the tab bar stick together under the site header,
          on the page's own background, so the section keeps its name while
          the steps scroll under it. */}
        <div className="sticky top-14 z-30 bg-canvas pt-3 pb-3 sm:top-16 sm:pt-4">
          <h2
            id="workflow-title"
            className="container-page text-center font-display text-[1.625rem] leading-tight font-semibold tracking-tight text-ink sm:text-3xl lg:text-[2.75rem]"
          >
            One job, start to finish
          </h2>
          <WorkflowTabs steps={STEPS.map(({ id, tab }) => ({ id, tab }))} />
        </div>

        {/* The panels are direct children of this tall box, so each has the
          rest of the section to stay stuck in. */}
        <div className="container-page mt-4 lg:mt-6 lg:mb-[calc(-1*(var(--panel-h)+8.5rem))] lg:flow-root">
          {STEPS.map((step, index) => (
            <Fragment key={step.id}>
              {/* The anchor sits in the flow (the panel may be stuck), clear of
                the sticky header and tab bar. */}
              <span
                id={`step-${step.id}`}
                data-workflow-step={index}
                className="block scroll-mt-[12rem] lg:scroll-mt-[14rem]"
              />
              <article
                aria-labelledby={`step-${step.id}-title`}
                style={
                  {
                    "--stack": `${index * STACK_STEP_REM}rem`,
                    "--rest": `${(STEPS.length - 1 - index) * STACK_STEP_REM}rem`,
                  } as CSSProperties
                }
                className={cn(
                  "mb-4 grid items-center gap-6 rounded-frame p-5 text-ink shadow-[0_1px_2px_rgb(14_14_16/0.04),0_-12px_32px_-18px_rgb(14_14_16/0.25)] ring-1 ring-ink/5 sm:p-8 lg:sticky lg:top-[calc(13.5rem+var(--stack))] lg:mb-[calc(4rem+var(--rest))] lg:h-(--panel-h) lg:grid-cols-2 lg:gap-12 lg:p-12",
                  step.tone,
                )}
              >
                <div>
                  <p className="font-display text-sm font-semibold tabular-nums">
                    Step {index + 1} of {STEPS.length}
                  </p>
                  <h3
                    id={`step-${step.id}-title`}
                    className="mt-2 font-display text-[1.75rem] leading-tight font-semibold tracking-tight sm:text-4xl"
                  >
                    {step.title}
                  </h3>
                  <p className="mt-4 text-lg">{step.business}</p>
                  <p className="mt-3 text-[0.9375rem]">
                    <span className="font-semibold">For creators: </span>
                    {step.creators}
                  </p>
                  <ul className="mt-5 flex flex-wrap gap-2">
                    {step.chips.map((chip) => (
                      <li
                        key={chip}
                        className="inline-flex items-center gap-1.5 rounded-full bg-surface/80 px-3 py-1.5 text-sm font-medium"
                      >
                        <span
                          aria-hidden="true"
                          className="size-1.5 rounded-full bg-brand-coral"
                        />
                        {chip}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="mx-auto w-full max-w-[26rem]">
                  {step.picture}
                </div>
              </article>
            </Fragment>
          ))}
        </div>
      </div>
      <div
        aria-hidden="true"
        className="hidden lg:block lg:h-[calc(var(--panel-h)+4.5rem)]"
      />
    </section>
  );
}

// The pictures -------------------------------------------------------------------

const SAMPLE_CREATORS = [
  { src: "creator-fashion", niche: "Fashion", verified: true },
  { src: "creator-food", niche: "Food", verified: false },
  { src: "creator-beauty", niche: "Beauty", verified: true },
  { src: "creator-tech", niche: "Tech", verified: false },
];

function FindPicture() {
  return (
    <ProductFragment label="a creator search for fashion creators in Lagos on Instagram, with four results, two of them verified.">
      <div aria-hidden="true">
        <div className="flex items-center gap-2 rounded-control bg-surface-soft px-3 py-2 text-muted">
          <Search className="size-4" />
          Fashion · Lagos · Instagram
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {SAMPLE_CREATORS.map((creator) => (
            <div
              key={creator.src}
              className="relative aspect-[4/3] overflow-hidden rounded-control bg-surface-card"
            >
              <Image
                src={`/hero/${creator.src}.webp`}
                alt=""
                fill
                sizes="12rem"
                className="object-cover"
              />
              <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-ink/70 px-2 py-0.5 text-[0.6875rem] font-semibold text-white">
                {creator.niche}
                {creator.verified && <BadgeCheck className="size-3" />}
              </span>
            </div>
          ))}
        </div>
      </div>
    </ProductFragment>
  );
}

function CampaignPicture() {
  return (
    <ProductFragment
      label={`a campaign called Skincare launch, one Instagram Reel at ${price}, with new applications from creators.`}
    >
      <div aria-hidden="true">
        <p className="flex items-center gap-2 font-semibold">
          <span className="grid size-8 place-items-center rounded-full bg-brand-lilac">
            <Megaphone className="size-4" />
          </span>
          Campaign
        </p>
        <div className="mt-3 rounded-control bg-surface-soft p-3">
          <p className="font-semibold">Skincare launch</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Chip>Beauty</Chip>
            <Chip>1 Instagram Reel</Chip>
            <Chip>{price}</Chip>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between">
          <p className="text-muted">Applications</p>
          <span className="rounded-full bg-brand-coral px-2 py-0.5 text-xs font-semibold text-ink">
            8 new
          </span>
        </div>
        <div className="mt-2 flex items-center">
          {(
            [
              ["TA", "peach"],
              ["KO", "mint"],
              ["BE", "sky"],
              ["NU", "sun"],
              ["FI", "rose"],
            ] as const
          ).map(([initials, colour]) => (
            <Avatar
              key={initials}
              initials={initials}
              colour={colour}
              className="-ml-1.5 ring-2 ring-surface first:ml-0"
            />
          ))}
          <span className="ml-2 text-muted">+3 more</span>
        </div>
      </div>
    </ProductFragment>
  );
}

function ChatPicture() {
  return (
    <ProductFragment
      label={`a chat where a creator and a business agree on one Reel and two Stories at ${price} before the hire.`}
    >
      <div aria-hidden="true" className="space-y-2">
        <div className="flex items-center gap-2 border-b border-hairline pb-3">
          <Avatar initials="TA" colour="peach" />
          <div>
            <p className="font-semibold">Tola A.</p>
            <p className="text-xs text-muted">Fashion · Lagos</p>
          </div>
        </div>
        <p className="mr-10 rounded-card rounded-tl-sm bg-surface-soft px-3 py-2">
          Love the brief. Can I do one Reel and two Stories?
        </p>
        <p className="ml-10 rounded-card rounded-tr-sm bg-ink px-3 py-2 text-white">
          That works. Hiring you at {price}.
        </p>
        <p className="mr-10 rounded-card rounded-tl-sm bg-surface-soft px-3 py-2">
          Perfect. I’ll post by Friday.
        </p>
        <p className="inline-flex items-center gap-1.5 rounded-full bg-brand-lilac px-3 py-1 text-xs font-semibold">
          <CheckCircle2 className="size-3.5" />
          Hired at {price}
        </p>
      </div>
    </ProductFragment>
  );
}

function EscrowPicture() {
  return (
    <ProductFragment
      label={`a hire for the Skincare launch with ${price} held in escrow, released when the work is done.`}
    >
      <div aria-hidden="true">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold tracking-wide text-muted uppercase">
              Hire
            </p>
            <p className="font-semibold">Skincare launch · Tola A.</p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-brand-mint px-2 py-0.5 text-xs font-semibold">
            <LockKeyhole className="size-3" />
            Held in escrow
          </span>
        </div>
        <p className="mt-4 font-display text-3xl font-semibold tabular-nums">
          {price}
        </p>
        <p className="text-muted">held safely by Pitchype</p>
        <div className="mt-4 rounded-control bg-surface-soft p-3">
          <p>Released to the creator when the work is done.</p>
          <span className="mt-3 inline-flex h-9 items-center rounded-control bg-ink px-4 font-semibold text-white">
            Start work
          </span>
        </div>
      </div>
    </ProductFragment>
  );
}

function ReviewPicture() {
  return (
    <ProductFragment label="a work submission with two post links and a screenshot, waiting for the business to approve it or ask for changes.">
      <div aria-hidden="true">
        <div className="flex items-center justify-between">
          <p className="font-semibold">Work submitted</p>
          <span className="inline-flex items-center gap-1 text-xs text-muted">
            <Clock className="size-3.5" />7 days to review
          </span>
        </div>
        <ul className="mt-3 space-y-1.5">
          {["instagram.com/reel/…", "instagram.com/stories/…"].map((link) => (
            <li
              key={link}
              className="flex items-center gap-2 rounded-control bg-surface-soft px-3 py-2"
            >
              <Link2 className="size-4 text-muted" />
              {link}
            </li>
          ))}
        </ul>
        <div className="relative mt-2 h-20 overflow-hidden rounded-control bg-surface-card">
          <Image
            src="/hero/creator-beauty.webp"
            alt=""
            fill
            sizes="24rem"
            className="object-cover object-[50%_30%]"
          />
        </div>
        <div className="mt-3 flex gap-2">
          <span className="inline-flex h-9 flex-1 items-center justify-center rounded-control bg-ink font-semibold text-white">
            Approve
          </span>
          <span className="inline-flex h-9 flex-1 items-center justify-center rounded-control border border-hairline-strong font-semibold">
            Ask for changes
          </span>
        </div>
      </div>
    </ProductFragment>
  );
}

function PayoutPicture() {
  return (
    <ProductFragment label="a payout from a creator’s wallet sent to their bank account ending 4821.">
      <div aria-hidden="true">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">
          Wallet
        </p>
        <div className="mt-3 flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-full bg-brand-mint">
            <CheckCircle2 className="size-5" />
          </span>
          <div>
            <p className="font-semibold">Payout sent</p>
            <p className="text-muted">GTBank ••4821</p>
          </div>
        </div>
        <ol className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
          {["Requested", "Approved", "Sent"].map((stage) => (
            <li
              key={stage}
              className="rounded-control bg-brand-mint/60 px-2 py-2 font-semibold"
            >
              {stage}
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-muted">
          The transfer fee is shown before you confirm.
        </p>
      </div>
    </ProductFragment>
  );
}
