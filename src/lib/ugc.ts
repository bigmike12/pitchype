// UGC campaigns: the rules in one pure module. No framework or provider
// imports, so it can be unit-tested. The limits mirror
// supabase/migrations/20261220100050_ugc_campaign_terms.sql, and the keys of
// UgcCampaignInput are the jsonb keys save_ugc_campaign_draft() reads
// (20261220100100), so the parsed value goes to the database as it is. Where the
// database only counts a list (usage_platforms, languages), the allowed values
// are checked here. Design: docs/superpowers/specs/2026-12-19-ugc-campaigns-design.md.
//
// Wording about the licence says what was ticked and when each side accepted.
// It makes no claim about legal effect (CLAUDE.md §6.4).

import {
  ATTACHMENT_LINK_HOSTS,
  MAX_CAMPAIGN_NICHES,
  MAX_DAYS_AHEAD,
  addDays,
  contactProblem,
  formatDay,
  hostOnList,
  isContentStyle,
  isDay,
  lagosToday,
  parsePrice,
  places,
  tidy,
  wording,
  type ContentStyle,
} from "./campaign.ts";
import { findContactDetails } from "./contact-details.ts";
import { text } from "./form-data.ts";
import { isNigerianState, type NigerianState } from "./profile.ts";
import { refusalText } from "./refusals.ts";

// What the business chooses ---------------------------------------------------------

export const UGC_CONTENT_FORMATS = [
  { value: "video", label: "Video" },
  { value: "image", label: "Images" },
  { value: "carousel", label: "Carousel" },
  { value: "mixed", label: "Video and images" },
] as const;
export type UgcContentFormat = (typeof UGC_CONTENT_FORMATS)[number]["value"];

export const UGC_SCRIPT_MODES = [
  { value: "provided", label: "I will give a script" },
  {
    value: "optional",
    label: "A script is optional, creators may write their own",
  },
  { value: "creator_writes", label: "The creator writes it" },
] as const;
export type UgcScriptMode = (typeof UGC_SCRIPT_MODES)[number]["value"];

// Where the content will run (at most 6 in the database).
export const UGC_USAGE_PLATFORMS = [
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
  { value: "facebook", label: "Facebook" },
  { value: "youtube", label: "YouTube" },
  { value: "x", label: "X" },
  { value: "other", label: "Somewhere else" },
] as const;

// At most 5 per campaign (the database).
export const UGC_LANGUAGES = [
  { value: "english", label: "English" },
  { value: "pidgin", label: "Pidgin" },
  { value: "yoruba", label: "Yoruba" },
  { value: "igbo", label: "Igbo" },
  { value: "hausa", label: "Hausa" },
  { value: "french", label: "French" },
] as const;

/** The five uses a business can ask for; at least one is needed. Keys are the column suffixes. */
export const UGC_RIGHTS = [
  { key: "organic_social", label: "Organic social posts" },
  { key: "paid_ads", label: "Paid ads" },
  { key: "website", label: "Website" },
  { key: "product_pages", label: "Product pages" },
  { key: "email", label: "Email" },
] as const;

/** How long the permission lasts; null in the database means no end date. */
export const UGC_RIGHTS_MONTHS = [3, 6, 12, 24] as const;

export const UGC_TERRITORIES = [
  { value: "nigeria", label: "Nigeria" },
  { value: "africa", label: "Africa" },
  { value: "worldwide", label: "Worldwide" },
] as const;

// File and video hosts a creator may deliver through. No social or chat hosts.
export const UGC_DELIVERABLE_HOSTS: readonly string[] = [
  "drive.google.com",
  "dropbox.com",
  "onedrive.live.com",
  "1drv.ms",
  "sharepoint.com",
  "icloud.com",
  "wetransfer.com",
  "we.tl",
  "youtube.com",
  "youtu.be",
  "vimeo.com",
];

export const UGC_PRODUCT_MAX = 200;
export const UGC_OBJECTIVE_MAX = 300;
export const UGC_POINTS_MAX_ITEMS = 8;
export const UGC_POINT_MAX_CHARS = 200;
export const UGC_SCRIPT_MAX = 2000;
export const UGC_EQUIPMENT_MAX = 300;
export const UGC_MAX_LANGUAGES = 5;
export const UGC_MAX_USAGE_PLATFORMS = 6;
export const UGC_MAX_DELIVERABLES = 10;
/** Links in one submission, pieces and live posts together (submit_work() and the column allow 10). */
const MAX_SUBMISSION_LINKS = 10;
export const UGC_MIN_VIDEO_SECONDS = 5;
export const UGC_MAX_VIDEO_SECONDS = 600;
const MAX_DELIVERABLE_URL_LENGTH = 500;

// Where a creator may also be asked to post the content (the database's check on
// ugc_campaign_terms.post_on lists the same four). Empty means delivery only.
export type PostPlatform = "tiktok" | "instagram" | "youtube" | "x";
export const POST_PLATFORMS: readonly PostPlatform[] = [
  "tiktok",
  "instagram",
  "youtube",
  "x",
];
export const POST_PLATFORM_LABELS: Record<PostPlatform, string> = {
  tiktok: "TikTok",
  instagram: "Instagram",
  youtube: "YouTube",
  x: "X",
};
const POST_PLATFORM_HOSTS: Record<PostPlatform, readonly string[]> = {
  tiktok: ["tiktok.com", "vm.tiktok.com"],
  instagram: ["instagram.com"],
  youtube: ["youtube.com", "youtu.be", "m.youtube.com"],
  x: ["x.com", "twitter.com"],
};

/** The hosts a live post on this platform may be linked from (and their subdomains). */
export function postPlatformHosts(platform: PostPlatform): readonly string[] {
  return POST_PLATFORM_HOSTS[platform];
}

export function isPostPlatform(value: unknown): value is PostPlatform {
  return POST_PLATFORMS.some((platform) => platform === value);
}

/** "TikTok", "TikTok or Instagram", "TikTok, Instagram or X". */
export function platformWords(platforms: readonly PostPlatform[]): string {
  const names = platforms.map((platform) => POST_PLATFORM_LABELS[platform]);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

// The shape sent to the database ----------------------------------------------------

/** The `terms` argument of save_ugc_campaign_draft(): the ugc_campaign_terms columns. */
export type UgcTerms = {
  product: string;
  objective: string;
  content_format: UgcContentFormat;
  usage_platforms: string[];
  max_video_seconds: number | null;
  deliverables_per_creator: number;
  talking_points: string[];
  dos: string[];
  donts: string[];
  script_mode: UgcScriptMode;
  script: string | null;
  languages: string[];
  equipment_note: string | null;
  samples_required: boolean;
  rights_organic_social: boolean;
  rights_paid_ads: boolean;
  rights_website: boolean;
  rights_product_pages: boolean;
  rights_email: boolean;
  rights_repost_by_others: boolean;
  rights_portfolio: boolean;
  /** Null: no end date. */
  rights_months: number | null;
  rights_territory: "nigeria" | "africa" | "worldwide";
  /** Platforms the creator must also post the content on; empty: delivery only. */
  post_on: PostPlatform[];
};

/** The `shared` argument: the fields every campaign has. */
export type UgcShared = {
  title: string;
  brief: string;
  guidelines: string | null;
  niches: string[];
  /** Empty: anywhere in Nigeria. */
  states: NigerianState[];
  price_kobo: number;
  places: number;
  applications_close_on: string;
  deliver_by: string;
  content_style: ContentStyle | null;
};

export type UgcCampaignInput = { shared: UgcShared; terms: UgcTerms };

// The form --------------------------------------------------------------------------

const oneOf = <T extends string>(
  options: readonly { value: T }[],
  value: string,
): value is T => options.some((option) => option.value === value);

/** A whole number as typed, or null when it isn't one. */
function wholeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

/** Distinct values from a repeated field, in order; blanks are skipped. */
function chosen(form: FormData, name: string): string[] {
  const values = form
    .getAll(name)
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter((v) => v !== "");
  return [...new Set(values)];
}

/**
 * A short list of points from repeated inputs. A row left empty is skipped; a
 * row holding only spaces is refused, so nothing blank reaches the database.
 */
function points(
  form: FormData,
  name: string,
  what: string,
  errors: Record<string, string>,
): string[] {
  const rows = form
    .getAll(name)
    .filter((v): v is string => typeof v === "string")
    .filter((v) => v !== "");
  const items = rows.map((row) => tidy(row));
  if (items.some((item) => item === "")) {
    errors[name] = `Remove the empty ${what} or write something in it.`;
    return [];
  }
  if (items.length > UGC_POINTS_MAX_ITEMS) {
    errors[name] = `Use ${UGC_POINTS_MAX_ITEMS} ${what}s or fewer.`;
  } else if (items.some((item) => item.length > UGC_POINT_MAX_CHARS)) {
    errors[name] =
      `Keep each ${what} to ${UGC_POINT_MAX_CHARS} characters or fewer.`;
  } else {
    const problem = items.map(contactProblem).find((p) => p !== null);
    if (problem) errors[name] = problem;
  }
  return items;
}

/**
 * The UGC campaign form. `today` is Lagos today ("YYYY-MM-DD"); `nicheSlugs`,
 * when given, drops niches that aren't on the current list (the influencer
 * form does the same). Field names: the shared ones are the influencer form's
 * (title, brief, guidelines, niches, where, states, price, places,
 * applicationsCloseOn, deliverBy, content_style); the terms use their column
 * names, with repeated inputs for lists and `rights_*` ticked as "on".
 * `rights_portfolio` and `samples_required` are yes unless the value is "no".
 */
export function parseUgcForm(
  form: FormData,
  today: string,
  nicheSlugs?: readonly string[],
):
  | { ok: true; value: UgcCampaignInput }
  | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const { title, brief, guidelines } = wording(form, errors);

  // Shared with the influencer form -------------------------------------------------
  const niches = chosen(form, "niches").filter(
    (slug) => nicheSlugs === undefined || nicheSlugs.includes(slug),
  );
  if (niches.length > MAX_CAMPAIGN_NICHES) {
    errors.niches = `Choose up to ${MAX_CAMPAIGN_NICHES} niches, or none for any niche.`;
  }
  const states =
    text(form, "where") === "states"
      ? chosen(form, "states").filter(isNigerianState)
      : [];
  if (text(form, "where") === "states" && states.length === 0) {
    errors.states = "Choose at least one state, or anywhere we operate.";
  }

  const price = parsePrice(text(form, "price"));
  if ("error" in price) errors.price = price.error;
  const placeCount = places(form, errors);

  const applicationsCloseOn = text(form, "applicationsCloseOn");
  const deliverBy = text(form, "deliverBy");
  const latest = addDays(today, MAX_DAYS_AHEAD);
  if (!isDay(applicationsCloseOn)) {
    errors.applicationsCloseOn = "Choose when applications close.";
  } else if (applicationsCloseOn < today) {
    errors.applicationsCloseOn = "Choose today or a later day.";
  } else if (applicationsCloseOn > latest) {
    errors.applicationsCloseOn = "Choose a day within the next year.";
  }
  if (!isDay(deliverBy)) {
    errors.deliverBy = "Choose the day the work is due.";
  } else if (isDay(applicationsCloseOn) && deliverBy < applicationsCloseOn) {
    errors.deliverBy = "Make this on or after the day applications close.";
  } else if (deliverBy > addDays(latest, 90)) {
    errors.deliverBy = "Choose a day within the next 15 months.";
  }

  const styleRaw = text(form, "content_style");
  if (styleRaw === "") {
    errors.content_style = "Choose the kind of content you want.";
  } else if (!isContentStyle(styleRaw)) {
    errors.content_style = "Choose a kind of content from the list.";
  }

  // The brief -----------------------------------------------------------------------
  const product = tidy(text(form, "product"));
  if (product.length < 2)
    errors.product = "Say what the content is for, in at least 2 characters.";
  else if (product.length > UGC_PRODUCT_MAX)
    errors.product = `Use ${UGC_PRODUCT_MAX} characters or fewer.`;
  else if (contactProblem(product)) errors.product = contactProblem(product)!;

  const objective = tidy(text(form, "objective"));
  if (objective === "")
    errors.objective = "Say what the content should achieve.";
  else if (objective.length > UGC_OBJECTIVE_MAX)
    errors.objective = `Use ${UGC_OBJECTIVE_MAX} characters or fewer.`;
  else if (contactProblem(objective))
    errors.objective = contactProblem(objective)!;

  const formatRaw = text(form, "content_format");
  if (!oneOf(UGC_CONTENT_FORMATS, formatRaw)) {
    errors.content_format = "Choose the kind of content you want.";
  }

  const usagePlatforms = chosen(form, "usage_platforms");
  if (
    usagePlatforms.length > UGC_MAX_USAGE_PLATFORMS ||
    usagePlatforms.some((p) => !oneOf(UGC_USAGE_PLATFORMS, p))
  ) {
    errors.usage_platforms = "Choose where the content will run from the list.";
  }

  // A length means something only for video; images and carousels have none.
  const lengthRaw = text(form, "max_video_seconds").trim();
  let maxVideoSeconds: number | null = null;
  if (formatRaw === "video" || formatRaw === "mixed") {
    if (lengthRaw !== "") {
      maxVideoSeconds = wholeNumber(lengthRaw);
      if (
        maxVideoSeconds === null ||
        maxVideoSeconds < UGC_MIN_VIDEO_SECONDS ||
        maxVideoSeconds > UGC_MAX_VIDEO_SECONDS
      ) {
        errors.max_video_seconds = `Enter a length in seconds, from ${UGC_MIN_VIDEO_SECONDS} to ${UGC_MAX_VIDEO_SECONDS}.`;
        maxVideoSeconds = null;
      }
    }
  }

  const perCreator = wholeNumber(text(form, "deliverables_per_creator"));
  if (
    perCreator === null ||
    perCreator < 1 ||
    perCreator > UGC_MAX_DELIVERABLES
  ) {
    errors.deliverables_per_creator = `Enter how many pieces each creator makes, from 1 to ${UGC_MAX_DELIVERABLES}.`;
  }

  const talkingPoints = points(form, "talking_points", "talking point", errors);
  const dos = points(form, "dos", "do", errors);
  const donts = points(form, "donts", "don't", errors);

  const scriptMode = text(form, "script_mode");
  if (!oneOf(UGC_SCRIPT_MODES, scriptMode)) {
    errors.script_mode = "Choose how the script works.";
  }
  const scriptRaw = text(form, "script").trim();
  let script: string | null = null;
  if (scriptMode === "provided") {
    if (scriptRaw === "")
      errors.script = "Add the script creators should follow.";
    else if (scriptRaw.length > UGC_SCRIPT_MAX)
      errors.script = `Use ${UGC_SCRIPT_MAX} characters or fewer.`;
    else if (contactProblem(scriptRaw))
      errors.script = contactProblem(scriptRaw)!;
    else script = scriptRaw;
  }

  // The creators --------------------------------------------------------------------
  const languages = chosen(form, "languages");
  if (
    languages.length > UGC_MAX_LANGUAGES ||
    languages.some((l) => !oneOf(UGC_LANGUAGES, l))
  ) {
    errors.languages = `Choose up to ${UGC_MAX_LANGUAGES} languages from the list.`;
  }
  const equipmentRaw = tidy(text(form, "equipment_note"));
  if (equipmentRaw.length > UGC_EQUIPMENT_MAX)
    errors.equipment_note = `Use ${UGC_EQUIPMENT_MAX} characters or fewer.`;
  else if (contactProblem(equipmentRaw))
    errors.equipment_note = contactProblem(equipmentRaw)!;

  // The usage rights ----------------------------------------------------------------
  const ticked = (name: string) => text(form, name) === "on";
  const rights = {
    rights_organic_social: ticked("rights_organic_social"),
    rights_paid_ads: ticked("rights_paid_ads"),
    rights_website: ticked("rights_website"),
    rights_product_pages: ticked("rights_product_pages"),
    rights_email: ticked("rights_email"),
  };
  if (!Object.values(rights).some(Boolean)) {
    errors.rights = "Tick at least one way you will use the content.";
  }

  // Platforms the creator also posts on. Repeated checkboxes named postOn; a value
  // that isn't a platform is ignored (only our own form sends them).
  const postOn = chosen(form, "postOn").filter(isPostPlatform);
  // A final submission carries every piece's link plus at least one live post
  // link, and submit_work() takes at most 10 links, so 10 pieces could never be
  // sent in. The database holds the same cap (ugc_terms_post_on_deliverables_check).
  if (
    postOn.length > 0 &&
    perCreator !== null &&
    perCreator > MAX_SUBMISSION_LINKS - 1 &&
    !errors.deliverables_per_creator
  ) {
    errors.deliverables_per_creator = `When creators also post, ask for at most ${MAX_SUBMISSION_LINKS - 1} pieces so the live post link fits in the ${MAX_SUBMISSION_LINKS} links a submission allows.`;
  }

  const monthsRaw = text(form, "rights_months");
  let rightsMonths: number | null = null;
  if (monthsRaw !== "none") {
    const months = wholeNumber(monthsRaw);
    if (
      months !== null &&
      (UGC_RIGHTS_MONTHS as readonly number[]).includes(months)
    ) {
      rightsMonths = months;
    } else {
      errors.rights_months =
        "Choose how long you will use the content, or no end date.";
    }
  }
  const territory = text(form, "rights_territory");
  if (!oneOf(UGC_TERRITORIES, territory)) {
    errors.rights_territory = "Choose where you will use the content.";
  }

  if (Object.keys(errors).length > 0 || "error" in price) {
    return { ok: false, errors };
  }
  // Narrowing the checks above can't express for the compiler.
  if (
    !oneOf(UGC_CONTENT_FORMATS, formatRaw) ||
    !oneOf(UGC_SCRIPT_MODES, scriptMode) ||
    !oneOf(UGC_TERRITORIES, territory) ||
    perCreator === null
  ) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      shared: {
        title,
        brief,
        guidelines,
        niches,
        states: states as NigerianState[],
        price_kobo: price.kobo,
        places: placeCount,
        applications_close_on: applicationsCloseOn,
        deliver_by: deliverBy,
        content_style: isContentStyle(styleRaw) ? styleRaw : null,
      },
      terms: {
        product,
        objective,
        content_format: formatRaw,
        usage_platforms: usagePlatforms,
        max_video_seconds: maxVideoSeconds,
        deliverables_per_creator: perCreator,
        talking_points: talkingPoints,
        dos,
        donts,
        script_mode: scriptMode,
        script,
        languages,
        equipment_note: equipmentRaw === "" ? null : equipmentRaw,
        samples_required: text(form, "samples_required") !== "no",
        ...rights,
        rights_repost_by_others: ticked("rights_repost_by_others"),
        rights_portfolio: text(form, "rights_portfolio") !== "no",
        rights_months: rightsMonths,
        rights_territory: territory,
        post_on: postOn,
      },
    },
  };
}

// Words about the licence ------------------------------------------------------------

export type RightsTerms = Pick<
  UgcTerms,
  | "rights_organic_social"
  | "rights_paid_ads"
  | "rights_website"
  | "rights_product_pages"
  | "rights_email"
  | "rights_repost_by_others"
  | "rights_months"
  | "rights_territory"
> & {
  /** Absent reads as none: terms frozen before the posting duty existed. */
  post_on?: readonly PostPlatform[];
};

/**
 * The sentence that says what the licence is, for each reader: shown in the
 * terms card and again inside the creator's agreement box, so the consent text
 * stands on its own. Says what happens, claims nothing about legal effect.
 */
export const UGC_LICENCE_WORDS = {
  business:
    "You get a licence for what is ticked once payment is released; the creator keeps the copyright.",
  creator:
    "The business gets a licence for what is ticked once payment is released; you keep the copyright.",
  admin:
    "The business gets a licence for what is ticked once payment is released; the creator keeps the copyright.",
} as const;

/**
 * The one place that words the permission: what was ticked, how long, where.
 * Portfolio use is the creator's own and is not listed here.
 */
export function rightsSummary(terms: RightsTerms): string[] {
  const words: string[] = UGC_RIGHTS.filter(
    (right) => terms[`rights_${right.key}`],
  ).map((right) => right.label);
  if (terms.rights_repost_by_others) words.push("Reposting by other creators");
  words.push(
    terms.rights_months == null
      ? "No end date"
      : `For ${terms.rights_months} months`,
  );
  words.push(
    UGC_TERRITORIES.find((t) => t.value === terms.rights_territory)?.label ??
      terms.rights_territory,
  );
  // The duty to post is not part of the licence, but it is part of what the
  // creator agrees to, so it is worded here with the rest.
  if (terms.post_on && terms.post_on.length > 0) {
    words.push(`Creator also posts on ${platformWords(terms.post_on)}`);
  }
  return words;
}

/**
 * Where a hire's licence stands, from hire_usage_agreement(): `state` is
 * none, pending, active or ended; the times are the database's timestamps.
 */
export function licenceWindow(
  state: "none" | "pending" | "active" | "ended",
  startsAt: string | null,
  endsAt: string | null,
): string {
  const day = (when: string) => formatDay(lagosToday(new Date(when)));
  switch (state) {
    case "none":
      return "No licence: the work was not released in full.";
    case "pending":
      return "Starts if the payment is released in full.";
    case "active":
      if (!startsAt) return "Active.";
      return endsAt
        ? `Active from ${day(startsAt)} until ${day(endsAt)}.`
        : `Active from ${day(startsAt)}, with no end date.`;
    case "ended":
      return endsAt ? `Ended on ${day(endsAt)}.` : "Ended.";
  }
}

// Delivery --------------------------------------------------------------------------

/**
 * One link as typed: https, on a listed host (or a subdomain of one), no
 * login in it, no port other than the default, no trailing dot on the host,
 * and not over 500 characters. Returns the link as the URL parser writes it,
 * so what is stored and compared is the normal form.
 */
export function checkLink(
  entry: string,
  hosts: readonly string[],
  hostMessage: string,
): { ok: true; href: string } | { ok: false; message: string } {
  let url: URL;
  try {
    url = new URL(entry);
  } catch {
    return {
      ok: false,
      message: "Enter each link in full, starting with https://",
    };
  }
  if (url.protocol !== "https:") {
    return { ok: false, message: "Use secure links, starting with https://" };
  }
  if (url.username !== "" || url.password !== "" || url.port !== "") {
    return {
      ok: false,
      message: "Use the plain link, with no username, password or port in it.",
    };
  }
  if (url.hostname.endsWith(".") || !hostOnList(url.hostname, hosts)) {
    return { ok: false, message: hostMessage };
  }
  if (url.href.length > MAX_DELIVERABLE_URL_LENGTH) {
    return {
      ok: false,
      message: `Use links of ${MAX_DELIVERABLE_URL_LENGTH} characters or fewer.`,
    };
  }
  return { ok: true, href: url.href };
}

/**
 * The links a creator delivers: one per piece of content, https, on a file or
 * video host (or a subdomain of one), each different. Blank entries are ignored.
 * `expected` is the number of pieces still to link: one fewer when the creator
 * uploads a video of their own, which then counts as a piece.
 */
export function checkDeliverableLinks(
  raw: string[],
  expected: number,
): { ok: true; links: string[] } | { ok: false; message: string } {
  const entries = raw.map((entry) => entry.trim()).filter((e) => e !== "");
  if (entries.length !== expected) {
    if (expected === 0) {
      // The creator's own video counts as the last piece.
      return {
        ok: false,
        message:
          "Your video covers every piece of content, so remove the link.",
      };
    }
    return {
      ok: false,
      message: `Add ${expected === 1 ? "1 link" : `${expected} links`}, one for each piece of content. You added ${entries.length}.`,
    };
  }
  const links: string[] = [];
  let problem: string | undefined;
  // The form's own numbering: a blank box in the middle still counts as a piece.
  raw.forEach((typed, position) => {
    const entry = typed.trim();
    if (entry === "") return;
    const checked = checkLink(
      entry,
      UGC_DELIVERABLE_HOSTS,
      "Use links from Google Drive, Dropbox, OneDrive, iCloud, WeTransfer, YouTube or Vimeo.",
    );
    if (!checked.ok) {
      problem ??=
        expected > 1
          ? `Piece ${position + 1}: ${checked.message}`
          : checked.message;
      return;
    }
    links.push(checked.href);
  });
  if (problem) return { ok: false, message: problem };
  if (new Set(links).size !== links.length) {
    return { ok: false, message: "Each piece of content needs its own link." };
  }
  return { ok: true, links };
}

/**
 * The links to a creator's live posts when the campaign asks them to also post:
 * one or more, https, each on a host of a platform the business chose (or a
 * subdomain of it), each different. Blank entries are ignored. A file link from
 * a draft or delivery is not a live post and is refused with the others.
 */
export function checkLivePostLinks(
  raw: string[],
  postOn: readonly PostPlatform[],
): { ok: true; links: string[] } | { ok: false; message: string } {
  const entries = raw.map((entry) => entry.trim()).filter((e) => e !== "");
  if (entries.length === 0) {
    return { ok: false, message: "Add the link to your live post." };
  }
  const hosts = postOn.flatMap((platform) => postPlatformHosts(platform));
  const hostMessage =
    postOn.length > 0
      ? `Use the link to your post on ${platformWords(postOn)}.`
      : "This campaign does not ask for a live post.";
  const links: string[] = [];
  for (const entry of entries) {
    const checked = checkLink(entry, hosts, hostMessage);
    if (!checked.ok) return checked;
    links.push(checked.href);
  }
  if (new Set(links).size !== links.length) {
    return { ok: false, message: "Each post needs its own link." };
  }
  return { ok: true, links };
}

// The final submission ---------------------------------------------------------------

/**
 * What the final submission of a UGC hire asks for. `fileLinks`: "required" is
 * one link per piece (today's rule); "from_draft" means the files are the
 * approved draft's, so none are sent again. `liveLinks`: "required" is at
 * least one link to a live post on a chosen platform. With no live posting
 * nothing changes from before, whether or not drafts are on: a draft is only
 * an approval gate and the database holds it.
 */
export type UgcSubmissionPlan = {
  fileLinks: "required" | "from_draft" | "none";
  liveLinks: "required" | "none";
};

/**
 * With live posting and drafts on, the approved draft stands as the delivery
 * only if it carries exactly one link per piece: a draft holds 1 to 5 links
 * with no piece count, so otherwise (a short draft, or a job of 6 to 9 pieces)
 * the files are sent again with the live post, exactly as with drafts off, and
 * a denied round can always be resubmitted with the pieces.
 * `approvedDraftLinkCount` is the link count of the hire's approved draft
 * (approvedDraftLinkCount() in drafts.ts), null while none is approved. Then
 * the plan is the from_draft one: the creator's form says "send your draft
 * first" and the database refuses the final submission (`draft_not_approved`),
 * so the value only decides how a hire with no submission yet is drawn.
 */
export function ugcSubmissionPlan(
  terms: {
    post_on: readonly PostPlatform[];
    deliverables_per_creator: number;
  },
  draftsRequired: boolean,
  approvedDraftLinkCount: number | null,
): UgcSubmissionPlan {
  if (terms.post_on.length === 0) {
    return { fileLinks: "required", liveLinks: "none" };
  }
  const draftStands =
    draftsRequired &&
    (approvedDraftLinkCount === null ||
      approvedDraftLinkCount === terms.deliverables_per_creator);
  return {
    fileLinks: draftStands ? "from_draft" : "required",
    liveLinks: "required",
  };
}

/**
 * The links of a final submission under its plan: the piece links (checked as
 * today) and the live post links (checked against the platforms chosen), at
 * most 10 in all and none twice. Links the plan doesn't ask for are ignored,
 * never trusted from the form. A problem is said on the field it belongs to
 * (`links` for pieces, `liveLinks` for posts); both can be said at once.
 */
export function checkUgcFinalLinks(input: {
  plan: UgcSubmissionPlan;
  fileRaw: string[];
  liveRaw: string[];
  deliverables: number;
  postOn: readonly PostPlatform[];
}):
  | { ok: true; files: string[]; live: string[] }
  | { ok: false; errors: { links?: string; liveLinks?: string } } {
  const { plan } = input;
  const errors: { links?: string; liveLinks?: string } = {};
  let files: string[] = [];
  let live: string[] = [];

  if (plan.fileLinks === "required") {
    const checked = checkDeliverableLinks(input.fileRaw, input.deliverables);
    if (checked.ok) files = checked.links;
    else errors.links = checked.message;
  }
  if (plan.liveLinks === "required") {
    const checked = checkLivePostLinks(input.liveRaw, input.postOn);
    if (checked.ok) live = checked.links;
    else errors.liveLinks = checked.message;
  }
  if (errors.links || errors.liveLinks) return { ok: false, errors };

  if (files.length + live.length > MAX_SUBMISSION_LINKS) {
    const room = MAX_SUBMISSION_LINKS - files.length;
    return {
      ok: false,
      errors: {
        liveLinks:
          room > 0
            ? `A submission can carry at most ${MAX_SUBMISSION_LINKS} links in all. This job needs ${files.length} for the pieces, so add at most ${room} for your live posts.`
            : `A submission can carry at most ${MAX_SUBMISSION_LINKS} links in all, and this job’s ${files.length} pieces use them all, so there is no room for a live post link. Contact us so we can look at this job.`,
      },
    };
  }
  if (new Set([...files, ...live]).size !== files.length + live.length) {
    return {
      ok: false,
      errors: { liveLinks: "Each link can be used once in a submission." },
    };
  }
  return { ok: true, files, live };
}

// Previews -------------------------------------------------------------------------

export type DeliverablePreview =
  { kind: "embed"; src: string } | { kind: "link" };

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{1,12}$/;
const DRIVE_ID = /^[A-Za-z0-9_-]{10,100}$/;

/**
 * Whether a delivered link can be played in the page. An embed address is
 * built only from an id read out of the link, onto a fixed https address for
 * that player (YouTube, Vimeo, a Google Drive file); the link itself is never
 * used as the address. Anything that isn't exactly one of those shapes, with a
 * host that is exactly the player's own (no look-alikes, no login, no port),
 * and an id of plain letters, digits, "_" and "-" is just a link to open.
 */
export function deliverablePreview(href: string): DeliverablePreview {
  const plain: DeliverablePreview = { kind: "link" };
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return plain;
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.port !== ""
  ) {
    return plain;
  }
  const host = url.hostname;
  const path = url.pathname;

  if (
    host === "youtube.com" ||
    host === "www.youtube.com" ||
    host === "m.youtube.com"
  ) {
    const id =
      path === "/watch"
        ? url.searchParams.get("v")
        : /^\/(?:shorts|embed|live)\/([^/]+)\/?$/.exec(path)?.[1];
    return id && YOUTUBE_ID.test(id)
      ? { kind: "embed", src: `https://www.youtube.com/embed/${id}` }
      : plain;
  }
  if (host === "youtu.be") {
    const id = /^\/([^/]+)\/?$/.exec(path)?.[1];
    return id && YOUTUBE_ID.test(id)
      ? { kind: "embed", src: `https://www.youtube.com/embed/${id}` }
      : plain;
  }
  if (
    host === "vimeo.com" ||
    host === "www.vimeo.com" ||
    host === "player.vimeo.com"
  ) {
    const id =
      host === "player.vimeo.com"
        ? /^\/video\/([^/]+)\/?$/.exec(path)?.[1]
        : /^\/([^/]+)\/?$/.exec(path)?.[1];
    return id && VIMEO_ID.test(id)
      ? { kind: "embed", src: `https://player.vimeo.com/video/${id}` }
      : plain;
  }
  if (host === "drive.google.com") {
    const id = /^\/file\/d\/([^/]+)\/(?:view|preview)\/?$/.exec(path)?.[1];
    return id && DRIVE_ID.test(id)
      ? { kind: "embed", src: `https://drive.google.com/file/d/${id}/preview` }
      : plain;
  }
  return plain;
}

export type DeliverableScanState = "clean" | "unsafe" | "not scanned";

/**
 * How one delivered link is drawn, decided in one place. A link the scanners
 * flagged is never played and never clickable: only its host is shown, with a
 * warning. Any other https link can be opened; an embed plays only when the
 * link has a preview and wasn't flagged; "not scanned" adds a note. A link
 * that isn't https has no host and is shown as text only.
 */
export function deliverableLinkView(
  href: string,
  state: DeliverableScanState,
): {
  host: string | null;
  embed: string | null;
  openable: boolean;
  note: "flagged" | "not scanned" | null;
} {
  let host: string | null = null;
  try {
    const url = new URL(href);
    if (url.protocol === "https:") host = url.hostname.replace(/^www\./, "");
  } catch {
    // Not a link: no host, nothing to open.
  }
  const preview: DeliverablePreview =
    host && state !== "unsafe" ? deliverablePreview(href) : { kind: "link" };
  return {
    host,
    embed: preview.kind === "embed" ? preview.src : null,
    openable: host !== null && state !== "unsafe",
    note:
      state === "unsafe"
        ? "flagged"
        : state === "not scanned"
          ? "not scanned"
          : null,
  };
}

// Sample links ----------------------------------------------------------------------

export const UGC_MAX_SAMPLES = 3;
export const UGC_SAMPLE_CAPTION_MAX = 100;

export type SampleLink = { url: string; caption: string | null };

/**
 * The sample links a creator applies with: up to 3, each a link on one of the
 * hosts a business may attach (file, video and social sites, no chat apps)
 * with an optional caption. A row left blank is skipped. `required` is the
 * campaign's samples_required. The caption goes through the same contact check
 * as other free text. The database checks https, length and count again.
 */
export function parseSampleLinks(
  raw: { url: string; caption: string }[],
  required: boolean,
): { ok: true; links: SampleLink[] } | { ok: false; message: string } {
  const rows = raw
    .map((row) => ({ url: row.url.trim(), caption: tidy(row.caption) }))
    .filter((row) => row.url !== "" || row.caption !== "");
  if (rows.length === 0) {
    return required
      ? { ok: false, message: refusalText("samples_required") }
      : { ok: true, links: [] };
  }
  if (rows.length > UGC_MAX_SAMPLES) {
    return {
      ok: false,
      message: `Add up to ${UGC_MAX_SAMPLES} sample links.`,
    };
  }
  const links: SampleLink[] = [];
  for (const row of rows) {
    if (row.url === "") {
      return {
        ok: false,
        message: "Add the link that goes with each caption.",
      };
    }
    const checked = checkLink(
      row.url,
      ATTACHMENT_LINK_HOSTS,
      "Use links from a file, video or social site such as Google Drive, YouTube, TikTok or Instagram.",
    );
    if (!checked.ok) return checked;
    if (row.caption.length > UGC_SAMPLE_CAPTION_MAX) {
      return {
        ok: false,
        message: `Use ${UGC_SAMPLE_CAPTION_MAX} characters or fewer for each caption.`,
      };
    }
    const found = findContactDetails(row.caption);
    if (found) {
      return {
        ok: false,
        message: `Remove the ${found} from the caption. You’ll talk to the business through Pitchype, which keeps your payment protected.`,
      };
    }
    links.push({
      url: checked.href,
      caption: row.caption === "" ? null : row.caption,
    });
  }
  if (new Set(links.map((l) => l.url)).size !== links.length) {
    return { ok: false, message: "Each sample needs its own link." };
  }
  return { ok: true, links };
}

/** About what each piece costs: the price spread over the pieces, floored to a whole naira. */
export function perDeliverableKobo(
  priceKobo: number,
  deliverables: number,
): number {
  const naira = Math.floor(priceKobo / Math.max(1, deliverables) / 100);
  return naira * 100;
}

/** What each creator makes, for a list: "3 videos, up to 60 seconds". */
export function ugcContentLine(
  terms: Pick<
    UgcTerms,
    "content_format" | "deliverables_per_creator" | "max_video_seconds"
  >,
): string {
  const count = terms.deliverables_per_creator;
  const one = count === 1;
  const noun = {
    video: one ? "video" : "videos",
    image: one ? "image" : "images",
    carousel: one ? "carousel" : "carousels",
    mixed: one ? "piece (video or images)" : "pieces (video and images)",
  }[terms.content_format];
  const hasVideo =
    terms.content_format === "video" || terms.content_format === "mixed";
  const length =
    hasVideo && terms.max_video_seconds
      ? `, up to ${terms.max_video_seconds} seconds`
      : "";
  return `${count} ${noun}${length}`;
}
