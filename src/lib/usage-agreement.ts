// The UGC terms and the usage agreement as the database's JSON describes them,
// read without trusting the shape. Pure (no database or framework imports) so
// it can be unit-tested. The agreement read has three answers, not two: a hire
// with no agreement, a good one, and one that is there but can't be read.
// Callers must treat the last as an error, never as "no agreement": an
// unreadable UGC agreement that fell back to the influencer rules would skip
// the delivery checks.

import type { Json } from "@/types/database";

import { isObject, list, num, str } from "./db/json.ts";
import {
  UGC_CONTENT_FORMATS,
  isPostPlatform,
  UGC_SCRIPT_MODES,
  UGC_TERRITORIES,
  type UgcTerms,
} from "./ugc.ts";

export const strings = (value: Json | undefined) =>
  list(value).filter((item): item is string => typeof item === "string");

export function oneOf<T extends string>(
  options: readonly { value: T }[],
  value: string | null,
): T | null {
  return options.find((option) => option.value === value)?.value ?? null;
}

/**
 * A campaign's UGC terms from the database's JSON (the own-campaign read and
 * the campaign card carry the same columns); null if the shape is wrong.
 */
export function parseUgcTerms(value: Json | undefined): UgcTerms | null {
  if (!isObject(value)) return null;
  const terms = value;

  const contentFormat = oneOf(UGC_CONTENT_FORMATS, str(terms.content_format));
  const scriptMode = oneOf(UGC_SCRIPT_MODES, str(terms.script_mode));
  const rightsTerritory = oneOf(UGC_TERRITORIES, str(terms.rights_territory));
  const product = str(terms.product);
  const objective = str(terms.objective);
  const deliverables = num(terms.deliverables_per_creator);

  if (
    !contentFormat ||
    !scriptMode ||
    !rightsTerritory ||
    product === null ||
    objective === null ||
    deliverables === null
  ) {
    return null;
  }

  const flag = (key: keyof UgcTerms) => terms[key] === true;
  return {
    product,
    objective,
    content_format: contentFormat,
    usage_platforms: strings(terms.usage_platforms),
    max_video_seconds: num(terms.max_video_seconds),
    deliverables_per_creator: deliverables,
    talking_points: strings(terms.talking_points),
    dos: strings(terms.dos),
    donts: strings(terms.donts),
    script_mode: scriptMode,
    script: str(terms.script),
    languages: strings(terms.languages),
    equipment_note: str(terms.equipment_note),
    samples_required: flag("samples_required"),
    rights_organic_social: flag("rights_organic_social"),
    rights_paid_ads: flag("rights_paid_ads"),
    rights_website: flag("rights_website"),
    rights_product_pages: flag("rights_product_pages"),
    rights_email: flag("rights_email"),
    rights_repost_by_others: flag("rights_repost_by_others"),
    rights_portfolio: flag("rights_portfolio"),
    rights_months: num(terms.rights_months),
    rights_territory: rightsTerritory,
    // An agreement frozen before the posting duty existed has no post_on: none.
    post_on: strings(terms.post_on).filter(isPostPlatform),
  };
}

export type LicenceState = "none" | "pending" | "active" | "ended";

export type UsageAgreement = {
  /** The terms as the creator accepted them, frozen when they applied. */
  terms: UgcTerms;
  creatorAcceptedAt: string;
  /** When the business approved the hire; null if the date is missing. */
  businessApprovedAt: string | null;
  licence: {
    state: LicenceState;
    startsAt: string | null;
    endsAt: string | null;
  };
};

export type AgreementRead =
  | { kind: "none" }
  | { kind: "ok"; agreement: UsageAgreement }
  | { kind: "malformed" };

/**
 * hire_usage_agreement()'s answer. SQL null is "none" (every influencer hire).
 * Anything else that is not a complete agreement is "malformed", never "none".
 */
export function readUsageAgreement(data: Json | null): AgreementRead {
  if (data === null) return { kind: "none" };
  if (!isObject(data) || !isObject(data.licence)) return { kind: "malformed" };
  const terms = parseUgcTerms(data.terms);
  const accepted = str(data.creator_accepted_at);
  const state = str(data.licence.state);
  if (
    !terms ||
    !accepted ||
    (state !== "none" &&
      state !== "pending" &&
      state !== "active" &&
      state !== "ended")
  ) {
    return { kind: "malformed" };
  }
  return {
    kind: "ok",
    agreement: {
      terms,
      creatorAcceptedAt: accepted,
      businessApprovedAt: str(data.business_approved_at),
      licence: {
        state,
        startsAt: str(data.licence.starts_at),
        endsAt: str(data.licence.ends_at),
      },
    },
  };
}
