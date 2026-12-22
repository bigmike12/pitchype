"use client";

import { FileText, ImagePlus, Info, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { VideoUpload } from "@/components/media/video-upload";
import { Button, buttonVariants } from "@/components/ui/button";
import { controlClasses, FieldMessages } from "@/components/ui/field";
import {
  attachmentSummary,
  formatFileSize,
  MAX_ATTACHMENT_LINKS,
  MAX_CAMPAIGN_IMAGES,
} from "@/lib/campaign";
import type { CampaignAttachments } from "@/lib/db/campaign-files";
import { shrinkForUpload } from "@/lib/shrink-image";
import { cn } from "@/lib/utils";

import {
  finishCampaignPdfAction,
  finishCampaignVideoAction,
  startCampaignPdfAction,
  startCampaignVideoAction,
  uploadCampaignBannerAction,
  uploadCampaignImageAction,
} from "./attachment-actions";

// Files upload as soon as they're picked, each on its own, so a slow
// connection never costs the rest of the form. Only finished files are sent
// with the draft (as `attachmentFile` ids, the PDF first); the form doesn't
// save while one is still on its way.

const MAX_PDF_BYTES = 5 * 1024 * 1024;
// Above the 2,000px the server keeps, small enough for mobile data.
const IMAGE_EDGE = 2400;

const PDF_NOT_FINISHED =
  "Your PDF didn’t finish uploading. Please choose it again.";

type LinkRow = { key: number; url: string; label: string };

type Pdf =
  | { state: "uploading"; name: string; percent: number }
  | { state: "checking"; name: string }
  | {
      state: "ready";
      id: string;
      name: string;
      bytes: number;
      pages: number | null;
    };

type Image =
  | { key: number; state: "uploading"; preview: string | null }
  | { key: number; state: "ready"; id: string; view: string };

type Banner =
  | { state: "uploading"; preview: string | null }
  | { state: "ready"; id: string; view: string };

/** The builder's optional links, PDF brief, banner, video and images. */
export function AttachmentsField({
  initial,
  error,
  onBusyChange,
  onSummaryChange,
}: {
  initial: CampaignAttachments | null;
  /** A refused link, from the last save. */
  error?: string;
  /** True while a file is still uploading, so the form holds off saving. */
  onBusyChange: (busy: boolean) => void;
  /** What's attached, for the review step and the side summary. */
  onSummaryChange: (summary: string) => void;
}) {
  const [links, setLinks] = useState<LinkRow[]>(
    () =>
      initial?.links.map((link, i) => ({
        key: i,
        url: link.url,
        label: link.label ?? "",
      })) ?? [],
  );
  const [pdf, setPdf] = useState<Pdf | null>(() =>
    initial?.pdf
      ? {
          state: "ready",
          id: initial.pdf.id,
          name: initial.pdf.name,
          bytes: initial.pdf.bytes,
          pages: initial.pdf.pages,
        }
      : null,
  );
  const [images, setImages] = useState<Image[]>(
    () =>
      initial?.images
        .slice()
        .sort((a, b) => a.position - b.position)
        .map((image, i) => ({
          key: i,
          state: "ready",
          id: image.id,
          view: image.view,
        })) ?? [],
  );
  const [banner, setBanner] = useState<Banner | null>(() =>
    initial?.banner
      ? { state: "ready", id: initial.banner.id, view: initial.banner.view }
      : null,
  );
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [video, setVideo] = useState({
    busy: false,
    ready: initial?.video != null && !("removed" in initial.video),
  });
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  // Read by screen readers when an upload starts, finishes or fails.
  const [announcement, setAnnouncement] = useState("");

  // Keys for new rows and images; a PDF upload's number, so a removed
  // upload's late answer is ignored.
  const nextKey = useRef(
    Math.max(initial?.links.length ?? 0, initial?.images.length ?? 0),
  );
  const pdfUpload = useRef(0);
  // Images still wanted: an upload whose image was removed is dropped.
  const liveImages = useRef(new Set(images.map((image) => image.key)));
  const pdfRequest = useRef<XMLHttpRequest | null>(null);
  // After a Remove the button is gone; focus goes to the matching Add control
  // (once it has rendered) so keyboard users don't land on <body>.
  const addLinkButton = useRef<HTMLButtonElement>(null);
  const pdfPicker = useRef<HTMLInputElement>(null);
  const imagePicker = useRef<HTMLInputElement>(null);
  const focusAfterRemove = useRef<"link" | "pdf" | "image" | null>(null);

  const bannerUpload = useRef(0);
  const bannerPicker = useRef<HTMLInputElement>(null);

  const busy =
    (pdf !== null && pdf.state !== "ready") ||
    (banner !== null && banner.state === "uploading") ||
    video.busy ||
    images.some((image) => image.state === "uploading");
  const linkCount = links.filter((row) => row.url.trim() !== "").length;
  const summary = attachmentSummary({
    pdf: pdf ? 1 : 0,
    images: images.length,
    links: linkCount,
    banners: banner?.state === "ready" ? 1 : 0,
    videos: video.ready ? 1 : 0,
  });

  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);
  useEffect(() => onSummaryChange(summary), [summary, onSummaryChange]);

  useEffect(() => {
    const target = focusAfterRemove.current;
    if (!target) return;
    focusAfterRemove.current = null;
    const element = {
      link: addLinkButton.current,
      pdf: pdfPicker.current,
      image: imagePicker.current,
    }[target];
    element?.focus();
  }, [links, pdf, images]);

  // Stop a PDF upload still running if the page goes.
  useEffect(() => () => pdfRequest.current?.abort(), []);

  function removeLink(key: number) {
    focusAfterRemove.current = "link";
    setLinks((rows) => rows.filter((row) => row.key !== key));
  }

  function addLink() {
    setLinks((rows) => [
      ...rows,
      { key: nextKey.current++, url: "", label: "" },
    ]);
  }

  function updateLink(key: number, change: Partial<LinkRow>) {
    setLinks((rows) =>
      rows.map((row) => (row.key === key ? { ...row, ...change } : row)),
    );
  }

  async function choosePdf(file: File) {
    setPdfError(null);
    const looksLikePdf =
      file.type === "application/pdf" ||
      (file.type === "" && file.name.toLowerCase().endsWith(".pdf"));
    if (!looksLikePdf) {
      setPdfError("Save your brief as a PDF and try again.");
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setPdfError("Your PDF must be 5 MB or smaller.");
      return;
    }

    const upload = ++pdfUpload.current;
    const current = () => pdfUpload.current === upload;
    setPdf({ state: "uploading", name: file.name, percent: 0 });
    setAnnouncement(`Uploading ${file.name}.`);

    const fail = (message: string) => {
      if (!current()) return;
      setPdf(null);
      setPdfError(message);
      setAnnouncement(message);
    };

    const started = await startCampaignPdfAction(file.name).catch(() => null);
    if (!current()) return;
    if (!started) return fail(PDF_NOT_FINISHED);
    if (!started.ok) return fail(started.message);

    await putPdf(started.url, file, (percent) => {
      if (current()) setPdf({ state: "uploading", name: file.name, percent });
    });
    if (!current()) return;

    // Asked even when the upload failed: if the file did arrive it's
    // finished, and if not the server clears the attempt and says so.
    setPdf({ state: "checking", name: file.name });
    const finished = await finishCampaignPdfAction(started.id).catch(
      () => null,
    );
    if (!current()) return;
    if (!finished) return fail(PDF_NOT_FINISHED);
    if (!finished.ok) return fail(finished.message);
    setPdf({
      state: "ready",
      id: finished.id,
      name: finished.name,
      bytes: finished.bytes,
      pages: finished.pages,
    });
    setAnnouncement(`${finished.name} is ready.`);
  }

  /** PUTs the PDF to its one-time URL, reporting progress; false if it failed. */
  function putPdf(
    url: string,
    file: File,
    onProgress: (percent: number) => void,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      const request = new XMLHttpRequest();
      pdfRequest.current = request;
      request.open("PUT", url);
      request.setRequestHeader("content-type", "application/pdf");
      request.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };
      const done = (ok: boolean) => {
        if (pdfRequest.current === request) pdfRequest.current = null;
        resolve(ok);
      };
      request.onload = () =>
        done(request.status >= 200 && request.status < 300);
      request.onerror = () => done(false);
      request.onabort = () => done(false);
      request.send(file);
    });
  }

  function removePdf() {
    // A late answer for this upload is now ignored; a file that arrived
    // anyway is never attached, and the daily sweep deletes it.
    pdfUpload.current++;
    pdfRequest.current?.abort();
    focusAfterRemove.current = "pdf";
    setPdf(null);
    setPdfError(null);
    setAnnouncement("PDF removed.");
  }

  async function chooseBanner(file: File) {
    setBannerError(null);
    const upload = ++bannerUpload.current;
    const current = () => bannerUpload.current === upload;
    setBanner({ state: "uploading", preview: null });
    setAnnouncement("Uploading the banner.");
    // The server processes it again either way; a picture the browser can't
    // shrink goes as it is and the server decides.
    const shrunk = await shrinkForUpload(file, IMAGE_EDGE).catch(() => file);
    if (!current()) return;
    const preview = URL.createObjectURL(shrunk);
    setBanner({ state: "uploading", preview });
    const form = new FormData();
    form.set("banner", shrunk, "banner.jpg");
    const result = await uploadCampaignBannerAction(form).catch(() => null);
    URL.revokeObjectURL(preview);
    if (!current()) return;
    if (result?.ok) {
      setBanner({ state: "ready", id: result.id, view: result.view });
      setAnnouncement("Banner ready.");
      return;
    }
    setBanner(null);
    const message =
      result?.message ??
      "We couldn’t save that banner just now. Please try again in a minute.";
    setBannerError(message);
    setAnnouncement(message);
  }

  function removeBanner() {
    // A late answer is ignored; a stored banner never attached is swept daily.
    bannerUpload.current++;
    setBanner(null);
    setBannerError(null);
    setAnnouncement("Banner removed.");
    bannerPicker.current?.focus();
  }

  async function chooseImages(files: File[]) {
    setImageError(null);
    const room = MAX_CAMPAIGN_IMAGES - images.length;
    if (files.length > room) {
      setImageError(
        `Only ${MAX_CAMPAIGN_IMAGES} images fit. Share more through a link above.`,
      );
    }
    // Each place is taken at once, before the slow part, so picking again
    // meanwhile can't go past the limit.
    const picked = files.slice(0, room).map((file) => {
      const key = nextKey.current++;
      liveImages.current.add(key);
      return { key, file };
    });
    if (picked.length === 0) return;
    setImages((list) => [
      ...list,
      ...picked.map(({ key }): Image => ({
        key,
        state: "uploading",
        preview: null,
      })),
    ]);
    setAnnouncement(
      picked.length === 1
        ? "Uploading an image."
        : `Uploading ${picked.length} images.`,
    );
    await Promise.all(picked.map(({ key, file }) => uploadImage(key, file)));
  }

  async function uploadImage(key: number, file: File) {
    // The server processes it again either way; a picture the browser can't
    // shrink goes as it is and the server decides.
    const shrunk = await shrinkForUpload(file, IMAGE_EDGE).catch(() => file);
    if (!liveImages.current.has(key)) return;
    const preview = URL.createObjectURL(shrunk);
    setImages((list) =>
      list.map((image) =>
        image.key === key ? { key, state: "uploading", preview } : image,
      ),
    );

    const form = new FormData();
    form.set("image", shrunk, "image.jpg");
    const result = await uploadCampaignImageAction(form).catch(() => null);
    URL.revokeObjectURL(preview);
    // Removed while it uploaded: never attached, and the daily sweep
    // deletes the stored file.
    if (!liveImages.current.has(key)) return;

    if (result?.ok) {
      setImages((list) =>
        list.map((image) =>
          image.key === key
            ? { key, state: "ready", id: result.id, view: result.view }
            : image,
        ),
      );
      setAnnouncement("Image ready.");
      return;
    }
    liveImages.current.delete(key);
    setImages((list) => list.filter((image) => image.key !== key));
    const message =
      result?.message ??
      "We couldn’t save that image just now. Please try again in a minute.";
    setImageError(message);
    setAnnouncement(message);
  }

  function removeImage(key: number) {
    focusAfterRemove.current = "image";
    liveImages.current.delete(key);
    setImages((list) => list.filter((image) => image.key !== key));
    setImageError(null);
    setAnnouncement("Image removed.");
  }

  return (
    <section
      aria-labelledby="attachments-title"
      className="border-t border-hairline pt-6"
    >
      <h3 id="attachments-title" className="font-semibold text-ink">
        Attachments <span className="font-normal text-muted">(optional)</span>
      </h3>
      <p className="mt-1 text-sm text-muted">
        A banner, a short video, links, a PDF brief, or pictures for creators.
      </p>

      {/* Only finished files go with the draft: the PDF first, then the
          images in order. */}
      {pdf?.state === "ready" && (
        <input type="hidden" name="attachmentFile" value={pdf.id} />
      )}
      {banner?.state === "ready" && (
        <input type="hidden" name="attachmentFile" value={banner.id} />
      )}
      {images.map((image) =>
        image.state === "ready" ? (
          <input
            key={image.key}
            type="hidden"
            name="attachmentFile"
            value={image.id}
          />
        ) : null,
      )}

      <fieldset className="mt-5">
        <legend className="text-sm font-medium text-ink">Banner</legend>
        <p id="banner-hint" className="mt-1 text-sm text-muted">
          A wide picture shown on your campaign. It is cropped to 16:9.
        </p>
        {banner === null ? (
          <label
            className={cn(
              buttonVariants({ variant: "secondary" }),
              "mt-2 cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink",
            )}
          >
            <ImagePlus aria-hidden="true" />
            Choose banner
            <input
              type="file"
              ref={bannerPicker}
              accept="image/jpeg,image/png,image/webp"
              aria-describedby={
                bannerError ? "banner-hint banner-error" : "banner-hint"
              }
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void chooseBanner(file);
              }}
              className="sr-only"
            />
          </label>
        ) : (
          <div className="mt-2 max-w-md">
            <div className="relative aspect-video overflow-hidden rounded-card bg-canvas ring-1 ring-hairline">
              {(banner.state === "ready" ? banner.view : banner.preview) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={
                    (banner.state === "ready" ? banner.view : banner.preview) ??
                    undefined
                  }
                  alt="Banner"
                  className={cn(
                    "size-full object-cover",
                    banner.state === "uploading" && "opacity-50",
                  )}
                />
              )}
              {banner.state === "uploading" && (
                <span className="absolute inset-x-0 bottom-0 bg-surface/90 px-2 py-1 text-center text-xs font-medium text-ink">
                  Uploading…
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={removeBanner}
              className="mt-1 px-2 text-danger"
            >
              <Trash2 aria-hidden="true" />
              Remove<span className="sr-only"> banner</span>
            </Button>
          </div>
        )}
        <FieldMessages id="banner" error={bannerError ?? undefined} />
      </fieldset>

      <div className="mt-6">
        <VideoUpload
          id="campaign-video"
          name="attachmentFile"
          label="Video"
          hint="One MP4 or MOV, up to 20 MB. Kept for 90 days after your campaign ends."
          start={startCampaignVideoAction}
          finish={finishCampaignVideoAction}
          initial={
            initial?.video && !("removed" in initial.video)
              ? { id: initial.video.id, bytes: initial.video.bytes }
              : null
          }
          onStateChange={setVideo}
        />
      </div>

      <fieldset className="mt-6">
        <legend className="text-sm font-medium text-ink">Links</legend>
        {links.length > 0 && (
          <ul className="mt-2 space-y-5 sm:space-y-3">
            {links.map((row, index) => {
              const n = index + 1;
              return (
                <li
                  key={row.key}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto]"
                >
                  {/* Both inputs always go with the form, blank or not, so
                      each link pairs with its label by position. */}
                  <input
                    name="attachmentUrl"
                    type="url"
                    inputMode="url"
                    aria-label={`Link ${n}`}
                    placeholder="https://drive.google.com/…"
                    maxLength={500}
                    value={row.url}
                    onChange={(e) =>
                      updateLink(row.key, { url: e.target.value })
                    }
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "attachments-error" : undefined}
                    className={cn(
                      controlClasses({ error }),
                      "col-span-2 sm:col-span-1",
                    )}
                  />
                  <input
                    name="attachmentLabel"
                    aria-label={`Label for link ${n} (optional)`}
                    placeholder="Label, e.g. Promo video"
                    maxLength={60}
                    value={row.label}
                    onChange={(e) =>
                      updateLink(row.key, { label: e.target.value })
                    }
                    className={controlClasses({})}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => removeLink(row.key)}
                    className="text-danger"
                  >
                    <Trash2 aria-hidden="true" />
                    Remove<span className="sr-only"> link {n}</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <FieldMessages id="attachments" error={error} />
        {links.length < MAX_ATTACHMENT_LINKS && (
          <Button
            type="button"
            variant="secondary"
            className="mt-3"
            onClick={addLink}
            ref={addLinkButton}
          >
            <Plus aria-hidden="true" />
            Add a link
          </Button>
        )}
      </fieldset>

      <fieldset className="mt-6">
        <legend className="text-sm font-medium text-ink">PDF brief</legend>
        {pdf === null ? (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <label
              className={cn(
                buttonVariants({ variant: "secondary" }),
                "cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink",
              )}
            >
              <FileText aria-hidden="true" />
              Choose PDF
              <input
                type="file"
                ref={pdfPicker}
                accept="application/pdf,.pdf"
                aria-describedby={pdfError ? "pdf-hint pdf-error" : "pdf-hint"}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  // Cleared, so choosing the same file again still counts.
                  e.target.value = "";
                  if (file) void choosePdf(file);
                }}
                className="sr-only"
              />
            </label>
            <span id="pdf-hint" className="text-sm text-muted">
              Up to 5 MB.
            </span>
          </div>
        ) : (
          <div className="mt-2 flex items-center gap-3 rounded-card bg-canvas p-3 ring-1 ring-hairline">
            <FileText
              className="size-5 shrink-0 text-muted"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">
                {pdf.name}
              </p>
              <p className="text-sm text-muted">
                {pdf.state === "uploading"
                  ? `Uploading… ${pdf.percent}%`
                  : pdf.state === "checking"
                    ? "Checking your PDF…"
                    : pdfDetails(pdf.bytes, pdf.pages)}
              </p>
              {pdf.state === "uploading" && (
                <div
                  aria-hidden="true"
                  className="mt-2 h-1 overflow-hidden rounded-full bg-surface-soft"
                >
                  <div
                    className="h-full origin-left rounded-full bg-brand-violet motion-safe:transition-transform"
                    style={{ transform: `scaleX(${pdf.percent / 100})` }}
                  />
                </div>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={removePdf}
              className="text-danger"
            >
              <Trash2 aria-hidden="true" />
              Remove<span className="sr-only"> PDF</span>
            </Button>
          </div>
        )}
        <FieldMessages id="pdf" error={pdfError ?? undefined} />
      </fieldset>

      <fieldset className="mt-6">
        <legend className="text-sm font-medium text-ink">Images</legend>
        <p id="images-hint" className="mt-1 text-sm text-muted">
          Up to {MAX_CAMPAIGN_IMAGES}, for creators to post.
        </p>
        <ul className="mt-3 grid max-w-md grid-cols-3 gap-3">
          {images.map((image, index) => {
            const src = image.state === "ready" ? image.view : image.preview;
            return (
              <li key={image.key}>
                <div className="relative aspect-square overflow-hidden rounded-card bg-canvas ring-1 ring-hairline">
                  {/* A short-lived signed URL or a local preview: next/image
                    would cache the signed one past its expiry. */}
                  {src && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={src}
                      alt={`Image ${index + 1}`}
                      className={cn(
                        "size-full object-cover",
                        image.state === "uploading" && "opacity-50",
                      )}
                    />
                  )}
                  {image.state === "uploading" && (
                    <span className="absolute inset-x-0 bottom-0 bg-surface/90 px-2 py-1 text-center text-xs font-medium text-ink">
                      Uploading…
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => removeImage(image.key)}
                  className="mt-1 px-2 text-danger"
                >
                  <Trash2 aria-hidden="true" />
                  Remove<span className="sr-only"> image {index + 1}</span>
                </Button>
              </li>
            );
          })}
          {images.length < MAX_CAMPAIGN_IMAGES && (
            <li>
              <label
                className={cn(
                  "flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-card border border-dashed border-field bg-surface text-sm font-medium text-ink hover:bg-surface-soft",
                  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink",
                )}
              >
                <ImagePlus className="size-5" aria-hidden="true" />
                Add image
                <input
                  type="file"
                  ref={imagePicker}
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  aria-describedby={
                    imageError ? "images-hint images-error" : "images-hint"
                  }
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    if (files.length > 0) void chooseImages(files);
                  }}
                  className="sr-only"
                />
              </label>
            </li>
          )}
        </ul>
        <FieldMessages id="images" error={imageError ?? undefined} />
      </fieldset>

      <p className="mt-6 text-sm text-muted">
        Need a longer video or more images? Share a Google Drive (or similar)
        link above, set so anyone with the link can view.
      </p>
      <p className="mt-3 flex items-start gap-2 rounded-card bg-surface-soft p-3 text-sm text-ink">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        Campaigns with attachments are checked by our team before they go live.
      </p>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}

/** "1.8 MB, 12 pages" (the page count only when it's known). */
function pdfDetails(bytes: number, pages: number | null): string {
  const size = formatFileSize(bytes);
  if (pages === null) return size;
  return `${size}, ${pages} ${pages === 1 ? "page" : "pages"}`;
}
