import { SectionCard } from "@/components/ui/section-card";
import { formatDateTime } from "@/lib/creator-profile";
import type { UsageAgreement } from "@/lib/db/ugc";
import { UGC_LICENCE_WORDS, licenceWindow } from "@/lib/ugc";

import { RightsSummary } from "./rights-summary";
import type { UgcTermsViewer } from "./ugc-terms-card";

const WORDS: Record<
  UgcTermsViewer,
  { title: string; creator: string; business: string; licence: string }
> = {
  creator: {
    title: "Your usage agreement",
    creator: "You accepted these terms",
    business: "The business approved the hire",
    licence: UGC_LICENCE_WORDS.creator,
  },
  business: {
    title: "Your usage agreement",
    creator: "The creator accepted these terms",
    business: "You approved the hire",
    licence: UGC_LICENCE_WORDS.business,
  },
  admin: {
    title: "Usage agreement",
    creator: "The creator accepted these terms",
    business: "The business approved the hire",
    licence: UGC_LICENCE_WORDS.admin,
  },
};

/**
 * What a UGC hire's usage agreement says: when each side said yes, what was
 * ticked and where the licence stands. It records what was ticked and when;
 * it makes no claim about what that means in law. `viewer` picks the words
 * that speak to someone ("you"). Needs the agreement the hire was made with
 * (the terms the creator accepted, frozen), not the campaign's current ones.
 */
export function AgreementCard({
  agreement,
  viewer,
  id = "agreement-title",
}: {
  agreement: UsageAgreement;
  viewer: UgcTermsViewer;
  id?: string;
}) {
  const words = WORDS[viewer];
  const { licence } = agreement;
  return (
    <SectionCard id={id} title={words.title} padded>
      <div className="space-y-5">
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[11rem_minmax(0,1fr)]">
          <dt className="text-sm text-muted">{words.creator}</dt>
          <dd className="text-ink">
            <time dateTime={agreement.creatorAcceptedAt}>
              {formatDateTime(agreement.creatorAcceptedAt)}
            </time>
          </dd>
          <dt className="text-sm text-muted">{words.business}</dt>
          <dd className="text-ink">
            {agreement.businessApprovedAt ? (
              <time dateTime={agreement.businessApprovedAt}>
                {formatDateTime(agreement.businessApprovedAt)}
              </time>
            ) : (
              "Not recorded"
            )}
          </dd>
          <dt className="text-sm text-muted">Licence</dt>
          <dd className="text-ink">
            {licenceWindow(licence.state, licence.startsAt, licence.endsAt)}
          </dd>
        </dl>
        <div>
          <h3 className="text-sm font-semibold text-ink">What was ticked</h3>
          <RightsSummary terms={agreement.terms} className="mt-2" />
          <p className="mt-3 max-w-[65ch] text-sm text-muted">
            {words.licence}
          </p>
        </div>
      </div>
    </SectionCard>
  );
}
