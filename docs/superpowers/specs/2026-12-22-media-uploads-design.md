# Media uploads: logos, banners and short videos (design)

Status: approved by the owner in conversation, 2026-12-22. Builds on the R2 move in `docs/cloudflare-migration.md` (stages B to E must be live first). Nothing here is built.

## Intent

Make Pitchype richer, especially for UGC, without filling R2's free 10 GB (Supabase's was 1 GB). Businesses get a logo, an optional campaign banner and an optional brief video; creators can attach a video to the work they submit. Videos are capped at 20 MB (bigger work is shared as a link, as today) and are **deleted 90 days after the work ends**, with both people warned first. That deletion is what keeps the storage affordable.

## Goals

- Business logo on the business account; optional banner and one brief video per campaign.
- One video (up to 20 MB) per work submission, from creators, on any campaign type.
- Automatic deletion of every video 90 days after the work ends, with a warning 14 days before and a notice after.
- Retention is one constant, so a paid tier can lengthen it later.

## Non-goals

- Transcoding, thumbnails, streaming, duration or codec checks, antivirus scanning of uploads.
- Subscription tiers (only leave room: one place that says "90").
- Deleting images, PDFs or screenshots (only videos expire).
- Public video. Nothing here is public.
- Any change to money, escrow, review clocks, auto-release or disputes.

## Anti-goals

- A video that lets anyone see a job's files who isn't on that job.
- Deleting a video while a dispute about that hire is open.
- A person losing a video with no warning.

## Constraints and what the code already does

- Vercel stops request bodies at 4.5 MB (Server Actions are capped at 6 MB), so a 20 MB video **cannot** go through a Server Action. It goes browser to R2 on a presigned PUT, the way campaign PDFs do now (`campaignPdfUploadUrl`, `finishCampaignPdfAction`).
- R2 cannot enforce a size range on a presigned PUT. The URL is signed with the declared `Content-Length` and `Content-Type`, then the server re-checks the stored object (size and file signature) before anything is attached.
- We cannot compress a video or strip its location data, so a video is stored as uploaded. It is only ever shown through a short-lived signed link to the people on that job.
- Campaigns are visible only to signed-in creators, so banners and logos are private too (signed links), not public.
- Any campaign with an attachment already goes to admin review on submit; a banner or brief video counts as an attachment.
- UGC delivery is currently "one link per deliverable, no video stored" (CLAUDE.md §5). That is deliberately changed here: an uploaded video may take the place of one link.
- Contact details in a brief are refused today; a video cannot be scanned for that. Admin review of the campaign and the report button are the checks.

## Approaches considered

1. **Presigned direct upload to R2 for videos, server-processed uploads for images (chosen).** Same two paths the app already has. Keeps image re-encoding as the security control.
2. Everything direct to R2. Rejected: it would skip the server's re-encoding and metadata stripping of images.
3. Videos by link only, no storage. Rejected: it is what we do today and what the owner wants to improve.

## The design

### What people see

- **Business account:** "Logo" upload (cropped square, shown to creators beside the business name on campaigns, applications and hires).
- **Campaign builder, Attachments section:** optional banner (16:9 crop) and optional brief video (one, up to 20 MB, MP4 or MOV). Over 20 MB the form says to share a link instead and offers the existing links field. All three are fixed once the campaign is sent for review, like other attachments.
- **Submit work (creator):** one optional video next to links and screenshots. On a UGC campaign the video counts as one of the deliverables, in place of a link. The existing rule still holds that a submission needs at least one link or screenshot or video.
- **Viewing:** an inline player on the business's review page and the creator's job page (and the admin dispute page) for people on that hire; a "Download" button; a files list that says "Video removed after 90 days" once gone. A video that a browser can't play (for example some iPhone HEVC files) shows the download button only.

### Rules

| | Rule |
|---|---|
| Video | MP4 or MOV, 1 byte to 20 MB (20,971,520), checked against the file's own header (an `ftyp` box), not the browser's claim |
| Count | 1 per campaign brief; 1 per work submission round (so at most 4 per hire) |
| Logo | any JPEG, PNG or WebP up to 5 MB in; stored as a 512 px WebP, metadata stripped |
| Banner | JPEG, PNG or WebP up to 5 MB in; stored as a 16:9 JPEG up to 2,000 px, metadata stripped |
| Access | private bucket; 10-minute signed links; created only after the same database check that already guards the page |
| Names | opaque ids, never a user id or the browser's filename |
| Admin | can remove a video or banner with a written reason (2 to 200 characters), recorded and notified, as attachments work today (my call: abuse needs an answer) |

### When a video is deleted

Retention is `MEDIA_RETENTION_DAYS = 90` in one file.

- **Creator submission video:** 90 days after its hire settled (paid out or refunded). A hire in a dispute is not settled, so it is never deleted while a dispute is open; the clock starts when the dispute's decision settles it. (My call: per hire, not per campaign, because the settle date is exact and a campaign's "completed" status can lag or never happen.)
- **Brief video:** 90 days after the campaign ends: closed, cancelled or completed. A campaign still open or paused keeps it.
- **Banner and logo:** not deleted (they are images; they stay while the campaign or account exists).
- **Warning:** 14 days before deletion, the daily job tells each person with a video due that day (business and creator on a hire; business for a brief video): what will be removed, the date, and to download anything they want to keep. Emailed always. Once only per file.
- **Done:** after deleting, a short notice says what was removed. The file's row stays as a "removed" marker so pages can say so; the bytes are gone from R2.
- **Licence note:** on UGC the business's usage licence is separate from the file. The warning says the licence continues but the stored copy will not; the copy to keep is a downloaded one.

The daily job is the existing `review-deadlines` run (plain function, safe twice or late). It deletes the object first, then marks the row removed; a failure is logged, leaves the row to be retried the next day, and answers 500 like the other steps. It never touches a hire in a dispute.

### Data (decided by the plan, my proposed shape)

New migrations only. Widen the existing attachment and proof tables with a `kind` that includes `video` (and `banner` for campaign files), plus `removed_at` and `expiry_notified_at`; a business logo as a file reference on the business profile. Writes only through `security definer` functions, reads only through the same authorised functions that serve attachments and proofs today (`campaign_attachments()` style). RLS stays default-deny. No client can write or read these rows directly.

### Notifications

Two new kinds: `media_expiring` (with the date and a count) and `media_removed`, to the people on the file. Each needs a case in `describeNotification` and `describeEmail`; both are emailed `always` (a test fails otherwise). Not money-critical, so ordinary pruning applies.

### Not affected (must stay true)

`start_payment`, `record_card_payment`, `settle_money`, `settle_engagement_internal`, `submit_work`, `accept_submission` and `decide_dispute` are not changed. Whether a video is attached never changes a review deadline, an auto-release or an outcome.

## Tests

- Unit: size and signature checks (a renamed text file, a truncated file, 20 MB exactly and one byte more), the retention date arithmetic, the "which files are due" selection (settled hire, open dispute, cancelled campaign, still-open campaign), notification wording.
- pgTAP: who can read or attach what (outsider, other creator, the other business), counts per round, the removed marker, nothing writable by clients.
- Job: runs twice with the same outcome; a failed object delete is retried; a hire in dispute is skipped.
- Integration with real R2 (needs credentials): presigned PUT with wrong size or type is rejected, CORS from `https://pitchype.com`, private object unreachable unsigned.
- Regression: existing submit-work, UGC delivery and proof-screenshot behaviour unchanged.

## Left to the builder

Exact table and column names, whether the banner reuses `campaign_files` or a new table, the file-signature helper, the player markup, the form wording, and how the admin removal for submission videos is surfaced.

## Owner's calls to check

1. The clock is per hire (settlement) for creator videos and per campaign end for brief videos.
2. Both people on a hire are warned, not only the business.
3. One video per submission round; on UGC it replaces one link.
4. Banner and brief video send a campaign to admin review (existing attachment rule); an admin can remove a video or banner with a reason.
5. Logos and banners are private (signed links), not public.
