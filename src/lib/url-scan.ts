// The only file that calls the link scanners: Google Web Risk (malware and
// phishing; allows commercial use) and URLhaus (abuse.ch's list of
// malware-distributing URLs and hosts). Each runs only when its key is set.
// Only the link (and its host, for URLhaus) is sent.
//
// A link is unsafe if any scanner flags it, and clean only when every
// configured scanner answered clean. "unscanned" means no scanner is set up or
// one didn't answer (a timeout, an error): the campaign then waits for an
// admin instead of going straight to listing.

export type ScanResult =
  | { verdict: "clean"; providers: string[] }
  | { verdict: "unsafe"; threats: string[]; providers: string[] }
  | { verdict: "unscanned" };

/** One scanner's answer, before the scanners are combined. */
type Check =
  | { verdict: "clean" }
  | { verdict: "unsafe"; threats: string[] }
  | { verdict: "unscanned" };

const UNSCANNED: Check = { verdict: "unscanned" };

const WEB_RISK = "google-web-risk";
const URLHAUS = "urlhaus";
const WEB_RISK_THREATS = ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE"];

/**
 * What Web Risk's uris.search answer means: an empty object is a link on no
 * list; a `threat` names the lists it is on. Anything else is not an answer.
 */
export function parseWebRiskAnswer(body: unknown): Check {
  if (typeof body !== "object" || body === null) return UNSCANNED;
  const threat = (body as { threat?: unknown }).threat;
  if (threat === undefined) {
    // An error body also has no `threat`; only an empty object is a clean answer.
    return Object.keys(body).length === 0 ? { verdict: "clean" } : UNSCANNED;
  }
  const types = (threat as { threatTypes?: unknown } | null)?.threatTypes;
  const threats = Array.isArray(types)
    ? types.filter((t): t is string => typeof t === "string")
    : [];
  return threats.length > 0 ? { verdict: "unsafe", threats } : UNSCANNED;
}

/**
 * URLhaus /v1/url/: `ok` means the exact link is on its list (whether or not
 * it is still online); `no_results` means it is not. Anything else is not an
 * answer.
 */
export function parseUrlhausUrlAnswer(body: unknown): Check {
  const status = (body as { query_status?: unknown } | null)?.query_status;
  if (status === "no_results") return { verdict: "clean" };
  if (status === "ok") return { verdict: "unsafe", threats: ["MALWARE_URL"] };
  return UNSCANNED;
}

/**
 * URLhaus /v1/host/: a host is unsafe while it serves a listed URL that is
 * online, or when a domain blocklist names it (blacklists.spamhaus_dbl or
 * surbl other than "not listed"). A host whose listed URLs are all offline is
 * not flagged: a cleaned-up site shouldn't stay blocked.
 */
export function parseUrlhausHostAnswer(body: unknown): Check {
  if (typeof body !== "object" || body === null) return UNSCANNED;
  const answer = body as {
    query_status?: unknown;
    urls?: unknown;
    blacklists?: unknown;
  };
  if (answer.query_status === "no_results") return { verdict: "clean" };
  if (answer.query_status !== "ok") return UNSCANNED;

  const threats: string[] = [];
  const urls = Array.isArray(answer.urls) ? answer.urls : [];
  if (
    urls.some(
      (u) => (u as { url_status?: unknown } | null)?.url_status === "online",
    )
  ) {
    threats.push("MALWARE_HOST");
  }
  const lists = answer.blacklists;
  if (typeof lists === "object" && lists !== null) {
    for (const [name, value] of Object.entries(lists)) {
      if (typeof value === "string" && value !== "not listed") {
        threats.push(`${name}:${value}`.toUpperCase());
      }
    }
  }
  return threats.length > 0
    ? { verdict: "unsafe", threats }
    : { verdict: "clean" };
}

/** Several answers as one: unsafe if any is, clean only if all are. */
function mergeChecks(checks: Check[]): Check {
  const threats = checks.flatMap((c) =>
    c.verdict === "unsafe" ? c.threats : [],
  );
  if (threats.length > 0)
    return { verdict: "unsafe", threats: [...new Set(threats)] };
  if (checks.length === 0 || checks.some((c) => c.verdict === "unscanned")) {
    return UNSCANNED;
  }
  return { verdict: "clean" };
}

/** Joins what each scanner said into one answer for the link. */
export function combineChecks(
  checks: { provider: string; check: Check }[],
): ScanResult {
  const merged = mergeChecks(checks.map((c) => c.check));
  if (merged.verdict === "unscanned") return merged;
  if (merged.verdict === "clean") {
    return { verdict: "clean", providers: checks.map((c) => c.provider) };
  }
  return {
    verdict: "unsafe",
    threats: merged.threats,
    providers: checks
      .filter((c) => c.check.verdict === "unsafe")
      .map((c) => c.provider),
  };
}

async function checkWithWebRisk(url: string, key: string): Promise<Check> {
  const query = new URLSearchParams({ uri: url, key });
  for (const type of WEB_RISK_THREATS) query.append("threatTypes", type);
  try {
    const response = await fetch(
      `https://webrisk.googleapis.com/v1/uris:search?${query}`,
      { signal: AbortSignal.timeout(5000), cache: "no-store" },
    );
    if (!response.ok) return UNSCANNED;
    return parseWebRiskAnswer(await response.json());
  } catch {
    return UNSCANNED;
  }
}

async function urlhausLookup(
  endpoint: "url" | "host",
  value: string,
  key: string,
): Promise<unknown> {
  const response = await fetch(`https://urlhaus-api.abuse.ch/v1/${endpoint}/`, {
    method: "POST",
    headers: { "Auth-Key": key },
    body: new URLSearchParams({ [endpoint]: value }),
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
  if (!response.ok) return null;
  return response.json();
}

async function checkWithUrlhaus(url: string, key: string): Promise<Check> {
  try {
    const host = new URL(url).hostname;
    const [byUrl, byHost] = await Promise.all([
      urlhausLookup("url", url, key),
      urlhausLookup("host", host, key),
    ]);
    return mergeChecks([
      parseUrlhausUrlAnswer(byUrl),
      parseUrlhausHostAnswer(byHost),
    ]);
  } catch {
    return UNSCANNED;
  }
}

/** Scans a link with every scanner that has a key set. */
export async function scanUrl(url: string): Promise<ScanResult> {
  const webRiskKey = process.env.WEB_RISK_API_KEY;
  const urlhausKey = process.env.ABUSECH_AUTH_KEY;
  const checks = await Promise.all([
    ...(webRiskKey
      ? [
          checkWithWebRisk(url, webRiskKey).then((check) => ({
            provider: WEB_RISK,
            check,
          })),
        ]
      : []),
    ...(urlhausKey
      ? [
          checkWithUrlhaus(url, urlhausKey).then((check) => ({
            provider: URLHAUS,
            check,
          })),
        ]
      : []),
  ]);
  return combineChecks(checks);
}
