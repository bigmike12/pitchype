// The only file that looks up DNS. Used to check a business's TXT record
// (domain-verify.ts); a failed lookup counts as "not found", never an error.

import "server-only";

import { resolveTxt } from "node:dns/promises";

/** True when the domain's TXT records include exactly this value. */
export async function txtRecordsContain(
  domain: string,
  value: string,
): Promise<boolean> {
  try {
    const records = await resolveTxt(domain);
    // A long record arrives in chunks; join them back.
    return records.some((chunks) => chunks.join("") === value);
  } catch {
    return false;
  }
}
