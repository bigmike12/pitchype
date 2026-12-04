import type { Metadata } from "next";

import { AudienceSplit } from "@/components/landing/audience-split";
import { Faq } from "@/components/landing/faq";
import { FeeLine } from "@/components/landing/fee-line";
import { GetStarted } from "@/components/landing/get-started";
import { Hero } from "@/components/landing/hero";
import { Workflow } from "@/components/landing/workflow";
import { HOME_FAQ } from "@/lib/faq";
import {
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_URL,
  SOCIAL_PROFILES,
} from "@/lib/site";

// Set per page rather than in the root layout, so pages that don't set their
// own (sign-up, account) don't claim to be the home page.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// Only what's true and already on the page. The organisation is its name, URL
// and official profiles (`sameAs` tells search engines those profiles belong to
// Pitchype). The FAQ markup is the visible FAQ section's own questions.
const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      sameAs: SOCIAL_PROFILES.map((profile) => profile.url),
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      inLanguage: "en-NG",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "FAQPage",
      mainEntity: HOME_FAQ.map(({ question, answer }) => ({
        "@type": "Question",
        name: question,
        acceptedAnswer: { "@type": "Answer", text: answer },
      })),
    },
  ],
};

// A front door, not a manual (2026-11-29): one headline over the search and
// real creators, then how a job runs, step by step (2026-11-30), then a path
// to each side. The detail lives on the audience
// pages, /pricing and /how-escrow-works.
export default function HomePage() {
  return (
    <main id="main">
      <Hero />
      <Workflow />
      <AudienceSplit />
      <FeeLine />
      <Faq />
      <GetStarted />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
        }}
      />
    </main>
  );
}
