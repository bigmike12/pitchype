// A creator's handle is their address on the hub domain (pitchype.me/<handle>)
// and the slug of their marketplace profile. These are the rules for its
// shape and the words nobody can take. The database keeps the same list in
// handle_is_reserved() (migration 20261207100000); a test keeps them equal.

// Route folders under src/app, words people would mistake for Pitchype's own
// pages, and words kept for later features. Keep it sorted.
export const RESERVED_HANDLES: readonly string[] = [
  "about",
  "account",
  "admin",
  "api",
  "app",
  "apple-icon",
  "applications",
  "auth",
  "billing",
  "blog",
  "business",
  "businesses",
  "campaigns",
  "careers",
  "checkout",
  "claim",
  "contact",
  "creator",
  "creators",
  "dashboard",
  "docs",
  "explore",
  "faq",
  "favicon",
  "feedback",
  "for-business",
  "for-creators",
  "forgot-password",
  "help",
  "home",
  "how-escrow-works",
  "hub",
  "hype",
  "hypes",
  "icon",
  "inbox",
  "jobs",
  "l",
  "legal",
  "link-expired",
  "login",
  "logout",
  "manifest",
  "me",
  "my-page",
  "not-found",
  "notifications",
  "official",
  "onboarding",
  "opengraph-image",
  "payments",
  "payouts",
  "pitchype",
  "press",
  "pricing",
  "privacy",
  "profile",
  "r",
  "ratings",
  "requests",
  "reset-password",
  "robots",
  "security",
  "settings",
  "signin",
  "signup",
  "sitemap",
  "status",
  "support",
  "team",
  "terms",
  "twitter-image",
  "ugc",
  "wallet",
  "www",
];

const HANDLE_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MIN_LENGTH = 3;
const MAX_LENGTH = 30;
// What influencer_profiles.slug allows. Slugs made before handles (from
// display names: 2 characters, "creator", up to 70) don't fit a new handle's
// shape, and their pages still have to be found.
const SLUG_MAX_LENGTH = 70;

export type HandleProblem = "invalid" | "reserved";
export type HandleAvailability = "available" | "taken" | "reserved" | "invalid";

export const HANDLE_MESSAGES: Record<
  Exclude<HandleAvailability, "available">,
  string
> = {
  taken: "That handle is taken. Try another.",
  reserved: "That handle isn't available. Try another.",
  invalid: "Use 3–30 letters, numbers or single hyphens.",
};

/**
 * The words for a handle's problem. An invalid handle is told which rule it
 * broke, since "3–30 letters, numbers or single hyphens" doesn't say why
 * "bigmike-" fails. Taken and reserved keep their fixed words.
 */
export function handleProblemMessage(
  handle: string,
  problem: Exclude<HandleAvailability, "available">,
): string {
  if (problem !== "invalid") return HANDLE_MESSAGES[problem];
  if (handle.length < MIN_LENGTH) return "Use at least 3 characters.";
  if (handle.length > MAX_LENGTH) return "Use 30 characters or fewer.";
  if (!/^[a-z0-9-]+$/.test(handle)) {
    return "Use only letters, numbers and hyphens, with no spaces or symbols.";
  }
  if (handle.startsWith("-")) return "A handle can’t start with a hyphen.";
  if (handle.endsWith("-")) return "A handle can’t end with a hyphen.";
  if (handle.includes("--"))
    return "Use one hyphen at a time, not two in a row.";
  return HANDLE_MESSAGES.invalid;
}

export function normaliseHandle(raw: string): string {
  return raw.trim().replace(/^@/, "").toLowerCase();
}

// Reserved is checked first so short reserved words ("me", "r") read as
// "not available" rather than as a shape problem.
export function checkHandleShape(handle: string): HandleProblem | null {
  if (RESERVED_HANDLES.includes(handle)) return "reserved";
  if (handle.length < MIN_LENGTH || handle.length > MAX_LENGTH) {
    return "invalid";
  }
  return HANDLE_PATTERN.test(handle) ? null : "invalid";
}

/** Whether this could be some creator's address: any slug a profile can have. */
export function isHubAddress(handle: string): boolean {
  return handle.length <= SLUG_MAX_LENGTH && HANDLE_PATTERN.test(handle);
}
