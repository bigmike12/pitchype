// The request box under a creator's rate card on their public profile
// (design §5.3 in docs/superpowers/specs/2026-12-03-rate-card-design.md). What
// it shows depends on who is looking: a business gets the form, someone
// signed out is asked to sign up or in (and returns to this line afterwards),
// and a creator or admin is told which account can request.

import Link from "next/link";

import type { RateLineData } from "@/components/hub/types";
import { buttonVariants } from "@/components/ui/button";
import { formatNaira } from "@/lib/money";
import { lineSummary } from "@/lib/rate-card";

import { RequestForm } from "./request-form";

export function RequestPanel({
  creator,
  lines,
  selectedLineId,
  viewer,
  profilePath,
}: {
  creator: { handle: string; displayName: string };
  lines: RateLineData[];
  selectedLineId?: string;
  viewer: { role: "business" | "influencer" | "admin" } | null;
  /** The profile path with the selected line, where a visitor comes back to after signing in. */
  profilePath: string;
}) {
  if (lines.length === 0) return null;
  const first = creator.displayName.split(/\s+/)[0];
  const selected = lines.find((l) => l.id === selectedLineId);

  return (
    <section
      id="request"
      aria-labelledby="request-title"
      className="mt-6 scroll-mt-24 rounded-panel p-5 panel"
    >
      <h3 id="request-title" className="text-lg font-semibold text-ink">
        Request from {first}
      </h3>

      {viewer?.role === "business" ? (
        <div className="mt-4">
          <RequestForm
            lines={lines}
            selectedLineId={selectedLineId}
            creatorName={first}
          />
        </div>
      ) : viewer ? (
        <p className="mt-2 text-muted">
          Use a business account to request this.
        </p>
      ) : (
        <div className="mt-2 space-y-4">
          <p className="text-muted">
            {selected
              ? `You picked ${lineSummary(selected)} at ${formatNaira(selected.priceKobo)}. `
              : "Pick a price above. "}
            Sign up or sign in with a business account to send the request. You
            pay only after {first} accepts.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link
              href={`/signup?role=business&next=${encodeURIComponent(profilePath)}`}
              className={buttonVariants()}
            >
              Sign up as a business
            </Link>
            <Link
              href={`/login?next=${encodeURIComponent(profilePath)}`}
              className="link font-medium"
            >
              Sign in
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
