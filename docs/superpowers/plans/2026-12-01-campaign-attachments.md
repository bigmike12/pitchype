# Campaign Attachments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a business attach links, one PDF brief and up to 3 images to a campaign; creators see and download them; campaigns with attachments wait for an admin, who can remove any one attachment with a reason.

**Architecture:** Two new tables (`campaign_files`, `campaign_links`) and a private `campaign-files` bucket, written only through security-definer functions, beside (not inside) `save_campaign_draft()` and `get_campaign()` so the draft PRs #42 and #44 don't conflict. Images go through a Server Action and sharp (JPEG); the PDF goes browser → storage via a one-time upload URL, then the server repacks it with `@cantoo/pdf-lib`. One server component renders attachments on every page that shows a brief.

**Tech Stack:** Next.js 16 App Router, Supabase (Postgres, Storage), pgTAP, `node --test`, sharp 0.35, `@cantoo/pdf-lib` (new).

**Spec:** `docs/superpowers/specs/2026-12-01-campaign-attachments-design.md`

## Global Constraints

- Do not change `save_campaign_draft()`, `get_campaign()`, `campaign_card()`, `campaign_problems()`, `campaigns_before_write()`, or any column of `campaigns` (draft PRs #42/#44 redefine them).
- Migrations are numbered from `20261206100000`. Never edit an applied migration.
- Limits: links 0–5, https only, URL ≤ 500 chars, label ≤ 60 chars; PDF 0–1, ≤ 5,242,880 bytes, must start with `%PDF-`; images 0–3, JPEG/PNG/WebP by content, ≤ 5 MB input, stored JPEG q85, ≤ 2,000 px longest side, sRGB, no metadata; ≤ 20 unattached uploads per business.
- Storage paths are opaque: `incoming/<file id>.pdf`, `<file id>.pdf`, `<file id>.jpg`. No user id in any path.
- Storage calls only in `src/lib/storage.ts`; database calls only in `src/lib/db/*`; the browser never imports the Supabase SDK for uploads (plain `fetch` PUT).
- Signed read URLs last 10 minutes and are made only from paths returned by `campaign_attachments()` through the session client.
- Attachments change only while the campaign is `draft`. The only later change is an admin removal, which deletes the row and the object; `moderation_events` is the record.
- Admin removal reason: 2–200 characters (the `moderation_events_decision_check` limit; the spec's 3–500 yields to the existing constraint).
- Copy: plain, no emoji, curly apostrophes (’) as in the existing UI; never "Sample" tags; check every page at 390 px.
- Before declaring done: `npm run lint`, `npm run typecheck`, `npm test`, `supabase test db` on a throwaway instance (see memory: local DB has Cray drift; don't `db reset` the main local DB), and a hand run of the flow.

## Review Focus

1. **The PDF upload never arrives** (tab closed, signed URL expired, network drop): "finish upload" must answer "Your PDF didn’t finish uploading. Please choose it again." and delete the `uploading` row, not leave a stuck spinner. → Task 5 (`processCampaignPdf` given empty bytes) and Task 6 (finish action handles a missing object).
2. **A file already attached to another campaign of the same business** is offered to this one (copied form, two tabs): refused with `file_not_available`. → Task 1 pgTAP.
3. **Save pressed while a file is still uploading:** the "Save and continue" / submit button is disabled with "Wait for your files to finish uploading". → Task 7 manual check step.
4. **A PDF name with slashes, control characters, emoji or 300 characters:** stored name is cleaned and cut to 120 characters, ending in `.pdf`. → Task 5 test.
5. **An admin presses "Remove" twice:** the second call is a no-op error (P0002), no second notification or moderation event. → Task 3 pgTAP.

---

### Task 1: Tables, bucket and attachment functions

**Files:**
- Create: `supabase/migrations/20261206100000_campaign_attachments.sql`
- Create: `supabase/tests/campaign_attachments.test.sql`
- Modify: `src/types/database.ts` (regenerate with `npm run db:types` against the throwaway instance)

**Interfaces:**
- Produces (SQL):
  - bucket `campaign-files`: private, `file_size_limit` 5242880, `allowed_mime_types` `{application/pdf,image/jpeg}`; no `storage.objects` policies (server only), as in `20261109133550`.
  - `campaign_files(id uuid pk, owner_id uuid not null → users on delete restrict, campaign_id uuid → campaigns on delete set null, kind text check in ('pdf','image'), state text check in ('uploading','ready'), path text unique not null, bytes integer (null only while uploading; 1–5242880), pages integer (nullable, ≥1), name text (PDF only, 1–120 chars), position smallint (images only, 1–3), created_at timestamptz default now())`; indexes on `campaign_id`, `owner_id`.
  - `campaign_links(id uuid pk, campaign_id uuid not null → campaigns on delete cascade, position smallint 1–5, url text check (url ~ '^https://\S+$' and char_length(url) <= 500), label text (null or 1–60, trimmed), unique (campaign_id, position))`.
  - RLS on both: select for `owner_id`/campaign's business = `current_user_id()` and admins; `revoke all` from anon, authenticated, service_role, then `grant select` to authenticated, service_role.
  - `register_campaign_file(file_id uuid, owner uuid, kind text, state text, path text, bytes integer, pages integer, name text) returns void` — service_role only; raises `too_many_uploads` (P0001) when the owner already has 20 rows with `campaign_id is null`.
  - `finish_campaign_pdf(file_id uuid, owner uuid, path text, bytes integer, pages integer) returns void` — service_role only; `uploading` → `ready` for that owner's PDF, sets the final path; P0002 if no such uploading row.
  - `discard_campaign_upload(file_id uuid, owner uuid) returns text` — service_role only; deletes that owner's unattached row, returns its path (null if none).
  - `set_campaign_attachments(campaign uuid, links jsonb, files uuid[]) returns void` — authenticated; locks the campaign row; errors: `campaign_locked` (P0001) unless caller owns it and status = `draft`; `file_not_available` (P0001) unless every file is the caller's, `ready`, and `campaign_id` is null or this campaign; `too_many_attachments` (P0001) for > 1 PDF, > 3 images or > 5 links; `link_invalid` (P0001) for a URL/label failing the table checks. Replaces: delete this campaign's links and insert from `links` (array of `{url, label}`, position = order); set `campaign_id = null, position = null` on this campaign's files not listed; attach listed files, images numbered 1..n in array order.
  - `campaign_attachments(campaign uuid) returns jsonb` — authenticated, stable; null unless viewer is admin, the owning business, an influencer while `status = 'open' and applications_close_on >= lagos_today()`, or a creator with any `engagements` row on the campaign. Returns `{"links":[{id,position,url,label}], "files":[{id,kind,path,name,bytes,pages,position}]}`, `ready` files only, ordered by position.
  - `delete_orphan_campaign_files() returns setof text` — service_role only; deletes rows with `campaign_id is null and created_at < now() - interval '1 day'` (covers `uploading`), returns their paths.

- [ ] **Step 1: Write `supabase/tests/campaign_attachments.test.sql`** in the style of `submissions.test.sql` (fixed uuids, `set local role`/`request.jwt.claims` as the existing tests do). Seed businesses Ada and Bola, admin Efe, creators C1 (hired on Ada's campaign K1), C2 (not hired); K1 draft, K2 a second Ada draft, K3 Ada's open campaign. Assertions:
  - `register_campaign_file` as `authenticated` → `throws_ok` permission denied; as service_role registers; the 21st unattached row for Ada → `too_many_uploads`.
  - `set_campaign_attachments(K1, '[{"url":"https://drive.google.com/x","label":"Promo"}]', array[pdf, img1, img2])` as Ada → `lives_ok`; links and files attached, images positions 1 and 2.
  - As Bola on K1 → `campaign_locked`; as Ada on K3 (open) → `campaign_locked`.
  - Bola's file on K1 → `file_not_available`; an `uploading` file → `file_not_available`; a file attached to K1 offered to K2 → `file_not_available` (Review Focus 2).
  - Two PDFs, four images, six links → each `too_many_attachments`; `http://` link → `link_invalid`.
  - Calling again with only `img1` detaches the PDF and `img2` (`campaign_id` null) and leaves one image at position 1.
  - `campaign_attachments(K1)`: Ada sees it; Efe sees it; C2 gets null while K1 is draft; after K1 is set `open` (direct update as postgres) C2 sees it; after `applications_close_on` passes C2 gets null and C1 (hired) still sees it; Bola gets null.
  - Direct `insert`/`update`/`delete` on both tables as authenticated → refused.
  - `delete_orphan_campaign_files()` returns the detached PDF's path once its `created_at` is backdated two days, and not a fresh one.

- [ ] **Step 2: Run** `supabase test db` (throwaway instance). Expected: FAIL, functions missing.
- [ ] **Step 3: Write the migration** with the objects above; comment the "why" (two calls instead of changing `save_campaign_draft`, opaque paths, the draft PRs).
- [ ] **Step 4: Run** `supabase test db`. Expected: `campaign_attachments.test.sql` passes; all other files still pass.
- [ ] **Step 5: Regenerate types** (`npm run db:types`), `npm run typecheck` passes.
- [ ] **Step 6: Commit** — `Add campaign attachment tables and functions`.

### Task 2: Campaigns with attachments wait for review

**Files:**
- Create: `supabase/migrations/20261206100100_attachments_need_review.sql`
- Modify: `supabase/tests/campaign_attachments.test.sql`

**Interfaces:**
- Consumes: Task 1 tables.
- Produces: `transition_campaign()` recreated from its latest body in `20261125100000_campaign_timeline.sql`, with the `submit` condition changed to:

```sql
if c.payment_model = 'fixed'
   and exists (select 1 from public.campaigns k
                where k.business_id = c.business_id and k.approved_at is not null)
   and not exists (select 1 from public.campaign_files f where f.campaign_id = c.id)
   and not exists (select 1 from public.campaign_links l where l.campaign_id = c.id) then
  new_status := 'open';
else
  new_status := 'pending_review';
end if;
```

- [ ] **Step 1: Add tests**: a business with an approved earlier campaign submits a fixed-price draft with one link → `status = 'pending_review'`; the same with no attachments → `open`; admin `approve` of the first → `open`.
- [ ] **Step 2: Run** `supabase test db`. Expected: the attachment case FAILS (goes `open`).
- [ ] **Step 3: Write the migration** (`create or replace`, whole function copied, only the condition and its comment changed; restate grants as the source migration does).
- [ ] **Step 4: Run** `supabase test db`. Expected: all pass, including `campaign_timeline.test.sql` and `campaigns_rls.test.sql`.
- [ ] **Step 5: Commit** — `Send campaigns with attachments to admin review`.

### Task 3: An admin removes one attachment

**Files:**
- Create: `supabase/migrations/20261206100200_attachment_removed_kinds.sql` (enum values only)
- Create: `supabase/migrations/20261206100300_remove_campaign_attachment.sql`
- Modify: `supabase/tests/campaign_attachments.test.sql`
- Modify: `src/lib/notifications.ts`, `src/lib/notification-email.ts`, `src/lib/notification-email-copy.ts`, and their `.test.ts` files
- Modify: `src/types/database.ts`

**Interfaces:**
- Produces (SQL): `alter type public.notification_kind add value 'campaign_attachment_removed'`; `alter type public.moderation_event_kind add value 'campaign_attachment_removed'`.
- `remove_campaign_attachment(what text, attachment uuid, reason text) returns text` — authenticated, admin checked inside (`42501`); `what` in (`file`,`link`) else `22023`; reason trimmed 2–200 else `22023`; deletes the attached row (file rows only where `campaign_id is not null`), P0002 if nothing deleted; inserts `moderation_events (user_id = campaign's business_id, kind, actor_id, reason, detail)` with `detail` like `PDF “brief.pdf” on “<campaign title>” (<campaign id>)`, `Image 2 on …`, `Link https://… on …`; `notify(business, 'campaign_attachment_removed', {campaign_id, campaign_title, what: 'pdf'|'image'|'link', label, note})` where `label` is the PDF name, `Image <position>`, or the link's label or URL; returns the file's path, or null for a link.
- Produces (TS): `describeNotification` case → title `We removed an attachment from “<title>”`, body = note, href `/business/campaigns/<campaign_id>`; `EMAIL_POLICY.campaign_attachment_removed = "always"`; `describeEmail` case, subject `We removed an attachment from your campaign`, blocks: what was removed and from which campaign, `quote("Why", note)`, "The rest of your campaign is unchanged. If your creators need a corrected file, send it to them in your Pitchype messages.", button `See your campaign`.

- [ ] **Step 1: Add pgTAP tests**: as Ada → `42501`; reason `''` → `22023`; as Efe remove K1's PDF → returns its path, row gone, one `moderation_events` row with the reason, one notification for Ada with `what = 'pdf'`; the same call again → P0002 and still one event and one notification (Review Focus 5); removing a link returns null.
- [ ] **Step 2: Add node tests** for the three TS cases (follow the existing `portfolio_sample_hidden` tests: title, href, email subject and that `quote` carries the note). The existing "every emailed kind has copy" test covers the policy entry.
- [ ] **Step 3: Run** `supabase test db` and `npm test`. Expected: new tests FAIL.
- [ ] **Step 4: Write both migrations and the three TS cases.**
- [ ] **Step 5: Run** `supabase test db`, `npm test`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** — `Let an admin remove one campaign attachment`.

### Task 4: Link rules

**Files:**
- Modify: `src/lib/campaign.ts`, `src/lib/campaign.test.ts`

**Interfaces:**
- Produces:
  - `export const ATTACHMENT_LINK_HOSTS: readonly string[]` — registrable domains: `drive.google.com`, `docs.google.com`, `dropbox.com`, `onedrive.live.com`, `1drv.ms`, `sharepoint.com`, `icloud.com`, `wetransfer.com`, `we.tl`, `youtube.com`, `youtu.be`, `vimeo.com`, `tiktok.com`, `instagram.com`, `facebook.com`, `fb.watch`, `x.com`, `twitter.com`. A host matches when it equals an entry or ends with `.` + entry.
  - `export const MAX_ATTACHMENT_LINKS = 5`, `MAX_CAMPAIGN_IMAGES = 3`.
  - `export type AttachmentLink = { url: string; label: string | null }`
  - `export function parseAttachmentLinks(form: FormData): { ok: true; links: AttachmentLink[] } | { ok: false; error: string }` — reads paired `attachmentUrl`/`attachmentLabel` fields, skips rows with an empty URL, trims; refuses: not `https:` ("Use a secure link, starting with https://"), > 500 chars, host not allowed ("Use a link from Google Drive, Dropbox, YouTube or a similar site."), label > 60, label or URL failing `contactProblem()`, more than 5 ("Add up to 5 links."). Returns the normalised `url.href`.
  - `"attachments"` added to `CampaignField` for the form error.

- [ ] **Step 1: Write tests**: accepts `https://drive.google.com/file/d/abc/view` with label "Promo video"; accepts `https://www.youtube.com/watch?v=x` and `https://m.facebook.com/…`; refuses `http://drive.google.com/x`, `https://wa.me/234…`, `https://t.me/x`, `https://evil-drive.google.com.attacker.io/x`, `https://drive.google.com.evil.io/`; refuses a label containing a phone number; six rows → "Add up to 5 links."; empty rows ignored.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** in `src/lib/campaign.ts` next to the destination-link rules.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** — `Add the rules for campaign attachment links`.

### Task 5: PDF and image processing

**Files:**
- Modify: `package.json`, `package-lock.json` (`npm install @cantoo/pdf-lib@2.11.1 --save-exact`)
- Create: `src/lib/campaign-pdf.ts`, `src/lib/campaign-pdf.test.ts`
- Create: `src/lib/campaign-image.ts`, `src/lib/campaign-image.test.ts`

**Interfaces:**
- Produces:
  - `export const MAX_CAMPAIGN_PDF_BYTES = 5_242_880`
  - `export function cleanPdfName(name: string): string` — strips path parts and control characters, collapses whitespace, keeps letters/digits/space/`-_.()`, cuts to 120 chars including a `.pdf` ending (added if missing); empty → `brief.pdf`.
  - `export async function processCampaignPdf(input: Uint8Array): Promise<{ ok: true; pdf: Uint8Array; pages: number | null; repacked: boolean } | { ok: false; message: string }>` — empty input → "Your PDF didn’t finish uploading. Please choose it again."; > 5 MB → "Your PDF must be 5 MB or smaller."; not starting `%PDF-` → "That file isn’t a PDF. Save your brief as a PDF and try again."; otherwise `PDFDocument.load(input, { updateMetadata: false })`, clear Title/Author/Subject/Keywords/Creator/Producer, delete catalog `/Metadata`, `/OpenAction`, `/AA` and the `/Names` → `/JavaScript` entry, `save({ useObjectStreams: true })`; keep the result only if smaller than the input, else return the input with `repacked: false`. Any load/save error (including `EncryptedPDFError`) → `{ ok: true, pdf: input, pages: null, repacked: false }`.
  - `export async function processCampaignImage(file: File): Promise<{ ok: true; jpeg: Buffer } | { ok: false; message: string }>` — reuses `hasAcceptedFormat`, `MAX_INPUT_PIXELS`, `MAX_PHOTO_BYTES` from `src/lib/profile-photo.ts`; `.autoOrient().resize(2000, 2000, { fit: "inside", withoutEnlargement: true }).toColourspace("srgb").jpeg({ quality: 85, mozjpeg: true })`; messages: "Each image must be 5 MB or smaller.", "Images must be JPEG, PNG or WebP pictures.", "We couldn’t read that picture. Try another.", and over 5 MB after encoding "That image is too detailed to store. Try a smaller one."

- [ ] **Step 1: Write `campaign-pdf.test.ts`** building fixtures with `@cantoo/pdf-lib` in the test: a 2-page PDF with Title "Secret plan" and an `/OpenAction` JavaScript action → result `repacked` or not, `pages === 2`, reloaded doc has no title and no `/OpenAction`; an encrypted-looking or truncated `%PDF-` file (e.g. `%PDF-1.7` + garbage) → `ok: true, pages: null, repacked: false`, bytes unchanged; `"hello"` → the not-a-PDF message; 5,242,881 bytes starting `%PDF-` → the size message; empty → the didn’t-finish message (Review Focus 1). `cleanPdfName`: `"../../etc/Brief\u0000 2026 🚀.pdf"` → `"Brief 2026.pdf"` (or the same with the emoji dropped and spacing collapsed); a 300-character name → 120 chars ending `.pdf`; `"notes"` → `"notes.pdf"`; `""` → `"brief.pdf"` (Review Focus 4).
- [ ] **Step 2: Write `campaign-image.test.ts`** with sharp-generated inputs: a 4000×3000 PNG with EXIF → JPEG, longest side 2000, `metadata().exif` undefined; a 300×200 WebP is not enlarged; a text file → the format message; a 9000×9000 (81 MP) PNG → refused (decompression guard).
- [ ] **Step 3: Run** `npm test`. Expected: FAIL (modules missing).
- [ ] **Step 4: Install the dependency and implement both files.**
- [ ] **Step 5: Run** `npm test`. Expected: PASS.
- [ ] **Step 6: Commit** — `Process campaign PDFs and images`.

### Task 6: Storage, data access and the upload actions

**Files:**
- Modify: `src/lib/storage.ts`
- Create: `src/lib/db/campaign-files.ts`
- Create: `src/app/(portal)/(business)/business/campaigns/attachment-actions.ts`
- Modify: `src/app/(portal)/(business)/business/campaigns/actions.ts`

**Interfaces:**
- Consumes: Tasks 1, 3, 4, 5.
- Produces, `src/lib/storage.ts` (bucket `campaign-files`):
  - `campaignPdfUploadUrl(fileId: string): Promise<{ path: string; url: string }>` — `createSignedUploadUrl("incoming/<id>.pdf")`; `url` is what the browser PUTs to.
  - `readCampaignUpload(path: string): Promise<Uint8Array | null>` — null when the object is missing.
  - `saveCampaignFile(path: string, bytes: Uint8Array, contentType: "application/pdf" | "image/jpeg"): Promise<void>`
  - `deleteCampaignObjects(paths: string[]): Promise<void>`
  - `campaignFileUrls(files: { path: string; downloadName: string }[]): Promise<Map<string, { view: string; download: string }>>` — two 10-minute signed URLs each (`createSignedUrl` with and without `{ download: downloadName }`).
- Produces, `src/lib/db/campaign-files.ts`:
  - `registerCampaignFile(input: { fileId: string; ownerId: string; kind: "pdf" | "image"; state: "uploading" | "ready"; path: string; bytes: number | null; pages: number | null; name: string | null }): Promise<"ok" | "too_many_uploads">`
  - `finishCampaignPdf(fileId, ownerId, path, bytes, pages): Promise<boolean>`
  - `discardCampaignUpload(fileId, ownerId): Promise<string | null>`
  - `setCampaignAttachments(campaignId: string, links: AttachmentLink[], fileIds: string[]): Promise<"ok" | "campaign_locked" | "file_not_available" | "too_many_attachments" | "link_invalid">` (session client)
  - `export type CampaignAttachments = { links: { id: string; url: string; label: string | null; host: string }[]; pdf: { id: string; name: string; bytes: number; pages: number | null; view: string; download: string } | null; images: { id: string; position: number; view: string; download: string }[] }`
  - `getCampaignAttachments(campaignId: string, campaignTitle: string): Promise<CampaignAttachments | null>` — session client RPC, then `campaignFileUrls`; image download name `<slugified title>-<position>.jpg`.
  - `removeCampaignAttachment(what: "file" | "link", id: string, reason: string): Promise<"ok" | "gone">` — session client; deletes the returned object via `deleteCampaignObjects`, logging `campaign file delete failed for 1` (count only) on failure.
  - `deleteOrphanCampaignFiles(): Promise<string[]>` (secret-key client).
- Produces, `attachment-actions.ts` (`"use server"`, every action `requireRole("business")` first):
  - `uploadCampaignImageAction(form: FormData): Promise<{ ok: true; id: string; view: string } | { ok: false; message: string }>` — field `image`; process, generate id, save `<id>.jpg`, register `ready`.
  - `startCampaignPdfAction(): Promise<{ ok: true; id: string; url: string } | { ok: false; message: string }>` — register `uploading`, return the upload URL. `too_many_uploads` → "You have too many files waiting. Save your campaign or remove some first."
  - `finishCampaignPdfAction(id: string, originalName: string): Promise<{ ok: true; id: string; name: string; bytes: number; pages: number | null } | { ok: false; message: string }>` — read incoming; on refusal or missing object, `discardCampaignUpload` + delete objects and return the message; else save `<id>.pdf`, `finishCampaignPdf`, delete the incoming object.
- Modify `saveCampaignAction`: before saving, `parseAttachmentLinks(form)`; a failure returns `errors.attachments`. After `saveCampaignDraft` returns an id, call `setCampaignAttachments(id, links, form.getAll("attachmentFile"))`; on any non-`ok` result redirect to `/business/campaigns/<id>/edit?attachments=failed` so the saved draft opens with "Your campaign was saved, but its attachments weren’t. Please add them again." (the edit page reads the param in Task 7).

- [ ] **Step 1: Implement the storage and db functions** (no unit tests: they are thin provider wrappers, as the existing ones are; exercised in Step 3 and Task 9).
- [ ] **Step 2: Implement the actions and the save change.** `npm run typecheck` and `npm run lint` pass.
- [ ] **Step 3: Check the upload path by hand against local Supabase:** call `startCampaignPdfAction` from a scratch page or the Task 7 UI, `curl -X PUT -H 'content-type: application/pdf' --data-binary @brief.pdf "<url>"` → 200; `finishCampaignPdfAction` → `ok`, object at `<id>.pdf`, `incoming/<id>.pdf` gone. Call finish without uploading → the didn’t-finish message and the row gone (Review Focus 1). Note the result in the commit message body.
- [ ] **Step 4: Commit** — `Store campaign attachments through the server`.

### Task 7: The builder's Attachments section

**Files:**
- Create: `src/app/(portal)/(business)/business/campaigns/attachments-field.tsx` (client)
- Modify: `src/app/(portal)/(business)/business/campaigns/campaign-form.tsx` (step 1 section, brief hint, review summary)
- Modify: `src/app/(portal)/(business)/business/campaigns/new/page.tsx`, `[id]/edit/page.tsx` (pass existing attachments; `?attachments=failed` message)
- Move: `src/app/(portal)/(influencer)/profile/shrink-image.ts` → `src/lib/shrink-image.ts` (now used by two features); update its three imports.

**Interfaces:**
- Consumes: Task 6 actions and `CampaignAttachments`; Task 4 limits.
- Produces: `AttachmentsField({ initial: CampaignAttachments | null, error?: string, onBusyChange: (busy: boolean) => void })` rendering:
  - link rows (`attachmentUrl`, `attachmentLabel` inputs), "Add link" up to 5;
  - one PDF slot (`accept="application/pdf"`; client-side check type and ≤ 5 MB for a quick message; `startCampaignPdfAction` → `fetch(url, { method: "PUT", headers: { "content-type": "application/pdf" }, body: file })` with progress text → `finishCampaignPdfAction`); shows name, size, pages, Remove;
  - up to 3 image slots (`shrinkForUpload(file, 2400)` then `uploadCampaignImageAction`), thumbnails with Remove;
  - a hidden `attachmentFile` input per ready file (PDF first, then images in order);
  - the help text from spec §4.1 and the review notice "Campaigns with attachments are checked by our team before they go live."
- The brief hint becomes: "What you’re promoting, who it’s for, and what a great post looks like. If you attach a PDF brief, a short summary here is enough."
- The review step and side summary add one line, e.g. "Attachments: 1 PDF, 2 images, 2 links. Our team checks them before the campaign goes live." Keep the change to `Snapshot`/`Review` to one new field and one line (#42/#44 add lines there too).

- [ ] **Step 1: Build the component and wire it into step 1**; while `onBusyChange(true)`, the form's next/save buttons are disabled with "Wait for your files to finish uploading".
- [ ] **Step 2: Run** `npm run lint`, `npm run typecheck`, `npm test`. Expected: PASS.
- [ ] **Step 3: Check by hand at 390 px and desktop** (`npm run dev`, port 3030): add 2 links, a 4.9 MB PDF, 3 images; a 4th image slot isn't offered; a `.docx` is refused with "Save your brief as a PDF"; pressing Save while the PDF uploads is blocked (Review Focus 3); save; reopen the draft and the attachments are there; remove one image and save; submit → "waiting for review".
- [ ] **Step 4: Commit** — `Add attachments to the campaign builder`.

### Task 8: Showing attachments, and the admin's Remove

**Files:**
- Create: `src/components/campaigns/campaign-attachments.tsx` (server component)
- Create: `src/components/campaigns/remove-attachment-form.tsx` (client, admin only)
- Create: `src/app/(portal)/(admin)/admin/campaigns/attachment-actions.ts`
- Modify: `src/app/(portal)/(influencer)/campaigns/[id]/page.tsx` (after the Brief card; admins see Remove), `src/app/(portal)/(influencer)/jobs/[id]/page.tsx` (after the timeline card), `src/app/(portal)/(business)/business/campaigns/[id]/page.tsx` (after the Brief card), `src/app/(portal)/(admin)/admin/campaigns/page.tsx` (one line per item, "Attachments: 1 PDF, 2 images, 1 link. Open the campaign to check them.", and the page lead adds "and every campaign with attachments")
- Modify: `docs/DESIGN_SYSTEM.md` (the attachments block, if it becomes reusable as built)

**Interfaces:**
- Consumes: `getCampaignAttachments`, `removeCampaignAttachment`.
- Produces: `CampaignAttachmentsCard({ campaignId: string; campaignTitle: string; canRemove?: boolean })` — renders nothing when null or empty; else a `SectionCard` titled "Attachments": links as a list showing label (or "Link") and the host in muted text, opening in a new tab with `rel="noopener noreferrer"`; the PDF as "Open PDF" plus "<name>, <pages> pages, <size>"; images in a 3-column grid, tap to open the view URL, each with a "Download" link (download URL). With `canRemove`, each item has a Remove control asking for a reason (2–200 chars).
- `removeAttachmentAction(form: FormData): Promise<{ status: "idle" | "error"; message?: string }>` — `requireRole("admin")`; fields `what`, `id`, `reason`; `gone` → "That attachment was already removed."; `sendEmailsAfterResponse()`; `refresh()`.
- A skeleton isn't needed: the card renders inside pages that already have one; add a `PanelSkeleton` line to those pages' fallbacks only if the page's shape changes noticeably.

- [ ] **Step 1: Build both components and the action; add them to the four pages.**
- [ ] **Step 2: Run** `npm run lint`, `npm run typecheck`, `npm test`. Expected: PASS.
- [ ] **Step 3: Check by hand:** as the admin open the waiting campaign, open the PDF, download an image (file is `.jpg`), remove a link with a reason → it disappears, the business has a bell notification and (with emails on) an email; approve; as an unhired creator see the attachments at 390 px; as the hired creator see them on the job page after applications close.
- [ ] **Step 4: Commit** — `Show campaign attachments and let admins remove one`.

### Task 9: Daily clean-up

**Files:**
- Modify: `src/lib/review-deadlines.ts`, `src/lib/review-deadlines.test.ts`

**Interfaces:**
- Consumes: `deleteOrphanCampaignFiles`, `deleteCampaignObjects`.
- Produces: deps `deleteOrphanCampaignFiles: () => Promise<string[]>` and `deleteCampaignObjects: (paths: string[]) => Promise<void>`; result fields `campaignOrphans: number | null` and `campaignObjectsFailed: number`; `cronStatus` returns 500 when `campaignOrphans === null` or `campaignObjectsFailed > 0`, as for proof files. Runs after the proof-file step.

- [ ] **Step 1: Write tests** mirroring the proof-orphan ones: paths returned are passed to `deleteCampaignObjects`; a throwing delete sets `campaignObjectsFailed` to the count and status 500; a throwing query sets `campaignOrphans: null` and status 500; the proof step still runs when the campaign step fails.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** — `Clear unattached campaign files daily`.

### Task 10: Docs and final checks

**Files:**
- Modify: `CLAUDE.md` (§4 layout: `campaign-pdf.ts`, `campaign-image.ts`, `db/campaign-files.ts`; §5 Campaign: attachments, the review rule, locking, admin removal; §8: `campaign_attachment_removed`), `docs/campaign-spec-decisions.md` §7, `docs/TODO.md` (tick "Campaign images"; add "PDF text isn't scanned for contact details; admins review"), `docs/PROVIDERS.md` (the `campaign-files` bucket and signed upload URLs; replacement: S3/R2 presigned PUT and GET), `docs/superpowers/specs/2026-12-01-campaign-attachments-design.md` (removal reason 2–200, per Global Constraints)

- [ ] **Step 1: Update the docs.**
- [ ] **Step 2: Run everything:** `npm run lint`, `npm run typecheck`, `npm test`, `supabase test db` (throwaway instance), `npm run build`. Expected: all pass.
- [ ] **Step 3: Hand run end to end** (spec §7, "By hand"), including deleting a draft with files and running `/api/cron/review-deadlines` with a backdated `created_at` to see the files go.
- [ ] **Step 4: Commit** — `Document campaign attachments`.
