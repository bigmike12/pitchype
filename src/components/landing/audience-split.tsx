import { ArrowRight, BadgeCheck, LockKeyhole } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import { BUSINESS_PAGE, CREATOR_PAGE } from "@/lib/signup-link";
import { cn } from "@/lib/utils";

// The home page's way into each audience page. The depth (calculators,
// sourced figures, how the money moves) lives on /for-creators and
// /for-business. The ids keep old links to /#for-creators and
// /#for-businesses landing on the right card.
//
// Since 2026-11-30 it follows the hero: the creators' card is ink like the
// hero (coral button), the businesses' card a lilac panel like the workflow
// steps (ink button), each with a sample photo and three short facts.

type Side = {
  id: string;
  eyebrow: string;
  title: ReactNode;
  lead: string;
  facts: string[];
  photo: { src: string; label: string; position: string };
  badge: { icon: LucideIcon; text: string };
  page: { href: string; label: string };
  signUp: { href: string; label: string };
  dark: boolean;
};

function SideCard({ side }: { side: Side }) {
  const titleId = `${side.id}-title`;
  const Badge = side.badge.icon;
  return (
    <article
      id={side.id}
      aria-labelledby={titleId}
      className={cn(
        "relative isolate flex flex-col overflow-hidden rounded-frame p-5 sm:p-8 lg:p-10",
        side.dark
          ? "aurora-dark on-dark motion-safe:animate-aurora"
          : "bg-brand-lilac text-ink ring-1 ring-ink/5",
      )}
    >
      <p
        className={cn(
          "inline-flex self-start rounded-full px-3 py-1 text-sm font-semibold",
          side.dark
            ? "bg-white/10 text-white ring-1 ring-white/15"
            : "bg-surface/80 text-ink",
        )}
      >
        {side.eyebrow}
      </p>
      <h3
        id={titleId}
        // Not cn(): tailwind-merge reads text-display-lg and text-white as
        // the same kind of class and would drop the size.
        className={`mt-4 text-display-lg${side.dark ? " text-white" : ""}`}
      >
        {side.title}
      </h3>
      <p className={cn("mt-4 text-lg", side.dark ? "text-white/75" : "")}>
        {side.lead}
      </p>

      <ul className="mt-5 flex flex-wrap gap-2">
        {side.facts.map((fact) => (
          <li
            key={fact}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium",
              side.dark
                ? "bg-white/[0.08] text-white ring-1 ring-white/10"
                : "bg-surface/80",
            )}
          >
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-brand-coral"
            />
            {fact}
          </li>
        ))}
      </ul>

      <div
        role="img"
        aria-label={side.photo.label}
        className={cn(
          "relative mt-8 aspect-[16/10] overflow-hidden rounded-panel",
          side.dark ? "ring-1 ring-white/10" : "ring-1 ring-ink/5",
        )}
      >
        <Image
          src={`/hero/${side.photo.src}.webp`}
          alt=""
          fill
          sizes="(min-width: 768px) 36rem, 92vw"
          className={cn("object-cover", side.photo.position)}
        />
        <span
          aria-hidden="true"
          className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-sm font-semibold text-ink shadow-pop"
        >
          <Badge className="size-4 text-brand-coral" />
          {side.badge.text}
        </span>
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:mt-auto sm:flex-row sm:items-center sm:pt-6">
        <Link
          href={side.page.href}
          className={cn(
            buttonVariants({ size: "lg" }),
            "group",
            side.dark && "bg-brand-coral text-ink hover:bg-brand-coral/90",
          )}
        >
          {side.page.label}
          <ArrowRight
            aria-hidden="true"
            className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
          />
        </Link>
        <Link
          href={side.signUp.href}
          className={cn(
            "inline-flex min-h-11 items-center justify-center text-center font-semibold underline underline-offset-4 hover:decoration-2 sm:px-2",
            side.dark ? "text-white" : "text-ink",
          )}
        >
          {side.signUp.label}
        </Link>
      </div>
    </article>
  );
}

const SIDES: Side[] = [
  {
    id: "for-creators",
    eyebrow: "For creators",
    title: (
      <>
        Get paid for your content,{" "}
        <span className="text-gradient-light">
          whatever your follower count.
        </span>
      </>
    ),
    lead: "No follower minimum. Apply to paid campaigns and get paid for approved work.",
    facts: [
      "Set your own price",
      "Paid through escrow",
      "Payouts to your bank",
    ],
    photo: {
      src: "creator-fashion",
      label:
        "Sample photo: a creator filming fashion content with a ring light.",
      position: "object-[50%_25%]",
    },
    badge: { icon: LockKeyhole, text: "Payment held before you start" },
    page: { href: CREATOR_PAGE, label: "See how it works for creators" },
    signUp: { href: "/signup?role=influencer", label: "Join as a creator" },
    dark: true,
  },
  {
    id: "for-businesses",
    eyebrow: "For businesses",
    title: (
      <>
        Hire several creators,{" "}
        <span className="text-gradient">not one big bet.</span>
      </>
    ),
    lead: "Find creators, agree the price up front, and pay through escrow.",
    facts: [
      "Free to search",
      "Price agreed up front",
      "Refunds to your wallet",
    ],
    photo: {
      src: "business-boutique",
      label: "Sample photo: a boutique owner in her clothing shop.",
      position: "object-[50%_20%]",
    },
    badge: { icon: BadgeCheck, text: "Verified creators marked" },
    page: { href: BUSINESS_PAGE, label: "See how it works for businesses" },
    signUp: { href: "/signup?role=business", label: "Join as a business" },
    dark: false,
  },
];

export function AudienceSplit() {
  return (
    <section
      aria-labelledby="audience-split-title"
      className="container-page section-y"
    >
      <div className="text-center">
        <h2
          id="audience-split-title"
          className="mx-auto max-w-[20ch] text-display-lg"
        >
          Start on your side
        </h2>
        <p className="mx-auto mt-4 max-w-[36rem] text-lg">
          Pick yours to see how it works.
        </p>
      </div>
      <div className="mt-10 grid gap-4 md:grid-cols-2 lg:mt-12">
        {SIDES.map((side) => (
          <SideCard key={side.id} side={side} />
        ))}
      </div>
    </section>
  );
}
