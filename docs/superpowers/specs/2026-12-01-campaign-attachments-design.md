# Campaign attachments: design

Date: 2026-12-01. Status: approved 2026-12-01.
Supersedes `docs/campaign-spec-decisions.md` §7 ("no campaign images for now").

## 1. Why

Today a business has to type its whole campaign brief. Many already have the material: a promo
video they just want reposted, a brief written up as a PDF, product photos. Making them retype it is
friction at the moment they're deciding whether Pitchype is worth the effort, and the typed version
is usually worse than the original. This feature lets a business attach what it already has.

## 2. Goals, non-goals, anti-goals

**Goals**
- A business can attach, while building a campaign:
  - **links**, mainly to videos (Google Drive and similar), and to folders when they have more
    images than we take;
  - **one PDF brief**, up to 5 MB, compressed without losing quality;
  - **up to 3 images** that creators download and post, compressed (more go in a Drive link).
- Creators who can see the campaign see the attachments next to the brief. Hired creators keep them.
- Every campaign with attachments is checked by an admin before it goes live.

**Non-goals**
- Video uploads (links only).
- Word documents (PDF only; the form says "Save as PDF").
- Reading the PDF's text or scanning images for contact details automatically (an admin reviews).
- Changing attachments after a campaign is submitted (see §4.5).
- Images for campaign cards or the browse list. Attachments show on the campaign page only.

**Anti-goals (failure even if it works)**
- Attachments become a way around the contact-details rule (a WhatsApp number in a PDF reaching
  creators without anyone looking).
- Attachments slow down businesses that don't use them.
- Compression makes a brief or a photo harder to read.
- The work collides with the two draft PRs (#42 audience check, #44 hire ratings) that touch the
  same builder and campaign functions.

## 3. Constraints found in the code

- **Vercel stops request bodies at 4.5 MB** (`next.config.ts` raises the Server Action limit to 6 MB,
  but Vercel cuts off first). A 5 MB PDF cannot go through a Server Action, so it is uploaded by the
  browser straight to storage with a one-time upload URL, then processed by the server.
- **Images already have a pipeline.** `src/lib/proof-image.ts` checks the bytes (not the browser's
  type), turns the picture upright, shrinks it to 2,000 px on the longest side and saves WebP q80 with
  no metadata. The browser shrinks first (`profile/shrink-image.ts`), so an image request fits under
  Vercel's limit. Campaign images reuse the checks and the resize but are saved as JPEG, because
  creators post them (§4.4).
- **There's an upload-then-attach pattern.** Proof screenshots are registered unattached for their
  owner (`register_proof_file`, service role only), attached by a later function, and unattached ones
  are swept daily (`src/lib/review-deadlines.ts`). Campaign files follow the same shape.
- **Storage goes through `src/lib/storage.ts` only** (§2a). Private buckets use 10-minute signed URLs.
- **The draft PRs redefine these functions:** `save_campaign_draft()` (dropped and recreated by #42),
  `campaign_card()`, `campaign_problems()`, `campaigns_before_write()` (#42, #44). This design must
  not touch any of them, nor add columns to `campaigns` (which `campaigns_before_write()` guards).
  `get_campaign()` is left alone too. `transition_campaign()` is not touched by either PR and is the
  one existing function this design changes.
- **Migration timestamps:** #42 uses `20261204…`, #44 uses `20261205…`. This work uses `20261206…`
  onward so it sorts after both, whichever merges first.
- **Separate issue, found while checking, not part of this work:** `main` has
  `20261204100000_home_creator_picks.sql` and #42 has `20261204100000_audience_checks.sql`, the same
  version. Resolved: #42's is now `20261204095900_audience_checks.sql`.

## 4. What gets built

### 4.1 The builder

An optional **Attachments** section on step 1 ("Start with the basics"), under "Notes for creators":

```
Attachments (optional)
  Links            [ https://drive.google.com/…  ] [ label: Promo video ] [+ add link]
  PDF brief        [ Choose PDF ]  up to 5 MB
  Images           [ + ] [ + ] [ + ]  up to 3, for creators to post
  More images or a video? Share a Google Drive (or similar) link above,
  set so anyone with the link can view.
  ⓘ Campaigns with attachments are checked by our team before they go live.
```

- Files upload as soon as they're picked, each with its own progress and a remove button, so a slow
  connection never loses the whole form. The rest of the builder works while one uploads.
- The typed **brief stays required** (20–3,000 characters) because cards and search use it. Its hint
  changes to say a short summary is fine when a PDF is attached.
- The review step ("Dates, and a last look") and the side summary list what's attached ("1 PDF,
  2 images, 2 links") and repeat the review notice.
- Nothing is required: a business that types its brief sees no change apart from the empty section.

### 4.2 Limits and checks

| Item | Limit | Checked how |
|---|---|---|
| Links | 0–5; https only; ≤ 500 characters; optional label ≤ 60 characters | app (`src/lib/campaign.ts`) and database (shape, count) |
| Link sites | allow-list (below) | app |
| PDF | 0–1; ≤ 5,242,880 bytes; starts with `%PDF-`; opens; not password-protected | server after upload |
| Images | 0–3; JPEG, PNG or WebP by content; ≤ 5 MB input | the image pipeline (§4.4) |
| Unattached uploads per business | ≤ 20 at a time | database, at registration |

**Link allow-list (my call):** file hosts (Google Drive and Docs, Dropbox, OneDrive and SharePoint,
iCloud, WeTransfer) and video and social sites, for "repost this" (YouTube, Vimeo, TikTok, Instagram,
Facebook, X). Anything else, including WhatsApp and Telegram, is refused: "Use a link from Google
Drive, Dropbox, YouTube or a similar site." The list lives in one constant in `src/lib/campaign.ts`.
Links and labels go through the same `contactProblem()` check as the brief.

### 4.3 PDF processing

1. The business picks a PDF. The browser checks type and size (for a quick message only), then asks
   the server for an upload slot (Server Action: business role, under the unattached cap). The server
   registers a `campaign_files` row in state `uploading` (with the PDF's cleaned original name, which
   the browser sends when the upload starts) and returns a one-time upload URL for
   `incoming/<file id>.pdf` in the private `campaign-files` bucket.
2. The browser PUTs the file to that URL with `XMLHttpRequest`, for upload progress (no Supabase SDK in the browser).
3. The browser calls "finish upload" with the file id. The server downloads the incoming object and:
   - refuses it if it's over 5 MB or doesn't start with `%PDF-` (the only two refusals);
   - opens it with **`@cantoo/pdf-lib`** (MIT, maintained fork of `pdf-lib`; new dependency, approved
     2026-12-01) and removes the metadata (title, author, producer, keywords, XMP), document-level
     JavaScript and auto-run actions (`/OpenAction`, `/AA`, the JavaScript name tree);
   - saves it with object streams, which repacks the file without touching images or fonts;
   - stores the repacked file at `<file id>.pdf` (see "Changed during the build" for the size rule);
   - deletes the incoming object and marks the row `ready` with its size and page count (when
     known). Finishing is safe to repeat.
4. **If the library can't open or rewrite the file** (some valid PDFs trip it, and so does any
   encryption, including common "permissions-only" exports), the original is stored unchanged,
   with no page count (my call, 2026-12-01). The business isn't blocked; the admin review (§4.6)
   is the check, and an admin sends back a PDF that needs a password to open.
5. A refusal at step 3 deletes the incoming object and the row and tells the business why.

No page-count limit.

### 4.4 Image processing

Images are **for creators to download and post** (decided 2026-12-01), so they're stored as JPEG,
which every phone gallery and posting app accepts, and the limit is 3 per campaign.

One image per Server Action request: the browser shrinks it first (to 2,000 px, so it fits under
Vercel's limit), then the server checks the content (JPEG, PNG or WebP), turns it upright, resizes
to at most 2,000 px on the longest side (never enlarging; enough for Instagram and TikTok), converts
to sRGB (transparent PNGs are flattened onto white first) and saves **JPEG quality 85** (sharp's mozjpeg) with no metadata, so no GPS or camera
details. Stored at `<file id>.jpg` in `campaign-files`, registered `ready`. The content checks and
resize are shared with `src/lib/proof-image.ts`; only the output step differs.

Creators get a **Download** button on each image (a signed URL with a download file name such as
`<campaign title>-1.jpg`) and a tap-to-view larger copy.

### 4.5 Locking

Attachments can change only while the campaign is a `draft` (which includes a campaign sent back by
an admin). From submission on they're fixed, like deliverables. A live campaign cannot go back to
draft, so a hired creator always has the files they agreed to; no snapshot is needed. The one
exception is an admin removing an attachment (§4.6a).

### 4.6 Review

`transition_campaign()`'s `submit` branch adds one condition: a campaign with any attachment (a link or
a file) goes to `pending_review`, whatever the business's history. Approval, "send back" with a note,
and withdrawal work as today. The approval doesn't change the business's trust for later campaigns
beyond what approval already does (`approved_at`).

The admin campaign review page (`/admin/campaigns`) shows each waiting campaign's attachments beside
its brief: links with their site shown plainly, the PDF ("Open PDF, 12 pages, 1.8 MB") and image
thumbnails, all through signed URLs. The send-back note is how an admin tells the business what to
change.

### 4.6a An admin removes one attachment (decided 2026-12-01)

At any status, an admin can remove a single file or link with a written reason (2–200 characters, the `moderation_events` limit),
for example a contact number missed at review or found through a report. Mirrors the portfolio's
`hide_portfolio_sample()`:
- **the row is deleted** and **the stored file is deleted** from the bucket straight after, to save
  storage and cost (decided 2026-12-01). The function deletes the row and returns the path; the
  server then deletes the object. A failed object delete is logged with a count, as the proof-file
  sweep does, for clearing by hand;
- the record of what happened is the append-only `moderation_events` row (new kind
  `campaign_attachment_removed`), holding the campaign, the kind (PDF, image or link), the PDF's
  name or the link's address, and the reason;
- the business is notified (new kind `campaign_attachment_removed`, with the reason, emailed
  `always`; cases in `notifications.ts`, `notification-email.ts` and `notification-email-copy.ts`).
  Hired creators aren't notified (my call): the item simply stops showing.
- The business can't replace it once the campaign is submitted; if the campaign needs a fixed
  file, the admin explains in the reason and the business messages its creators.

Remove buttons sit next to each attachment on the admin campaign page, which is where reports link to.

**Accepted risk (my call):** linked content (a Drive file, a YouTube description) can be edited
after the admin saw it. We can't prevent that, as with a per-click destination link. Admin
guidance: send back any link you can't open. Creators can report a campaign as today, and an admin
can remove the link.

### 4.7 Who sees attachments

A `campaign_attachments(campaign)` function answers for:
- the owning business, any status;
- admins, any status;
- creators who can see the campaign (the same rule as `get_campaign()`: `open` and applications not
  closed);
- creators with an engagement on the campaign, in any status, for as long as it exists.

Everyone else gets nothing. Files are served only through 10-minute signed URLs made on the server
from paths this function returned; nothing in the bucket is public. Paths are opaque (the file id,
no owner id; my call, following the 2026-11-23 media-key decision that addresses handed to others
don't carry user ids). The owner is on the row only.

Where they appear: the creator campaign page (under the brief), the creator's job page, the
business's campaign page, the admin review page and the builder itself.

### 4.8 Clean-up

- Deleting a draft deletes its links and detaches its files; the daily sweep removes them.
- The daily job (`review-deadlines`, after the proof-file sweep) deletes `campaign_files` rows that
  are unattached and older than 24 hours, and `uploading` rows older than 24 hours, then removes
  their objects (final and incoming paths) from storage. As with proof files, rows go first and a
  failed storage delete is reported, not retried.
- Files on a submitted campaign are kept for as long as the campaign exists.

### Changed during the build (2026-12-01)

- **The cleaned PDF is always stored** (§4.3), whatever its size, unless the cleaned file is over
  5 MB, in which case the original is stored. Stripping scripts is a security property and must not
  depend on size (ruling 2026-12-01; replaces "the original if the repack is larger"). Removal covers
  every Info key, XMP, document-level JavaScript, `/OpenAction`, `/AA` on the catalog, pages and
  annotations, and JavaScript in annotation `/A`. The removed objects' bytes are deleted from the
  file, not just unhooked. **Not covered:** AcroForm-only field actions, RichMedia and XFA; admin
  review is the backstop.
- **Images are flattened onto white** before JPEG, so transparent PNGs don't turn black.
- **The PDF's cleaned name is stored when the upload starts** (`startCampaignPdfAction(originalName)`),
  not at finish. Finishing an upload is safe to repeat, and `discard_campaign_upload` removes only
  `uploading` rows.
- **Admin removal reason is 2–200 characters** (the `moderation_events_decision_check` limit),
  replacing 3–500 in §4.6a.
- **The admin review queue shows counts, not the files.** `/admin/campaigns` lists what is attached
  ("1 PDF, 2 images, 3 links") and links to the campaign page; the full view and Remove are on
  `/campaigns/[id]`. The queue also tells admins to open each link to check where it goes.
- **A trusted business's draft with attachments** shows "Submit for review" and the sentence that
  attachments are checked, since §4.6 sends it to review.

## 5. Data and functions

New migrations from `20261206100000`. No changes to `campaigns` columns or to functions the draft
PRs redefine.

- **Bucket `campaign-files`:** private, 5 MB file limit, `application/pdf` and `image/jpeg`.
  Paths: `incoming/<file id>.pdf` while uploading, then `<file id>.pdf` or `<file id>.jpg`.
- **`campaign_files`:** id, `owner_id` → users, `campaign_id` → campaigns (`on delete set null`),
  `kind` (`pdf` | `image`), `state` (`uploading` | `ready`), `path` (unique), `bytes`, `pages`
  (PDF, nullable), `name` (PDF), `position` (images), `created_at`. RLS: select for the owner and admins; no direct writes for any
  role.
- **`campaign_links`:** id, `campaign_id` (`on delete cascade`), `position` 1–5, `url`, `label`. RLS: select for the owner and admins; no direct
  writes.
- **Enum values** in their own migration (a new value can't be used in the transaction that adds
  it): `notification_kind` and `moderation_event_kind` gain `campaign_attachment_removed`. #44 adds
  values to the same enums with `add value`, which doesn't conflict.
- **`register_campaign_file(...)`** (service role): writes an `uploading` or `ready` row, refusing
  past 20 unattached for the owner. A matching function marks an `uploading` PDF `ready`.
- **`set_campaign_attachments(campaign, links jsonb, files uuid[])`** (authenticated): the caller owns
  the campaign and it's a draft; every file is the caller's, `ready`, and unattached or already on
  this campaign; at most 1 PDF and 3 images; at most 5 well-formed https links. Replaces the
  campaign's set and detaches files no longer listed. Locks the campaign row.
- **`campaign_attachments(campaign)`** (authenticated): the visibility rule in §4.7; returns links and
  file ids, kinds, paths, names, sizes, pages.
- **`remove_campaign_attachment(kind, id, reason)`** (authenticated, admin checked inside): §4.6a.
  Writes the moderation event and the notification, deletes the row, and returns the file's path
  (null for a link) so the server can delete the object.
- **`transition_campaign()`:** the `submit` condition in §4.6.

**Saving.** The campaign save action calls `save_campaign_draft()` and then
`set_campaign_attachments()`. These are two calls, not one transaction, because putting attachments
into `save_campaign_draft()` would conflict with #42. If the second call fails, the draft is saved
without the change and the business sees "Your campaign was saved, but its attachments weren't.
Please try again"; nothing is lost because the uploads are still theirs.

**Boundaries:** storage calls (signed upload URL, download, upload, delete, signed read URLs) live in
`src/lib/storage.ts`; database calls in `src/lib/db/campaign-files.ts`; PDF processing in
`src/lib/campaign-pdf.ts`; link rules in `src/lib/campaign.ts`.

## 6. Docs to update in the same change

`CLAUDE.md` §5 (Campaign: attachments, the review rule, locking) and §4 (layout, if new files
warrant it); `docs/campaign-spec-decisions.md` §7; `docs/TODO.md` (tick the images item, note what's
deferred); `docs/PROVIDERS.md` (the bucket and signed upload URLs, how to replace them with S3
presigned PUTs); `docs/DESIGN_SYSTEM.md` if the file picker becomes a reusable component.

## 7. Testing

- **pgTAP:** `set_campaign_attachments` (owner only, draft only, someone else's file, limits, an
  `uploading` file refused, replacing the set, a fourth image refused); `remove_campaign_attachment`
  (admin only, reason required, the row gone afterwards, notification sent once, moderation event
  written with the reason and what was removed); `campaign_attachments` visibility for each kind of
  viewer, including a hired creator after the campaign closes; `submit` sends a campaign with
  attachments to review even for a trusted business, and one without straight to `open` as before;
  grants (no direct writes, `register_campaign_file` service-role only); the sweep query.
- **Unit (node):** link validation and the allow-list; PDF processing against small fixtures made in
  the test (plain; encrypted or unreadable stored unchanged; not a PDF and over 5 MB refused;
  metadata and JavaScript removed; repack larger than original keeps the original); image output is
  JPEG, at most 2,000 px, with no EXIF; the new notification kind has email copy (the existing test
  fails otherwise).
- **By hand, locally:** build a campaign with a 4.9 MB PDF, 3 images and 2 links; submit; approve as
  an admin; view as a creator on a phone width (390 px); delete a draft and run the sweep.

## 8. Approaches considered

- **A. Direct upload to storage, then repack the PDF on our server with `@cantoo/pdf-lib`.** Chosen.
  It meets 5 MB on Vercel and compresses without quality loss, at the cost of one dependency.
- **B. Same upload, no PDF compression.** No dependency, but drops "compressed".
- **Ruled out:** real image recompression inside PDFs (Ghostscript won't run on Vercel; MuPDF is
  AGPL); a 4 MB cap through a normal Server Action (contradicts 5 MB); accepting Word files (no way to
  compress or preview them, awkward on phones).

## 9. Decided in conversation (2026-12-01)

- PDF only; no Word files.
- Video by link only.
- Campaigns with attachments always wait for an admin; others behave as today.
- Approach A, including the new `@cantoo/pdf-lib` dependency.
- The proposals in §4 (brief still required, link allow-list, locking at submit, who sees what)
  were played back and accepted.
- After the design review: an admin can remove one attachment with a reason and the business is
  told (§4.6a), and the removed row and file are deleted, not kept (the moderation event is the
  record); images are for posting, so they're stored as JPEG with a Download button, and the
  limit is 3 (more go in a Drive link).

**My calls after the design review** (correct any): opaque file paths with no owner id (§4.7); a
PDF the library can't open or rewrite is stored unchanged rather than refused (§4.3); changes to
linked content after review are an accepted risk, with "send back links you can't open" as admin
guidance (§4.6a); hired creators aren't notified when an attachment is removed (§4.6a).

## 10. Left to the builder

Component structure of the attachments section; exact wording beyond the messages above; how the
review step and summary render the attachment list (keep the edits to `Snapshot`/`Review` small, since
#42 and #44 also add lines there, and expect a trivial merge); the skeleton for any new loading state;
whether the image pipeline's noun is a parameter or a second exported function.
