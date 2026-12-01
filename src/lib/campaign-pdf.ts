// The server-side check and tidy-up for a campaign's PDF brief. The browser's
// file type is not trusted: the file must start with the PDF signature. The
// document information (title, author, the program that made it), the XMP
// metadata and anything that runs when the file opens are removed, and the
// file is saved with compressed object streams. The cleaned file is always the
// one kept, even when it is not smaller: removing scripts is a safety rule, not
// a size saving. A PDF we can't read (encrypted, damaged, unusual) is kept
// exactly as it was: we never render it ourselves, but it opens in the
// viewer's own browser from the storage origin, so admin review is the check.

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRef,
  type PDFContext,
  type PDFObject,
} from "@cantoo/pdf-lib";

export const MAX_CAMPAIGN_PDF_BYTES = 5_242_880;

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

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

    const context = doc.context;
    const catalog = doc.catalog;

    // Every key goes (dates and custom keys too), not just the named ones.
    const info = context.lookupMaybe(context.trailerInfo.Info, PDFDict);
    for (const key of info?.keys() ?? []) info?.delete(key);

    removeObject(context, catalog, "Metadata");
    // Actions that run on open or on events, and document-level JavaScript.
    removeAction(context, catalog, "OpenAction");
    removeAction(context, catalog, "AA");
    const names = context.lookupMaybe(
      catalog.get(PDFName.of("Names")),
      PDFDict,
    );
    if (names) removeJavaScriptNames(context, names);

    for (const page of doc.getPages()) {
      removeAction(context, page.node, "AA");

      const annotations = page.node.Annots();
      for (let i = 0; i < (annotations?.size() ?? 0); i++) {
        const annotation = annotations?.lookupMaybe(i, PDFDict);
        if (!annotation) continue;
        removeAction(context, annotation, "AA");
        // A link that runs a script when clicked.
        const click = context.lookupMaybe(
          annotation.get(PDFName.of("A")),
          PDFDict,
        );
        if (click?.get(PDFName.of("S")) === PDFName.of("JavaScript")) {
          removeAction(context, annotation, "A");
        }
      }
    }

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

// pdf-lib saves every indirect object, referenced or not, so taking a key out
// of a dictionary is not enough: the object it pointed to must be deleted too,
// or its bytes (the XMP packet, the script) stay in the file.
function removeObject(context: PDFContext, dict: PDFDict, key: string) {
  const value = dict.get(PDFName.of(key));
  dict.delete(PDFName.of(key));
  if (value instanceof PDFRef) context.delete(value);
}

// An action, an "additional actions" dictionary of actions, or a chain of
// actions: the script text and the next action in a chain can be indirect too.
// Only these are followed, never destinations, which point at real pages.
function removeAction(context: PDFContext, dict: PDFDict, key: string) {
  const value = dict.get(PDFName.of(key));
  dict.delete(PDFName.of(key));
  dropAction(context, value);
}

function dropAction(context: PDFContext, value: PDFObject | undefined) {
  const resolved = context.lookup(value);
  if (value instanceof PDFRef) context.delete(value);
  if (!(resolved instanceof PDFDict)) return;
  for (const key of ["JS", "Next"]) {
    dropAction(context, resolved.get(PDFName.of(key)));
  }
  // An additional-actions dictionary holds actions under event names.
  if (!resolved.has(PDFName.of("S"))) {
    for (const [, action] of resolved.entries()) dropAction(context, action);
  }
}

function removeJavaScriptNames(context: PDFContext, names: PDFDict) {
  const tree = names.get(PDFName.of("JavaScript"));
  names.delete(PDFName.of("JavaScript"));
  dropNameTree(context, tree);
}

function dropNameTree(context: PDFContext, value: PDFObject | undefined) {
  const node = context.lookup(value);
  if (value instanceof PDFRef) context.delete(value);
  if (!(node instanceof PDFDict)) return;
  const entries = context.lookupMaybe(node.get(PDFName.of("Names")), PDFArray);
  // The array alternates names and actions.
  for (let i = 1; i < (entries?.size() ?? 0); i += 2) {
    dropAction(context, entries?.get(i));
  }
  const kids = context.lookupMaybe(node.get(PDFName.of("Kids")), PDFArray);
  for (let i = 0; i < (kids?.size() ?? 0); i++)
    dropNameTree(context, kids?.get(i));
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
