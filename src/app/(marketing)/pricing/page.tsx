import type { Metadata } from "next";

import { AudienceCta } from "@/components/landing/audience-cta";
import { AudienceHero } from "@/components/landing/audience-hero";
import { Faq, type FaqItem } from "@/components/landing/faq";
import { Pricing } from "@/components/landing/pricing";

import { BUSINESS_FAQ } from "../for-business/sections";
import { CREATOR_FAQ } from "../for-creators/sections";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Free to join, no monthly fees. Businesses pay a service fee on top of the agreed price, and creators pay a fee out of what they earn, only on paid jobs.",
  alternates: { canonical: "/pricing" },
};

// The cost questions, taken word for word from the audience pages so the
// answers can't drift apart.
function answerFrom(items: FaqItem[], question: string): string {
  const item = items.find((entry) => entry.question === question);
  if (!item) throw new Error(`pricing: no FAQ answer for "${question}"`);
  return item.answer;
}

const PRICING_FAQ: FaqItem[] = [
  {
    question: "What does it cost a business?",
    answer: answerFrom(BUSINESS_FAQ, "What does it cost?"),
  },
  {
    question: "What does it cost a creator?",
    answer: answerFrom(CREATOR_FAQ, "What does it cost?"),
  },
  {
    question: "How does pay per click work?",
    answer: answerFrom(BUSINESS_FAQ, "How does pay per click work?"),
  },
];

export default function PricingPage() {
  return (
    <main id="main">
      <AudienceHero
        eyebrow="Pricing"
        title={
          <>
            Simple, <span className="text-gradient">honest fees.</span>
          </>
        }
        lead="Free to join, no monthly fees. A small fee on each side, only on jobs that are paid."
        primaryCta={{ href: "/signup", label: "Create an account" }}
      />

      <Pricing />

      <Faq items={PRICING_FAQ} title="Questions about fees" />

      <AudienceCta
        title={
          <>
            See the fee <span className="text-gradient">before you pay.</span>
          </>
        }
        text="Businesses see the fee before they pay, and creators see the price before they apply."
        cta={{ href: "/signup", label: "Create an account" }}
      />
    </main>
  );
}
