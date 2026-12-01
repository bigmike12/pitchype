// The server-side check and tidy-up for a campaign's PDF brief. The browser's
// file type is not trusted: the file must start with the PDF signature. The
// document information (title, author, the program that made it), the XMP
// metadata and anything that runs when the file opens are removed, and the
// file is saved with compressed object streams. The cleaned file is always the
// one kept, even when it is not smaller: removing scripts is a safety rule, not
// a size saving. A PDF we can't read (encrypted, damaged, unusual) is kept exactly as it was:
// it is only ever downloaded by creators, never rendered by us.

import {
  PDFDict,
  PDFDocument,
  PDFName,
} from "@cantoo/pdf-lib";

export const MAX_CAMPAIGN_PDF_BYTES = 5_242_880;

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

const INFO_KEYS = [
  "Title",
  "Author",
  "Subject",
  "Keywords",
  "Creator",
  "Producer",
];

export type CampaignPdfResult =
  | { ok: true; pdf: Uint8Array; pages: number | null; repacked: boolean }
  | { ok: false; message: string };

export async function processCampaignPdf(
  input: Uint8Array,
): Promise<CampaignPdfResult> {
  if (input.byteLength === 0) {
    return {
      ok: false,
      message: "Your PDF didn’t finish uploading. Please choose it again.",
    };
  }
  if (input.byteLength > MAX_CAMPAIGN_PDF_BYTES) {
    return { ok: false, message: "Your PDF must be 5 MB or smaller." };
  }
  if (!PDF_SIGNATURE.every((byte, i) => input[i] === byte)) {
    return {
      ok: false,
      message: "That file isn’t a PDF. Save your brief as a PDF and try again.",
    };
  }

  let pages: number;
  let repacked: Uint8Array;
  try {
    // updateMetadata: false keeps the library from writing its own Producer
    // and dates when it loads the file.
    const doc = await PDFDocument.load(input, { updateMetadata: false });
    pages = doc.getPageCount();

    const info = doc.context.lookupMaybe(
      doc.context.trailerInfo.Info,
      PDFDict,
    );
    for (const key of INFO_KEYS) info?.delete(PDFName.of(key));

    const catalog = doc.catalog;
    catalog.delete(PDFName.of("Metadata"));
    // Actions that run on open or on events, and document-level JavaScript.
    catalog.delete(PDFName.of("OpenAction"));
    catalog.delete(PDFName.of("AA"));
    catalog.lookupMaybe(PDFName.of("Names"), PDFDict)?.delete(
      PDFName.of("JavaScript"),
    );

    repacked = await doc.save({ useObjectStreams: true });
  } catch {
    // Encrypted or damaged: store it unchanged and don't claim a page count.
    return { ok: true, pdf: input, pages: null, repacked: false };
  }

  // Only a cleaned file that no longer fits the limit falls back to the upload.
  if (repacked.byteLength > MAX_CAMPAIGN_PDF_BYTES) {
    return { ok: true, pdf: input, pages, repacked: false };
  }
  return { ok: true, pdf: repacked, pages, repacked: true };
}

/** A safe display name for the creator-facing download: no path, no control
 *  characters, only letters, digits, spaces and - _ . ( ), at most 120 long. */
export function cleanPdfName(name: string): string {
  const lastPart = name.split(/[\\/]/).pop() ?? "";
  const cleaned = lastPart
    .replace(/\p{Cc}/gu, "")
    .replace(/[^\p{L}\p{N} \-_.()]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const withoutEnding = cleaned.replace(/\.pdf$/i, "").trim();
  if (withoutEnding === "") return "brief.pdf";
  const ending = /\.pdf$/i.test(cleaned) ? cleaned.slice(-4) : ".pdf";
  return withoutEnding.slice(0, 120 - ending.length).trimEnd() + ending;
}
