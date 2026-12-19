// The rules for proving a business controls a website: a TXT record at the
// domain's apex. Pure; the DNS lookup is in dns.ts, the rows in db/domains.ts.

/** The value the business adds as a TXT record (name "@") at their domain. */
export function verificationRecord(token: string): string {
  return `pitchype-verification=${token}`;
}

const DOMAIN_SHAPE =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/**
 * What a business typed, as a bare domain: no scheme, path, port or leading
 * "www.". Null when it can't be a domain (an address, or no dot). Mirrors the
 * check on business_domains.
 */
export function normalizeDomain(input: string): string | null {
  let value = input.trim().toLowerCase();
  value = value.replace(/^https?:\/\//, "");
  value = value.split(/[/?#]/)[0] ?? "";
  value = value
    .replace(/:\d+$/, "")
    .replace(/^www\./, "")
    .replace(/\.$/, "");
  if (value.length < 4 || value.length > 253) return null;
  if (!DOMAIN_SHAPE.test(value)) return null;
  // Four-number addresses look like domains to the pattern above.
  if (/^\d+(\.\d+)+$/.test(value)) return null;
  return value;
}

/** True when the host is the domain itself or a subdomain of it, never a look-alike. */
export function hostMatches(host: string, domain: string): boolean {
  const bare = host.toLowerCase().replace(/^www\./, "");
  return bare === domain || bare.endsWith(`.${domain}`);
}

/** The host of an https link, or null. */
export function linkHost(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Where a campaign's link goes: a verified site, a known platform, or neither. */
export type DestinationState = "verified" | "platform" | "unverified";
