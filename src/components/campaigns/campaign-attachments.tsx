import { Download, ExternalLink, FileText, Film, Link2 } from "lucide-react";

import { RemovedNote } from "@/components/media/removed-note";
import { VideoPlayer } from "@/components/media/video-player";
import { SectionCard } from "@/components/ui/section-card";
import { formatFileSize } from "@/lib/campaign";
import { getCampaignAttachments } from "@/lib/db/campaign-files";

import {
  RemoveAttachmentForm,
  type RemoveAttachment,
} from "./remove-attachment-form";

/**
 * What the business attached to a campaign (links, a PDF brief, images), for
 * whoever the database lets see them. Renders nothing when there is nothing
 * to show. File addresses are signed for 10 minutes, so this is rendered per
 * request and the images use plain <img> (next/image would cache them past
 * their expiry). A failed lookup renders nothing. Given `removeAction` (admins only), each item has a Remove.
 */
export async function CampaignAttachmentsCard({
  campaignId,
  campaignTitle,
  removeAction,
}: {
  campaignId: string;
  campaignTitle: string;
  removeAction?: RemoveAttachment;
}) {
  // Attachments are extra: a failed lookup must never take the page down.
  let attachments: Awaited<ReturnType<typeof getCampaignAttachments>>;
  try {
    attachments = await getCampaignAttachments(campaignId, campaignTitle);
  } catch {
    console.error("campaign attachments could not be shown");
    return null;
  }
  if (
    !attachments ||
    (attachments.links.length === 0 &&
      !attachments.pdf &&
      !attachments.banner &&
      !attachments.video &&
      attachments.images.length === 0)
  ) {
    return null;
  }
  const { links, pdf, images, banner, video } = attachments;

  return (
    <SectionCard id="attachments-title" title="Attachments">
      <ul className="divide-y divide-hairline">
        {banner && (
          <li className="px-4 py-4 sm:px-5">
            <a
              href={banner.view}
              target="_blank"
              rel="noopener noreferrer"
              className="block max-w-xl overflow-hidden rounded-card bg-canvas ring-1 ring-hairline"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={banner.view}
                alt="Campaign banner"
                loading="lazy"
                className="aspect-video w-full object-cover"
              />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            {removeAction && (
              <RemoveAttachmentForm
                action={removeAction}
                what="file"
                id={banner.id}
                name="banner"
                showName
              />
            )}
          </li>
        )}

        {video && (
          <li className="flex gap-3 px-4 py-3.5 sm:px-5">
            <Film
              className="mt-0.5 size-5 shrink-0 text-muted"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              {"removed" in video ? (
                <RemovedNote />
              ) : (
                <>
                  <VideoPlayer
                    view={video.view}
                    download={video.download}
                    name="campaign video"
                  />
                  <p className="text-sm text-muted">
                    {formatFileSize(video.bytes)}
                  </p>
                  {removeAction && (
                    <RemoveAttachmentForm
                      action={removeAction}
                      what="file"
                      id={video.id}
                      name="video"
                    />
                  )}
                </>
              )}
            </div>
          </li>
        )}

        {pdf && (
          <li className="flex gap-3 px-4 py-3.5 sm:px-5">
            <FileText
              className="mt-0.5 size-5 shrink-0 text-muted"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <a
                href={pdf.view}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-ink underline-offset-4 hover:underline"
              >
                Open PDF
                <ExternalLink className="size-3.5" aria-hidden="true" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              <p className="text-sm break-words text-muted">
                {pdfDetails(pdf.name, pdf.pages, pdf.bytes)}
              </p>
              {removeAction && (
                <RemoveAttachmentForm
                  action={removeAction}
                  what="file"
                  id={pdf.id}
                  name="PDF"
                />
              )}
            </div>
          </li>
        )}

        {links.map((link, index) => (
          <li key={link.id} className="flex gap-3 px-4 py-3.5 sm:px-5">
            <Link2
              className="mt-0.5 size-5 shrink-0 text-muted"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold break-words text-ink underline-offset-4 hover:underline"
              >
                {link.label ?? "Link"}
                <ExternalLink
                  className="size-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              <p className="text-sm break-all text-muted">{link.host}</p>
              {removeAction && (
                <RemoveAttachmentForm
                  action={removeAction}
                  what="link"
                  id={link.id}
                  name={`link ${index + 1}`}
                />
              )}
            </div>
          </li>
        ))}

        {images.length > 0 && (
          <li className="px-4 py-4 sm:px-5">
            <ul className="grid max-w-md grid-cols-3 gap-3">
              {images.map((image) => (
                <li key={image.id} className="min-w-0">
                  <a
                    href={image.view}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block aspect-square overflow-hidden rounded-card bg-canvas ring-1 ring-hairline"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={image.view}
                      alt={`Campaign image ${image.position}`}
                      loading="lazy"
                      className="size-full object-cover"
                    />
                  </a>
                  <a
                    href={image.download}
                    className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink underline-offset-4 hover:underline lg:min-h-8"
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    Download
                    <span className="sr-only"> image {image.position}</span>
                  </a>
                </li>
              ))}
            </ul>
            {/* Below the grid: a reason field doesn't fit a third of a phone. */}
            {removeAction &&
              images.map((image) => (
                <RemoveAttachmentForm
                  key={image.id}
                  action={removeAction}
                  what="file"
                  id={image.id}
                  name={`image ${image.position}`}
                  showName
                />
              ))}
          </li>
        )}
      </ul>
    </SectionCard>
  );
}

/** "brief.pdf, 12 pages, 1.8 MB" (the page count only when it's known). */
function pdfDetails(name: string, pages: number | null, bytes: number): string {
  const parts = [
    name,
    pages === null ? null : `${pages} ${pages === 1 ? "page" : "pages"}`,
    formatFileSize(bytes),
  ];
  return parts.filter(Boolean).join(", ");
}
