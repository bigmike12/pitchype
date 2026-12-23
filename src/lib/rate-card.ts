// The rate card's rules: what a creator may list, what a brand may ask for, and
// the sums and dates around a request. Mirrors the checks in
// supabase/migrations/20261207101800_rate_card_lines.sql and
// 20261207102000_rate_card_requests.sql (the database has the final say);
// design in docs/superpowers/specs/2026-12-03-rate-card-design.md.

import {
  addDays,
  deliverableText,
  DELIVERABLE_KINDS,
  isDeliverableKind,
  kindLabel,
  type DeliverableKind,
} from "./campaign.ts";
import { findContactDetails } from "./contact-details.ts";
import {
  isPlatform,
  PLATFORM_RULES,
  type Platform,
} from "./creator-profile.ts";
import { parseDraftsRequired } from "./drafts.ts";
import { feeExample } from "./fees.ts";
import { isUuid, text, type FieldErrors, type Parsed } from "./form-data.ts";
import { formatNaira, KOBO_PER_NAIRA } from "./money.ts";

export const RATE_LINE_MIN_KOBO = 500_000;
export const RATE_LINE_MAX_KOBO = 100_000_000;
export const MAX_RATE_LINES = 12;
export const MAX_REQUEST_QUANTITY = 5;
/** Requests a brand may have waiting at once, across all creators. */
export const MAX_OPEN_REQUESTS = 5;
/** How long a creator has to answer. */
export const REQUEST_DAYS = 5;
/** The brand's time to pay after an acceptance (engagements.pay_by is 48 hours). */
export const PAY_WINDOW_DAYS = 2;
export const DEFAULT_TURNAROUND_DAYS = 7;
export const MAX_TURNAROUND_DAYS = 30;
export const NOTE_MAX = 120;
export const BRIEF_MIN = 20;
export const BRIEF_MAX = 2000;

// A creator's line -------------------------------------------------------------------

export type RateLineInput = {
  platform: Platform;
  kind: DeliverableKind;
  priceKobo: number;
  turnaroundDays: number;
  note: string | null;
};

export type RateLineField =
  "platform" | "kind" | "price" | "turnaround" | "note";

function parsePriceKobo(raw: string): { kobo: number } | { error: string } {
  const cleaned = raw.replace(/[₦,\s]/g, "").replace(/^ngn/i, "");
  const min = formatNaira(RATE_LINE_MIN_KOBO);
  const max = formatNaira(RATE_LINE_MAX_KOBO);
  if (cleaned === "") return { error: "Enter your price." };
  if (!/^\d+$/.test(cleaned)) {
    return { error: "Enter a whole number of naira, like 40,000." };
  }
  const kobo = Number(cleaned) * KOBO_PER_NAIRA;
  if (kobo < RATE_LINE_MIN_KOBO) {
    return { error: `The lowest price is ${min}.` };
  }
  if (kobo > RATE_LINE_MAX_KOBO) return { error: `Enter ${max} or less.` };
  return { kobo };
}

/** A creator's line from the form; `ownedPlatforms` are the accounts on their profile. */
export function parseRateLine(
  form: FormData,
  ownedPlatforms: readonly Platform[],
): Parsed<RateLineInput, RateLineField> {
  const rawPlatform = text(form, "platform").trim();
  const rawKind = text(form, "kind").trim();
  const rawPrice = text(form, "price").trim();
  const rawTurnaround = text(form, "turnaround").trim();
  const note = text(form, "note")
    .trim()
    .replace(/[ \t]+/g, " ");
  const errors: FieldErrors<RateLineField> = {};

  let platform: Platform | null = null;
  if (!isPlatform(rawPlatform) || !ownedPlatforms.includes(rawPlatform)) {
    errors.platform = "Pick one of the accounts on your profile.";
  } else {
    platform = rawPlatform;
  }

  let kind: DeliverableKind | null = null;
  if (platform && !isDeliverableKind(platform, rawKind)) {
    const allowed = DELIVERABLE_KINDS[platform]
      .map((each) => kindLabel(each, 2))
      .join(", ");
    errors.kind = `${PLATFORM_RULES[platform].label} offers ${allowed}.`;
  } else if (platform) {
    kind = rawKind as DeliverableKind;
  }

  const price = parsePriceKobo(rawPrice);
  if ("error" in price) errors.price = price.error;

  let turnaroundDays = DEFAULT_TURNAROUND_DAYS;
  if (rawTurnaround !== "") {
    const days = /^\d+$/.test(rawTurnaround) ? Number(rawTurnaround) : NaN;
    if (!(days >= 1 && days <= MAX_TURNAROUND_DAYS)) {
      errors.turnaround = `Enter 1 to ${MAX_TURNAROUND_DAYS} days.`;
    } else {
      turnaroundDays = days;
    }
  }

  if (note.length > NOTE_MAX) {
    errors.note = `Use ${NOTE_MAX} characters or fewer (you have ${note.length}).`;
  } else {
    const contact = findContactDetails(note);
    if (contact) {
      errors.note = `Remove the ${contact}. Brands contact you through Pitchype, which keeps your payment protected.`;
    }
  }

  if (
    Object.keys(errors).length > 0 ||
    !platform ||
    !kind ||
    "error" in price
  ) {
    return {
      ok: false,
      errors,
      values: {
        platform: rawPlatform,
        kind: rawKind,
        price: rawPrice,
        turnaround: rawTurnaround,
        note,
      },
    };
  }
  return {
    ok: true,
    value: {
      platform,
      kind,
      priceKobo: price.kobo,
      turnaroundDays,
      note: note === "" ? null : note,
    },
  };
}

// A brand's request -----------------------------------------------------------------

export type RateRequestInput = {
  lineId: string;
  quantity: number;
  brief: string;
  /** Creators send a draft for approval before they post (frozen on the request). */
  draftsRequired: boolean;
};

// `draftsRequired` is a form field that is never in error, only carried back.
export type RateRequestField = "line" | "quantity" | "brief" | "draftsRequired";

export function parseRateRequest(
  form: FormData,
): Parsed<RateRequestInput, RateRequestField> {
  const lineId = text(form, "line").trim();
  const rawQuantity = text(form, "quantity").trim();
  const brief = text(form, "brief").trim();
  const errors: FieldErrors<RateRequestField> = {};

  if (!isUuid(lineId)) errors.line = "Pick what you want to request.";

  const quantity = /^\d+$/.test(rawQuantity) ? Number(rawQuantity) : NaN;
  if (!(quantity >= 1 && quantity <= MAX_REQUEST_QUANTITY)) {
    errors.quantity = `Ask for 1 to ${MAX_REQUEST_QUANTITY}.`;
  }

  if (brief.length < BRIEF_MIN) {
    errors.brief = `Tell them a little more: at least ${BRIEF_MIN} characters (you have ${brief.length}).`;
  } else if (brief.length > BRIEF_MAX) {
    errors.brief = `Use ${BRIEF_MAX.toLocaleString("en-NG")} characters or fewer (you have ${brief.length.toLocaleString("en-NG")}).`;
  } else {
    const contact = findContactDetails(brief);
    if (contact) {
      errors.brief = `Remove the ${contact}. Creators talk to you through Pitchype, which keeps the deal protected.`;
    }
  }

  const draftsRequired = parseDraftsRequired(form);
  if (Object.keys(errors).length > 0) {
    return {
      ok: false,
      errors,
      // What was typed, so the form comes back as it was (the tick included).
      values: {
        line: lineId,
        quantity: rawQuantity,
        brief,
        ...(draftsRequired ? { draftsRequired: "on" } : {}),
      },
    };
  }
  return {
    ok: true,
    value: { lineId, quantity, brief, draftsRequired },
  };
}

// Sums and dates -------------------------------------------------------------------------

/** What the brand pays for `quantity` of a line: the price, plus the business fee on top. */
export function requestTotals(unitPriceKobo: number, quantity: number) {
  const subtotalKobo = unitPriceKobo * quantity;
  const { businessFeeKobo } = feeExample(subtotalKobo);
  return {
    subtotalKobo,
    businessFeeKobo,
    totalKobo: subtotalKobo + businessFeeKobo,
  };
}

/** The deliver-by day (Lagos), fixed when the creator accepts. */
export function deliverByFor(acceptedOn: string, turnaroundDays: number) {
  return addDays(acceptedOn, PAY_WINDOW_DAYS + turnaroundDays);
}

export function requestExpiresAt(sentAt: Date): Date {
  return new Date(sentAt.getTime() + REQUEST_DAYS * 24 * 60 * 60 * 1000);
}

/** "Instagram reel", or with a quantity "2 Instagram reels". */
export function lineSummary(line: {
  platform: Platform;
  kind: DeliverableKind;
  quantity?: number;
}): string {
  if (line.quantity === undefined) {
    return `${PLATFORM_RULES[line.platform].label} ${kindLabel(line.kind)}`;
  }
  return deliverableText({ ...line, quantity: line.quantity });
}

// What the request pages say ---------------------------------------------------------

/** "Expires in 5 days" (rounded up), then hours in the last day, then "Expired". */
export function expiresInWords(expiresAt: Date, now: Date): string {
  const ms = expiresAt.getTime() - now.getTime();
  if (ms <= 0) return "Expired";
  const hours = Math.ceil(ms / (60 * 60 * 1000));
  if (hours <= 24)
    return `Expires in ${hours} ${hours === 1 ? "hour" : "hours"}`;
  return `Expires in ${Math.ceil(hours / 24)} days`;
}

export type HirePayment =
  | { kind: "pay"; payBy: string }
  | { kind: "ended" }
  | { kind: "cancelled" }
  | { kind: "paid" }
  | { kind: "unknown" };

/**
 * Whether the brand can still pay for the hire an accepted request made. The
 * stored status can lag the 48-hour deadline (the daily job cancels it), so
 * `awaiting_payment` past `payBy` counts as ended here, as the hire page does.
 */
export function hirePaymentState(
  hire: { status: string; payBy: string } | null,
  now: Date,
): HirePayment {
  if (!hire) return { kind: "unknown" };
  if (hire.status === "cancelled") return { kind: "cancelled" };
  if (hire.status !== "awaiting_payment") return { kind: "paid" };
  return new Date(hire.payBy).getTime() > now.getTime()
    ? { kind: "pay", payBy: hire.payBy }
    : { kind: "ended" };
}

/**
 * The links on a brand's hire pages. A rate-card order sits on a hidden
 * campaign with one application, so its breadcrumbs and "back" button lead to
 * the brand's requests instead.
 */
export function businessHireLinks(
  campaign: { id: string; title: string },
  fromRateCard: boolean,
): {
  crumbs: { href: string; label: string }[];
  back: { href: string; label: string };
} {
  const board = { href: "/business/board", label: "Hiring board" };
  if (fromRateCard) {
    return {
      crumbs: [board, { href: "/business/requests", label: "Requests" }],
      back: { href: "/business/requests", label: "Back to requests" },
    };
  }
  const applications = `/business/campaigns/${campaign.id}/applications`;
  return {
    crumbs: [
      board,
      { href: `/business/campaigns/${campaign.id}`, label: campaign.title },
      { href: applications, label: "Applications" },
    ],
    back: { href: applications, label: "Back to applications" },
  };
}
