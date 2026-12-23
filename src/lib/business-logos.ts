import "server-only";

// Signed links for business logos. The database says which logos this person
// may see (db/media.ts); only those paths are signed (storage.ts).

import {
  readBusinessLogoPaths,
  readCampaignBusinessLogoPath,
} from "@/lib/db/media";
import { logoUrls } from "@/lib/storage";

/** A 10-minute picture link for each of these businesses that has a logo and that the viewer may see. */
export async function businessLogoUrls(
  ownerIds: string[],
): Promise<Map<string, string>> {
  const paths = await readBusinessLogoPaths(ownerIds);
  const links = await logoUrls([...paths.values()]);
  const byOwner = new Map<string, string>();
  for (const [owner, path] of paths) {
    const url = links.get(path);
    if (url) byOwner.set(owner, url);
  }
  return byOwner;
}

/**
 * The logo link for the business behind a campaign, or null. Call it only
 * after the page has been authorised; a failure only hides the picture.
 */
export async function campaignBusinessLogoUrl(
  campaignId: string,
): Promise<string | null> {
  try {
    const path = await readCampaignBusinessLogoPath(campaignId);
    if (!path) return null;
    return (await logoUrls([path])).get(path) ?? null;
  } catch (error) {
    console.error(
      "campaign logo failed",
      error instanceof Error ? error.name : "NonError",
    );
    return null;
  }
}

/** One business's logo link for the signed-in viewer, or null; a failure only hides the picture. */
export async function businessLogoUrl(ownerId: string): Promise<string | null> {
  try {
    return (await businessLogoUrls([ownerId])).get(ownerId) ?? null;
  } catch (error) {
    console.error(
      "business logo failed",
      error instanceof Error ? error.name : "NonError",
    );
    return null;
  }
}
