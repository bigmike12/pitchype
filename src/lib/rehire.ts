// Rehire offers ("Work with them again"): the rules and words for an offer a
// business sends a creator it already worked with. Mirrors the checks on
// `rehire_offers` in supabase/migrations/20261221100000_rehire_offers.sql (the
// database has the final say); design in
// docs/superpowers/specs/2026-12-20-rehire-offers-design.md. Pure, so it can be
// unit-tested; today's date is passed in as a Lagos "YYYY-MM-DD".
//
// Nothing here repeats a rule that lives elsewhere: contact details, the price
// and the dates come from campaign.ts, a UGC offer's terms go through the UGC
// campaign form's own parser (ugc.ts), the fee from fees.ts and the countdown
// words from rate-card.ts.

import {
  addDays,
  contactProblem,
  isDay,
  isDeliverableKind,
  MAX_DAYS_AHEAD,
  MAX_QUANTITY,
  MIN_PRICE_NAIRA,
  parsePrice,
  TITLE_MAX,
  tidy,
  type Deliverable,
} from "./campaign.ts";
import { isPlatform } from "./creator-profile.ts";
import { parseDraftsRequired } from "./drafts.ts";
import { feeExample } from "./fees.ts";
import { text } from "./form-data.ts";
import { KOBO_PER_NAIRA } from "./money.ts";
import { expiresInWords } from "./rate-card.ts";
import { refusalText, type Refusal } from "./refusals.ts";
import {
  parseUgcForm,
  UGC_CONTENT_FORMATS,
  UGC_LANGUAGES,
  UGC_USAGE_PLATFORMS,
  type UgcTerms,
} from "./ugc.ts";

export const REHIRE_LIMITS = {
  minPriceKobo: MIN_PRICE_NAIRA * KOBO_PER_NAIRA,
  briefMin: 20,
  briefMax: 2000,
  noteMax: 500,
  reasonMin: 2,
  reasonMax: 200,
  offerDays: 5,
  minDaysAhead: 8,
};

/** An influencer offer lists up to this many lines of work. */
export const MAX_OFFER_DELIVERABLES = 6;
const TITLE_MIN = 5;

export type RehireOfferInput = {
  campaignType: "influencer" | "ugc";
  title: string;
  brief: string;
  priceNaira: string;
  deliverBy: string;
  note: string;
  deliverables: { platform: string; kind: string; quantity: string }[];
  terms: Record<string, unknown> | null;
  /** Creators send a draft for approval before they post (frozen on the offer). */
  draftsRequired: boolean;
};

/** What the database stores for an offer once every check has passed. */
export type CheckedRehireOffer = {
  campaignType: "influencer" | "ugc";
  title: string;
  brief: string;
  priceKobo: number;
  deliverBy: string;
  note: string | null;
  deliverables: Deliverable[];
  terms: UgcTerms | null;
  draftsRequired: boolean;
};

type Refused = { ok: false; field: string; message: string };

const refuse = (field: string, message: string): Refused => ({
  ok: false,
  field,
  message,
});

/**
 * The UGC campaign form reads FormData, so an offer's frozen terms are laid out
 * the way that form sends them and handed to its parser: one set of UGC rules,
 * the same words. The shared fields are filled with what an offer implies (one
 * place, open to anyone in Nigeria, applications closing today, any kind of
 * content, since an offer doesn't ask).
 */
function ugcFormFor(
  terms: Record<string, unknown>,
  shared: {
    title: string;
    brief: string;
    priceNaira: string;
    deliverBy: string;
  },
  today: string,
): FormData {
  const form = new FormData();
  form.set("title", shared.title);
  form.set("brief", shared.brief);
  form.set("price", shared.priceNaira);
  form.set("places", "1");
  form.set("content_style", "creator_decides");
  form.set("where", "anywhere");
  form.set("applicationsCloseOn", today);
  form.set("deliverBy", shared.deliverBy);

  for (const [key, value] of Object.entries(terms)) {
    if (Array.isArray(value)) {
      // The UGC form's own name for the platforms creators also post on.
      const field = key === "post_on" ? "postOn" : key;
      for (const item of value) form.append(field, String(item));
    } else if (key === "rights_months") {
      form.set(key, value === null ? "none" : String(value));
    } else if (key === "samples_required" || key === "rights_portfolio") {
      form.set(key, value === false ? "no" : "yes");
    } else if (typeof value === "boolean") {
      if (value) form.set(key, "on");
    } else if (value !== null && value !== undefined) {
      form.set(key, String(value));
    }
  }
  return form;
}

const TERM_LISTS = [
  "usage_platforms",
  "talking_points",
  "dos",
  "donts",
  "languages",
];
const TERM_TEXTS = [
  "product",
  "objective",
  "content_format",
  "max_video_seconds",
  "deliverables_per_creator",
  "script_mode",
  "script",
  "equipment_note",
  "rights_months",
  "rights_territory",
];
const TERM_TICKS = [
  "rights_organic_social",
  "rights_paid_ads",
  "rights_website",
  "rights_product_pages",
  "rights_email",
  "rights_repost_by_others",
];

/**
 * The offer form's fields. The shared ones carry the campaign forms' names
 * (title, brief, price, deliverBy) plus `note` and a hidden `campaignType`;
 * influencer rows are the campaign form's repeated deliverablePlatform,
 * deliverableKind and deliverableQuantity; a content offer's terms use the UGC
 * form's own names (parseUgcForm). Nothing is checked here: checkRehireOffer()
 * does that. Null when the offer's type is missing or unknown.
 */
export function parseRehireOfferForm(form: FormData): RehireOfferInput | null {
  const campaignType = text(form, "campaignType");
  if (campaignType !== "influencer" && campaignType !== "ugc") return null;

  const input: RehireOfferInput = {
    campaignType,
    title: text(form, "title"),
    brief: text(form, "brief"),
    priceNaira: text(form, "price"),
    deliverBy: text(form, "deliverBy"),
    note: text(form, "note"),
    deliverables: [],
    terms: null,
    draftsRequired: parseDraftsRequired(form),
  };

  if (campaignType === "influencer") {
    const platforms = form.getAll("deliverablePlatform").map(String);
    const kinds = form.getAll("deliverableKind").map(String);
    const quantities = form.getAll("deliverableQuantity").map(String);
    input.deliverables = platforms.map((platform, index) => ({
      platform,
      kind: kinds[index] ?? "",
      quantity: quantities[index] ?? "",
    }));
    return input;
  }

  const terms: Record<string, unknown> = {};
  for (const name of TERM_LISTS) {
    terms[name] = form
      .getAll(name)
      .filter((value): value is string => typeof value === "string");
  }
  for (const name of TERM_TEXTS) terms[name] = text(form, name);
  for (const name of TERM_TICKS) terms[name] = text(form, name) === "on";
  // Carried over from the source campaign and not editable here: the form posts
  // it as hidden `postOn` fields, the UGC form's own name.
  terms.post_on = form
    .getAll("postOn")
    .filter((value): value is string => typeof value === "string");
  terms.samples_required = text(form, "samples_required") !== "no";
  terms.rights_portfolio = text(form, "rights_portfolio") !== "no";
  input.terms = terms;
  return input;
}

/**
 * The words for a refusal on an offer. The rate card's "brief" words are shared
 * with offers, but an offer also has a title and a note that are checked the
 * same way, so its words say so.
 */
export function rehireRefusalText(reason: Refusal): string {
  if (reason === "brief_invalid") {
    return "Check the title, brief and note: the title 5 to 100 characters, the brief 20 to 2,000, the note up to 500, with no phone numbers, emails or links to other apps.";
  }
  // The shared words say "before you apply"; an offer is accepted, not applied to.
  if (reason === "usage_terms_not_accepted") {
    return "Tick the box to accept the usage terms before you accept this offer.";
  }
  return refusalText(reason);
}

/** The work an influencer offer asks for: 1 to 6 lines, each from the allowed kinds. */
function checkDeliverables(
  rows: RehireOfferInput["deliverables"],
): Deliverable[] | string {
  const lines: Deliverable[] = [];
  for (const row of rows) {
    const quantityRaw = row.quantity.trim();
    if (row.platform === "" && row.kind === "" && quantityRaw === "") continue;
    const quantity = Number(quantityRaw);
    if (
      !isPlatform(row.platform) ||
      !isDeliverableKind(row.platform, row.kind) ||
      !/^\d+$/.test(quantityRaw) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY
    ) {
      return `Each line needs a platform, a type, and a number from 1 to ${MAX_QUANTITY}.`;
    }
    lines.push({ platform: row.platform, kind: row.kind, quantity });
  }
  if (lines.length === 0) return "Add at least one thing for them to post.";
  if (lines.length > MAX_OFFER_DELIVERABLES) {
    return `Use ${MAX_OFFER_DELIVERABLES} lines or fewer.`;
  }
  return lines;
}

/**
 * Checks what a business typed into an offer. `today` is Lagos today. Returns
 * the first thing wrong, with the field it belongs to, or the offer as it will
 * be stored.
 */
export function checkRehireOffer(
  input: RehireOfferInput,
  today: string,
): { ok: true; offer: CheckedRehireOffer } | Refused {
  const title = tidy(input.title);
  if (title.length < TITLE_MIN) {
    return refuse(
      "title",
      `Give it a title of at least ${TITLE_MIN} characters.`,
    );
  }
  if (title.length > TITLE_MAX) {
    return refuse("title", `Use ${TITLE_MAX} characters or fewer.`);
  }
  const titleContact = contactProblem(title);
  if (titleContact) return refuse("title", titleContact);

  const brief = input.brief.trim();
  if (brief.length < REHIRE_LIMITS.briefMin) {
    return refuse(
      "brief",
      `Tell them a little more: at least ${REHIRE_LIMITS.briefMin} characters (you have ${brief.length}).`,
    );
  }
  if (brief.length > REHIRE_LIMITS.briefMax) {
    return refuse(
      "brief",
      `Use ${REHIRE_LIMITS.briefMax.toLocaleString("en-NG")} characters or fewer (you have ${brief.length.toLocaleString("en-NG")}).`,
    );
  }
  const briefContact = contactProblem(brief);
  if (briefContact) return refuse("brief", briefContact);

  const price = parsePrice(input.priceNaira);
  if ("error" in price) return refuse("price", price.error);

  const deliverBy = input.deliverBy.trim();
  if (!isDay(deliverBy)) {
    return refuse("deliverBy", "Choose the day the work is due.");
  }
  if (deliverBy < addDays(today, REHIRE_LIMITS.minDaysAhead)) {
    return refuse(
      "deliverBy",
      `Give them at least ${REHIRE_LIMITS.minDaysAhead} days from today, so they have time to answer and make it.`,
    );
  }
  if (deliverBy > addDays(today, MAX_DAYS_AHEAD + 90)) {
    return refuse("deliverBy", "Choose a day within the next 15 months.");
  }

  const note = tidy(input.note);
  if (note.length > REHIRE_LIMITS.noteMax) {
    return refuse(
      "note",
      `Use ${REHIRE_LIMITS.noteMax} characters or fewer (you have ${note.length}).`,
    );
  }
  const noteContact = contactProblem(note);
  if (noteContact) return refuse("note", noteContact);

  const common = {
    title,
    brief,
    priceKobo: price.kobo,
    deliverBy,
    note: note === "" ? null : note,
    draftsRequired: input.draftsRequired,
  };

  if (input.campaignType === "influencer") {
    if (input.terms !== null) {
      return refuse("terms", "Usage terms belong to content offers only.");
    }
    const deliverables = checkDeliverables(input.deliverables);
    if (typeof deliverables === "string") {
      return refuse("deliverables", deliverables);
    }
    return {
      ok: true,
      offer: {
        campaignType: "influencer",
        ...common,
        deliverables,
        terms: null,
      },
    };
  }

  if (input.deliverables.length > 0) {
    return refuse(
      "deliverables",
      "A content offer lists its pieces in the brief and terms.",
    );
  }
  if (input.terms === null) {
    return refuse("terms", "Fill in the content brief and usage terms.");
  }
  const parsed = parseUgcForm(
    ugcFormFor(
      input.terms,
      { title, brief, priceNaira: input.priceNaira, deliverBy },
      today,
    ),
    today,
  );
  if (!parsed.ok) {
    const [field, message] = Object.entries(parsed.errors)[0] ?? [
      "terms",
      "Check the usage terms.",
    ];
    return refuse(field, message);
  }
  return {
    ok: true,
    offer: {
      campaignType: "ugc",
      ...common,
      deliverables: [],
      terms: parsed.value.terms,
    },
  };
}

/** What the business pays for an offer at this price: the price plus the fee on top. */
export function rehireFeePreview(priceKobo: number): {
  priceKobo: number;
  businessFeeKobo: number;
  businessPaysKobo: number;
} {
  const { businessFeeKobo, businessPaysKobo } = feeExample(priceKobo);
  return { priceKobo, businessFeeKobo, businessPaysKobo };
}

export type RehireOfferState =
  "pending" | "accepted" | "declined" | "lapsed" | "withdrawn";

/**
 * The line both people see about an offer. A pending offer past its time reads
 * as run out at once, because the stored status can lag the daily job.
 */
export function rehireOfferWords(
  state: RehireOfferState,
  expiresAt: Date,
  now: Date,
): string {
  switch (state) {
    case "pending":
      return expiresAt.getTime() <= now.getTime()
        ? "Ran out of time"
        : `Waiting for an answer · ${expiresInWords(expiresAt, now)}`;
    case "accepted":
      return "Accepted";
    case "declined":
      return "Declined";
    case "lapsed":
      return "Ran out of time";
    case "withdrawn":
      return "Withdrawn";
  }
}

// The form's starting point ------------------------------------------------------------

/** The parts of an earlier hire's prefill that a text check or tidy looks at. */
type PrefillText = {
  title: string;
  brief: string;
  deliverables: Deliverable[];
  terms: UgcTerms | null;
};

const trimmed = (value: string) => value.trim();
const nonBlank = (items: string[]) =>
  items.map(trimmed).filter((item) => item !== "");

/**
 * Whether the creator ticked the usage-terms box. Only a ticked box counts: a
 * missing, empty or other value is "not agreed", never agreed by default.
 */
export function usageTermsTicked(form: FormData): boolean {
  return text(form, "accept_usage_terms") === "on";
}

/** "a", "a and b", "a, b and c". */
function andList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const labelOf = (
  options: readonly { value: string; label: string }[],
  value: string,
) => options.find((option) => option.value === value)?.label ?? value;

/**
 * What a content offer carries over from the old brief without letting the
 * business edit it, one phrase per field that is set, for the form's "Same as
 * before" line. It reads the same terms the form posts as hidden fields. The
 * pieces count is left out: it is an input of its own on the form.
 */
export function carriedTermsWords(terms: UgcTerms): string[] {
  const words: string[] = [];
  const hasVideo =
    terms.content_format === "video" || terms.content_format === "mixed";
  const length =
    hasVideo && terms.max_video_seconds
      ? `, up to ${terms.max_video_seconds} seconds`
      : "";
  words.push(
    `${labelOf(UGC_CONTENT_FORMATS, terms.content_format).toLowerCase()}${length}`,
  );
  if (terms.usage_platforms.length > 0) {
    words.push(
      `for ${andList(terms.usage_platforms.map((p) => labelOf(UGC_USAGE_PLATFORMS, p)))}`,
    );
  }
  words.push(
    {
      provided: "your script",
      optional: "an optional script",
      creator_writes: "the creator writes the script",
    }[terms.script_mode],
  );
  if (terms.languages.length > 0) {
    words.push(
      `in ${andList(terms.languages.map((l) => labelOf(UGC_LANGUAGES, l)))}`,
    );
  }
  const lists = [
    terms.talking_points.length > 0 ? "talking points" : "",
    terms.dos.length > 0 ? "dos" : "",
    terms.donts.length > 0 ? "don’ts" : "",
  ].filter((name) => name !== "");
  if (lists.length > 0) words.push(andList(lists));
  if (terms.equipment_note) words.push("an equipment note");
  if (terms.samples_required) words.push("a sample before filming");
  return words;
}

/**
 * An earlier campaign's words with the stray spaces taken off, so a prefill
 * that was fine when it was written is still fine to send. Nothing is cut: a
 * brief that is too long stays long, and rehirePrefillNotes() says so.
 */
export function tidyRehirePrefill<T extends PrefillText>(prefill: T): T {
  const terms = prefill.terms;
  return {
    ...prefill,
    title: tidy(prefill.title),
    brief: prefill.brief.trim(),
    terms: terms && {
      ...terms,
      product: trimmed(terms.product),
      objective: trimmed(terms.objective),
      usage_platforms: nonBlank(terms.usage_platforms),
      talking_points: nonBlank(terms.talking_points),
      dos: nonBlank(terms.dos),
      donts: nonBlank(terms.donts),
      languages: nonBlank(terms.languages),
      script: terms.script?.trim() || null,
      equipment_note: terms.equipment_note?.trim() || null,
    },
  };
}

/**
 * What in a prefill is more than an offer allows, in words for the form. An
 * old brief can be up to 3,000 characters and an old influencer job up to 20
 * lines; an offer takes 2,000 and 6. The form shows these beside the field and
 * leaves the text for the business to shorten.
 */
export function rehirePrefillNotes(prefill: {
  brief: string;
  deliverables: readonly unknown[];
}): {
  brief: string | null;
  deliverables: string | null;
} {
  const lines = prefill.deliverables.length;
  return {
    brief:
      prefill.brief.length > REHIRE_LIMITS.briefMax
        ? `Your old brief is longer than an offer allows (${REHIRE_LIMITS.briefMax.toLocaleString("en-NG")} characters). Shorten it to send.`
        : null,
    deliverables:
      lines > MAX_OFFER_DELIVERABLES
        ? `Your old job lists ${lines} lines and an offer allows ${MAX_OFFER_DELIVERABLES}. Remove some to send.`
        : null,
  };
}

/**
 * The field errors that have no input on the screen to sit beside (a UGC
 * offer carries its script, lists and so on from the old brief), in the order
 * they came, so the form can still say them above the send button.
 */
export function unplacedErrors(
  errors: Partial<Record<string, string>> | undefined,
  placed: readonly string[],
): string[] {
  return Object.entries(errors ?? {}).flatMap(([field, message]) =>
    message !== undefined && !placed.includes(field) ? [message] : [],
  );
}
