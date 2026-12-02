import type { Metadata } from "next";

import { HUB_URL } from "@/lib/site";

import { ClaimForm } from "./claim-form";

export const metadata: Metadata = {
  title: { absolute: "Your own page on Pitchype" },
  description:
    "One link for everything you share: your links, your socials, and Hypes from fans.",
  alternates: { canonical: `${HUB_URL}/` },
};

// pitchype.me/ (design §7.7): what the hub is, and a handle box that sends a
// creator to sign up with that handle filled in.
export default function ClaimPage() {
  return (
    <main
      id="main"
      className="hub-theme-aurora grid min-h-dvh place-items-center px-5 py-16 text-(--hub-ink)"
    >
      <div className="w-full max-w-md">
        <h1 className="text-display-lg">One link for everything you share</h1>
        <p className="mt-4 text-lg">
          Put your links and socials on one page, and let fans send you Hypes:
          small tips that land in your Pitchype wallet.
        </p>
        <ClaimForm />
      </div>
    </main>
  );
}
