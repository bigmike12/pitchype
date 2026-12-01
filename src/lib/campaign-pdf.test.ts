import assert from "node:assert/strict";
import { test } from "node:test";

import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";

import {
  cleanPdfName,
  MAX_CAMPAIGN_PDF_BYTES,
  processCampaignPdf,
} from "./campaign-pdf.ts";

// A two-page PDF with a title and a JavaScript action that runs on open.
async function brief() {
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.addPage();
  doc.setTitle("Secret plan");
  doc.setAuthor("Somebody");
  const action = doc.context.obj({
    Type: "Action",
    S: "JavaScript",
    JS: PDFString.of("app.alert(1)"),
  });
  doc.catalog.set(PDFName.of("OpenAction"), action);
  return doc.save();
}

test("metadata and the open action are removed and the pages are counted", async () => {
  const input = await brief();
  const result = await processCampaignPdf(input);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.pages, 2);
  const out = await PDFDocument.load(result.pdf, { updateMetadata: false });
  assert.equal(out.getTitle(), undefined);
  assert.equal(out.getAuthor(), undefined);
  assert.equal(out.catalog.get(PDFName.of("OpenAction")), undefined);
  assert.equal(out.getPageCount(), 2);
});

test("a PDF that cannot be repacked is kept as it was", async () => {
  const input = new TextEncoder().encode("%PDF-1.7\nthis is not a real file");
  const result = await processCampaignPdf(input);
  assert.deepEqual(result, {
    ok: true,
    pdf: input,
    pages: null,
    repacked: false,
  });
});

test("text that is not a PDF is refused", async () => {
  const result = await processCampaignPdf(new TextEncoder().encode("hello"));
  assert.deepEqual(result, {
    ok: false,
    message: "That file isn’t a PDF. Save your brief as a PDF and try again.",
  });
});

test("a PDF over 5 MB is refused", async () => {
  const input = new Uint8Array(MAX_CAMPAIGN_PDF_BYTES + 1);
  input.set(new TextEncoder().encode("%PDF-"));
  const result = await processCampaignPdf(input);
  assert.deepEqual(result, {
    ok: false,
    message: "Your PDF must be 5 MB or smaller.",
  });
});

test("an empty upload is refused", async () => {
  const result = await processCampaignPdf(new Uint8Array(0));
  assert.deepEqual(result, {
    ok: false,
    message: "Your PDF didn’t finish uploading. Please choose it again.",
  });
});

test("file names lose paths, control characters and symbols", () => {
  assert.equal(cleanPdfName("../../etc/Brief\u0000 2026 🚀.pdf"), "Brief 2026.pdf");
  assert.equal(cleanPdfName("C:\\docs\\plan.pdf"), "plan.pdf");
});

test("file names are cut to 120 characters and end in .pdf", () => {
  const name = cleanPdfName("a".repeat(300));
  assert.equal(name.length, 120);
  assert.ok(name.endsWith(".pdf"));
  const withEnding = cleanPdfName("b".repeat(300) + ".pdf");
  assert.equal(withEnding.length, 120);
  assert.ok(withEnding.endsWith(".pdf"));
});

test("file names get .pdf added, and empty ones become brief.pdf", () => {
  assert.equal(cleanPdfName("notes"), "notes.pdf");
  assert.equal(cleanPdfName("Notes.PDF"), "Notes.PDF");
  assert.equal(cleanPdfName(""), "brief.pdf");
  assert.equal(cleanPdfName("🚀🚀"), "brief.pdf");
});
