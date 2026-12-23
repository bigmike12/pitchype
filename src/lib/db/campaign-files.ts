// Data access for what a business attaches to a campaign: links, one PDF and
// up to three images. The bytes live in storage (lib/storage.ts); these
// functions keep their rows. Uploading is the server's job (secret-key client,
// the caller passes the signed-in person's own id from requireRole());
// attaching and reading go through the person's session, so row level
// security and the SQL functions' own checks apply.

import type { AttachmentLink } from "@/lib/campaign";
import { campaignFileUrls, deleteCampaignObjects } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { createSessionClient } from "@/lib/supabase/server";

import { isObject, list, num, str } from "./json";

// Registering and finishing uploads --------------------------------------------------------------

/**
 * Records a stored file (or a PDF about to be checked) for its owner. The
 * database refuses a 21st unattached upload, which is the one answer the
 * caller shows to the person.
 */
export async function registerCampaignFile(input: {
  fileId: string;
  ownerId: string;
  kind: "pdf" | "image" | "banner" | "video";
  state: "uploading" | "ready";
  path: string;
  bytes: number | null;
  pages: number | null;
  name: string | null;
}): Promise<"ok" | "too_many_uploads"> {
  // The generated types don't model SQL nulls for function arguments.
  const nullable = <T>(value: T | null) => value as T;
  const { error } = await createAdminClient().rpc("register_campaign_file", {
    file_id: input.fileId,
    owner: input.ownerId,
    kind: input.kind,
    state: input.state,
    path: input.path,
    bytes: nullable<number>(input.bytes),
    pages: nullable<number>(input.pages),
    name: nullable<string>(input.name),
  });
  if (error?.code === "P0001" && error.message === "too_many_uploads") {
    return "too_many_uploads";
  }
  if (error)
    throw new Error(`campaign file registration failed (${error.code})`);
  return "ok";
}

/** Marks a checked PDF ready under its final path. False when no upload of
 *  that person's was in progress. */
export async function finishCampaignPdf(
  fileId: string,
  ownerId: string,
  path: string,
  bytes: number,
  pages: number | null,
): Promise<boolean> {
  const { error } = await createAdminClient().rpc("finish_campaign_pdf", {
    file_id: fileId,
    owner: ownerId,
    path,
    bytes,
    pages: pages as number,
  });
  if (error?.code === "P0002") return false;
  if (error) throw new Error(`campaign pdf finish failed (${error.code})`);
  return true;
}

/** A person's own PDF upload: still waiting for its checks, or finished. */
export type OwnCampaignPdf = {
  state: "uploading" | "ready";
  name: string;
  bytes: number | null;
  pages: number | null;
};

/**
 * The PDF with this id if it is the person's own, else null. The finish action
 * asks before it touches storage, so an id that isn't theirs reads nothing.
 * Secret-key client: the CALLER passes the signed-in person's id.
 */
export async function findOwnCampaignPdf(
  fileId: string,
  ownerId: string,
): Promise<OwnCampaignPdf | null> {
  const { data, error } = await createAdminClient()
    .from("campaign_files")
    .select("state, name, bytes, pages")
    .eq("id", fileId)
    .eq("owner_id", ownerId)
    .eq("kind", "pdf")
    .maybeSingle();
  if (error) throw new Error(`campaign pdf lookup failed (${error.code})`);
  if (!data) return null;
  return {
    state: data.state === "ready" ? "ready" : "uploading",
    name: data.name ?? "brief.pdf",
    bytes: data.bytes,
    pages: data.pages,
  };
}

/** Marks a checked video ready under its final path. False when no upload of
 *  that person's was in progress. */
export async function finishCampaignVideo(
  fileId: string,
  ownerId: string,
  path: string,
  bytes: number,
): Promise<boolean> {
  const { error } = await createAdminClient().rpc("finish_campaign_video", {
    file_id: fileId,
    owner: ownerId,
    path,
    bytes,
  });
  if (error?.code === "P0002") return false;
  if (error) throw new Error(`campaign video finish failed (${error.code})`);
  return true;
}

/** A person's own video upload: waiting for its checks (with the size they
 *  declared when it began), or finished. */
export type OwnCampaignVideo = {
  state: "uploading" | "ready";
  bytes: number | null;
};

/** The video with this id if it is the person's own, else null. */
export async function findOwnCampaignVideo(
  fileId: string,
  ownerId: string,
): Promise<OwnCampaignVideo | null> {
  const { data, error } = await createAdminClient()
    .from("campaign_files")
    .select("state, bytes")
    .eq("id", fileId)
    .eq("owner_id", ownerId)
    .eq("kind", "video")
    .maybeSingle();
  if (error) throw new Error(`campaign video lookup failed (${error.code})`);
  if (!data) return null;
  return {
    state: data.state === "ready" ? "ready" : "uploading",
    bytes: data.bytes,
  };
}

/** Removes an upload in progress (a row still 'uploading'); returns its path so
 *  the caller can delete the object, or null when there was nothing to remove. */
export async function discardCampaignUpload(
  fileId: string,
  ownerId: string,
): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc(
    "discard_campaign_upload",
    { file_id: fileId, owner: ownerId },
  );
  if (error) throw new Error(`campaign upload discard failed (${error.code})`);
  return (data as string | null) ?? null;
}

// Attaching to a draft ----------------------------------------------------------------------------------

export type SetAttachmentsResult =
  | "ok"
  | "campaign_locked"
  | "file_not_available"
  | "too_many_attachments"
  | "link_invalid";

const SET_REFUSALS: readonly SetAttachmentsResult[] = [
  "campaign_locked",
  "file_not_available",
  "too_many_attachments",
  "link_invalid",
];

/** Replaces everything attached to a draft: the links, and the files to keep
 *  (images are numbered by their place in the list). A file left out is
 *  deleted: its row by the database, then its stored object here. If the
 *  object delete fails the row is already gone, so the leftover is logged (a
 *  count only) and found later by scripts/find-orphan-media.mjs. */
export async function setCampaignAttachments(
  campaignId: string,
  links: AttachmentLink[],
  fileIds: string[],
): Promise<SetAttachmentsResult> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("set_campaign_attachments", {
    campaign: campaignId,
    links,
    files: fileIds,
  });
  if (!error) {
    if (data.length > 0) {
      try {
        await deleteCampaignObjects(data);
      } catch {
        console.error("campaign file delete failed for", data.length);
      }
    }
    return "ok";
  }
  const refusal = SET_REFUSALS.find((r) => r === error.message);
  if (error.code === "P0001" && refusal) return refusal;
  throw new Error(`campaign attachments save failed (${error.code})`);
}

// Reading ------------------------------------------------------------------------------------------------

export type CampaignAttachments = {
  links: { id: string; url: string; label: string | null; host: string }[];
  pdf: {
    id: string;
    name: string;
    bytes: number;
    pages: number | null;
    view: string;
    download: string;
  } | null;
  images: { id: string; position: number; view: string; download: string }[];
  banner: { id: string; view: string } | null;
  /** A brief video: playable links, or `removed` once the 90 days have passed. */
  video:
    | { id: string; bytes: number; view: string; download: string }
    | { id: string; removed: true }
    | null;
};

/** A link's site for display, without "www.". */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** "My Campaign: Launch!" becomes "my-campaign-launch". */
function slug(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return cleaned === "" ? "campaign" : cleaned;
}

/**
 * What the signed-in person may see attached to a campaign (the database
 * decides who: the owner, an admin, an influencer it is open to, or a hired
 * creator), with 10-minute view and download URLs for the files. Null when
 * they may not see the campaign at all.
 */
export async function getCampaignAttachments(
  campaignId: string,
  campaignTitle: string,
): Promise<CampaignAttachments | null> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("campaign_attachments", {
    campaign: campaignId,
  });
  if (error)
    throw new Error(`campaign attachments lookup failed (${error.code})`);
  if (!isObject(data)) return null;

  const links = list(data.links).flatMap((entry) => {
    if (!isObject(entry)) return [];
    const id = str(entry.id);
    const url = str(entry.url);
    if (!id || !url) return [];
    return [{ id, url, label: str(entry.label), host: hostOf(url) }];
  });

  type FileRow = {
    id: string;
    kind: string;
    path: string;
    name: string | null;
    bytes: number;
    pages: number | null;
    position: number | null;
  };
  // A video whose stored copy was deleted has no path: listed as removed.
  let removedVideoId: string | null = null;
  const files = list(data.files).flatMap((entry): FileRow[] => {
    if (!isObject(entry)) return [];
    const id = str(entry.id);
    const kind = str(entry.kind);
    const path = str(entry.path);
    const bytes = num(entry.bytes);
    if (id && kind === "video" && !path && str(entry.removed_at)) {
      removedVideoId = id;
      return [];
    }
    if (!id || !kind || !path || bytes === null) return [];
    return [
      {
        id,
        kind,
        path,
        name: str(entry.name),
        bytes,
        pages: num(entry.pages),
        position: num(entry.position),
      },
    ];
  });

  const titleSlug = slug(campaignTitle);
  const urls = await campaignFileUrls(
    files.map((f) => ({
      path: f.path,
      downloadName:
        f.kind === "pdf"
          ? (f.name ?? "brief.pdf")
          : f.kind === "video"
            ? `${titleSlug}-brief.mp4`
            : f.kind === "banner"
              ? `${titleSlug}-banner.jpg`
              : `${titleSlug}-${f.position ?? 1}.jpg`,
    })),
  );

  const bannerRow = files.find((f) => f.kind === "banner");
  const bannerUrls = bannerRow ? urls.get(bannerRow.path) : undefined;
  const videoRow = files.find((f) => f.kind === "video");
  const videoUrlsFor = videoRow ? urls.get(videoRow.path) : undefined;
  const pdfRow = files.find((f) => f.kind === "pdf");
  const pdfUrls = pdfRow ? urls.get(pdfRow.path) : undefined;
  return {
    links,
    pdf:
      pdfRow && pdfUrls
        ? {
            id: pdfRow.id,
            name: pdfRow.name ?? "brief.pdf",
            bytes: pdfRow.bytes,
            pages: pdfRow.pages,
            ...pdfUrls,
          }
        : null,
    images: files.flatMap((f) => {
      const imageUrls = urls.get(f.path);
      if (f.kind !== "image" || !imageUrls) return [];
      return [{ id: f.id, position: f.position ?? 1, ...imageUrls }];
    }),
    banner:
      bannerRow && bannerUrls ? { id: bannerRow.id, view: bannerUrls.view } : null,
    video:
      videoRow && videoUrlsFor
        ? { id: videoRow.id, bytes: videoRow.bytes, ...videoUrlsFor }
        : removedVideoId
          ? { id: removedVideoId, removed: true }
          : null,
  };
}

export type AttachmentCounts = {
  pdf: number;
  images: number;
  links: number;
  banners: number;
  videos: number;
};

/**
 * How much is attached to each of these campaigns, without signing any URLs:
 * for the admin review list and the business's own page. Row level security
 * lets only the owning business and admins read the tables; a campaign with
 * nothing attached is missing from the map.
 */
export async function countCampaignAttachments(
  campaignIds: string[],
): Promise<Map<string, AttachmentCounts>> {
  const counts = new Map<string, AttachmentCounts>();
  if (campaignIds.length === 0) return counts;
  const supabase = await createSessionClient();
  const [files, links] = await Promise.all([
    supabase
      .from("campaign_files")
      .select("campaign_id, kind")
      .in("campaign_id", campaignIds)
      .eq("state", "ready"),
    supabase
      .from("campaign_links")
      .select("campaign_id")
      .in("campaign_id", campaignIds),
  ]);
  if (files.error)
    throw new Error(`campaign file count failed (${files.error.code})`);
  if (links.error)
    throw new Error(`campaign link count failed (${links.error.code})`);

  const countFor = (id: string) => {
    const existing = counts.get(id);
    if (existing) return existing;
    const fresh = { pdf: 0, images: 0, links: 0, banners: 0, videos: 0 };
    counts.set(id, fresh);
    return fresh;
  };
  for (const f of files.data) {
    if (!f.campaign_id) continue;
    if (f.kind === "pdf") countFor(f.campaign_id).pdf += 1;
    else if (f.kind === "banner") countFor(f.campaign_id).banners += 1;
    else if (f.kind === "video") countFor(f.campaign_id).videos += 1;
    else countFor(f.campaign_id).images += 1;
  }
  for (const l of links.data) countFor(l.campaign_id).links += 1;
  return counts;
}

// Taking things away -------------------------------------------------------------------------------------

/**
 * An admin removes one attachment from a campaign with a written reason (the
 * database checks the role and the reason). "gone" when it was already
 * removed. The stored object is deleted afterwards; if that fails the row is
 * already gone, so the leftover is logged (a count only) for a later sweep.
 */
export async function removeCampaignAttachment(
  what: "file" | "link",
  id: string,
  reason: string,
): Promise<"ok" | "gone"> {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.rpc("remove_campaign_attachment", {
    what,
    attachment: id,
    reason,
  });
  if (error?.code === "P0002") return "gone";
  if (error)
    throw new Error(`campaign attachment removal failed (${error.code})`);
  if (data) {
    try {
      await deleteCampaignObjects([data]);
    } catch {
      console.error("campaign file delete failed for 1");
    }
  }
  return "ok";
}

/** The daily sweep: loose uploads older than a day. Returns the paths of the
 *  rows it removed so the caller can delete the objects. */
export async function deleteOrphanCampaignFiles(): Promise<string[]> {
  const { data, error } = await createAdminClient().rpc(
    "delete_orphan_campaign_files",
  );
  if (error) throw new Error(`campaign file sweep failed (${error.code})`);
  return data;
}
