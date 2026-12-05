import type { Metadata } from "next";

import { Wordmark } from "@/components/brand/wordmark";
import { HUB_URL, SITE_URL } from "@/lib/site";

import { ClaimForm } from "./claim-form";
import { Showcase } from "./showcase";

export const metadata: Metadata = {
  title: { absolute: "Your own page on Pitchype" },
  description:
    "One link for everything you share: your links, your socials, and Hypes from fans.",
  alternates: { canonical: `${HUB_URL}/` },
};

// pitchype.me/ (design §7.7): what the hub is, and a handle box that sends a
// creator to sign up with that handle filled in. The words and the box on the
// left; on the right (below on phones) a moving wall of sample Hub pieces.
export default function ClaimPage() {
  return (
    <main
      id="main"
      className="hub-theme-aurora min-h-dvh pb-8 text-(--hub-ink) md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:pb-0 lg:grid-cols-2"
    >
      <div className="flex flex-col px-5 pt-6 md:px-10 md:pb-10 lg:px-14">
        <header className="flex items-center justify-between">
          <a href={SITE_URL} aria-label="Pitchype home">
            <Wordmark />
          </a>
          <a
            href={`${SITE_URL}/login`}
            className="rounded-full px-3 py-2 text-sm font-medium hover:bg-white/60"
          >
            Log in
          </a>
        </header>
        <div className="mx-auto w-full max-w-md py-10 md:mx-0 md:my-auto md:max-w-sm md:py-0 lg:max-w-md">
          <h1 className="text-center text-display-lg md:text-left">
            One link for everything you share
          </h1>
          <p className="mt-4 text-center text-base text-pretty md:text-left md:text-[1.0625rem]">
            Put your links and socials on one page, show brands your rates, and
            let fans send you Hypes: small tips that land in your Pitchype
            wallet.
          </p>
          <ClaimForm />
        </div>
      </div>
      <Showcase />
    </main>
  );
}
