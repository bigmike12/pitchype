# Media Uploads Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Business logo, campaign banner and brief video, creator submission video (each video ≤ 20 MB), and automatic deletion of every video 90 days after its work ends, with warnings.

**Architecture:** Videos go browser → R2 on a presigned PUT (the campaign-PDF pattern), then a finish action checks size and file signature and registers the row. Images keep going through Server Actions and `sharp`. Rows live in the existing `campaign_files` and `proof_files` tables, widened by new migrations. Deletion is one more step in the daily `review-deadlines` job; warnings and notices are two new notification kinds.

**Tech Stack:** Next.js 16 Server Actions, Supabase SQL functions (pgTAP tests), `sharp`, R2 through `src/lib/storage.ts`, `node --test` for unit tests.

**Spec:** `docs/superpowers/specs/2026-12-22-media-uploads-design.md`. Read it first; also `docs/cloudflare-migration.md` and CLAUDE.md §2, §2a, §5 (Campaign attachments, UGC), §6, §7, §8.

**Prerequisite (stop if not met):** the R2 storage driver from `docs/cloudflare-migration.md` stages B to E is merged, `STORAGE_PROVIDER=r2` works in the target environment, and `storage.ts` can presign a PUT with a signed `Content-Length`. Tasks 1 to 4 and 10 to 11 run against the Supabase driver too; Task 2 lists exactly what it needs from the driver.

## Global Constraints

- Video: MP4 or MOV only, **1 byte to 20,971,520 bytes**, judged by the file's own header, never the browser's type or filename.
- Count: 1 brief video per campaign; 1 video per work submission round. On a UGC campaign the video takes the place of one link.
- Logo: JPEG, PNG or WebP up to 5 MB in, stored as a 512 px WebP. Banner: same input, stored as a 16:9 JPEG up to 2,000 px. Metadata stripped for both.
- Retention: `MEDIA_RETENTION_DAYS = 90`, warning `MEDIA_WARNING_DAYS = 14`, both in `src/lib/media.ts` only.
- Creator video: deleted 90 days after the hire's `settled_at`; never while a dispute on that hire is open. Brief video: 90 days after the campaign ends (`closed_at` for closed or cancelled; the completion time for completed). Banners, logos, PDFs, screenshots never expire.
- Everything private: signed links valid 10 minutes, created only after the existing authorised read. Opaque ids, never a user id or browser filename in a path.
- Admin may remove a video or banner with a reason of 2 to 200 characters (recorded, person notified).
- Schema only by new migration files; never edit an applied one. RLS default-deny; clients never write these rows directly.
- **Do not change** `start_payment`, `record_card_payment`, `settle_money`, `settle_engagement_internal`, `approve_application`, `start_engagement`, `submit_work`, `accept_submission`, `decide_dispute`. If a task seems to need it, stop and ask the owner.
- Money-critical kinds are never pruned; the two new kinds are not money-critical.
- No commits unless the owner asks. Before finishing: `npm run lint`, `npm run typecheck`, `npm test`, `supabase test db` on a throwaway instance (CLAUDE.md memory: the local DB has Cray drift).

## Review Focus

Failure modes the spec implies that no single feature task would otherwise pin; each has its test in the named task.

1. A text or image file renamed `.mp4`, or a truncated MP4 (Task 1).
2. Exactly 20,971,520 bytes passes; one byte more is refused; 0 bytes refused (Task 1).
3. A presigned upload that never finishes leaves an object nobody points at (Task 3, Task 9 step 4).
4. The deletion job runs twice, or fails after deleting the object but before marking the row (Task 9).
5. Day 90 arrives while the hire is in dispute, or the hire was refunded rather than paid (Task 8).
6. An iPhone MOV that browsers can't play shows a download button, not a broken player (Task 6).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/media.ts` (new) | Pure rules: limits, `sniffVideo`, `checkVideoUpload`, date arithmetic, words for "removed after 90 days". No provider imports. |
| `src/lib/media.test.ts` (new) | Unit tests for the above. |
| `src/lib/storage.ts` (modify) | Video upload URL, object size and head read, move, signed URLs for a video; logo and banner objects. Still the only storage caller. |
| `src/lib/campaign-image.ts` (modify) | Add `processBanner`; `src/lib/logo-image.ts` (new) `processLogo`. |
| `supabase/migrations/20261222100000_media_campaign_files.sql` (new) | Banner and video kinds, removed/notified columns, attachment functions. |
| `supabase/migrations/20261222100100_media_proof_videos.sql` (new) | Video proof files. |
| `supabase/migrations/20261222100200_business_logo.sql` (new) | Logo column and functions. |
| `supabase/migrations/20261222100300_media_retention.sql` (new) | Due lists, mark-removed, notices, admin removal. |
| `supabase/tests/media_*.test.sql` (new) | pgTAP for each migration. |
| `src/lib/db/media.ts` (new) | The only code calling the media SQL functions (due lists, mark removed, logo, admin removal). |
| `src/lib/db/campaign-files.ts`, `proof-files.ts` (modify) | Register and read videos and banners. |
| `src/lib/media-retention.ts` (new) | The daily step: warn, delete, mark; takes its dependencies like `review-deadlines.ts`. |
| `src/lib/review-deadlines.ts`, `src/app/api/cron/review-deadlines/route.ts` (modify) | Run the new step. |
| `src/lib/notifications.ts`, `src/lib/notification-email-copy.ts`, `src/lib/notification-email.ts` (modify) | `media_expiring`, `media_removed`. |
| `src/components/media/` (new) | `video-player.tsx`, `removed-note.tsx`, upload field for a video. |
| Business campaign attachments form, submit-work form, account page, creator campaign and job pages (modify) | Use the above. |
| `docs/PROVIDERS.md`, `docs/TODO.md`, CLAUDE.md §5 (modify) | Record the change. |

---

### Task 1: Media rules (pure)

**Files:**
- Create: `src/lib/media.ts`, `src/lib/media.test.ts`

**Interfaces:**
- Produces:
  - `MAX_VIDEO_BYTES = 20_971_520`, `MEDIA_RETENTION_DAYS = 90`, `MEDIA_WARNING_DAYS = 14`
  - `type VideoKind = "mp4" | "mov"`
  - `sniffVideo(head: Uint8Array): VideoKind | null` (reads the `ftyp` box in the first 12 bytes; brand `qt  ` is mov, any other known ISO brand is mp4)
  - `checkVideoUpload(input: { bytes: number }): { ok: true } | { ok: false; message: string }` (message for 0 bytes and for over the limit says to share a link)
  - `videoContentType(kind: VideoKind): "video/mp4" | "video/quicktime"`
  - `deletionDate(from: Date): Date` (from + 90 days) and `warningDate(from: Date): Date` (deletion − 14 days)
  - `removedAfterWords(): string` → `"Video removed after 90 days"`

- [ ] **Step 1: Write failing tests** (`node --test`): `sniffVideo` returns `mp4` for a header with `ftypisom`, `mov` for `ftypqt  `, `null` for PNG bytes, for plain text renamed `.mp4`, for an empty array and for 8 bytes; `checkVideoUpload({bytes: 20_971_520})` ok, `{bytes: 20_971_521}` refused with a message containing "link", `{bytes: 0}` refused; `deletionDate(new Date("2026-01-01T00:00:00Z"))` is `2026-04-01T00:00:00Z` and `warningDate` of the same is 2026-03-18.
- [ ] **Step 2: Run** `npm test -- --test-name-pattern=media` (or `node --test src/lib/media.test.ts`); expect FAIL, module missing.
- [ ] **Step 3: Implement** `src/lib/media.ts` with the signatures above. No `server-only` import (pure, testable).
- [ ] **Step 4: Run** the same command; expect PASS.

### Task 2: Storage functions for videos, banners and logos

**Files:**
- Modify: `src/lib/storage.ts`; Test: `src/lib/storage.test.ts` (create, with a fake driver in the pattern the R2 driver tests use)

**Interfaces:**
- Consumes (from the R2 driver work): put, get, ranged get, head (size), remove, copy, presign GET (with download name), presign PUT with signed `Content-Length` and `Content-Type`.
- Produces, all in `storage.ts`:
  - `mediaVideoUploadUrl(area: "campaign" | "proof", fileId: string, ownerId: string, bytes: number): Promise<{ path: string; url: string }>` → incoming path `incoming/<fileId>.mp4` in the right private bucket
  - `mediaObjectSize(area, path): Promise<number | null>` (null only for a missing object; other failures throw, as `readCampaignUpload` does)
  - `mediaObjectHead(area, path, length: number): Promise<Uint8Array | null>` (first bytes only, never the whole file)
  - `moveMediaObject(area, from: string, to: string): Promise<void>` (copy then remove incoming; idempotent if `to` exists)
  - `mediaVideoUrls(area, files: {path: string; downloadName: string}[]): Promise<Map<string, {view: string; download: string}>>`
  - `saveLogo(businessId: string, version: number, webp: Buffer): Promise<void>`, `logoUrls(items: {id: string; path: string}[]): Promise<Map<string, string>>`
  - Deleting reuses `deleteCampaignObjects` and `deleteProofObjects`.

- [ ] **Step 1: Write failing tests** with a fake driver: the upload URL for 20 MB carries the declared length; `mediaObjectHead` requests only the length asked for; `mediaObjectSize` returns null for a 404 and throws for a 500; `moveMediaObject` run twice leaves one object.
- [ ] **Step 2: Run** `node --test src/lib/storage.test.ts`; expect FAIL.
- [ ] **Step 3: Implement** the functions. On the Supabase driver, content-length can't be pinned on the signed URL: say so in a comment; the size is re-checked after upload either way.
- [ ] **Step 4: Run** the test; expect PASS. Update `docs/PROVIDERS.md` rows for the new functions in the same change.

### Task 3: Campaign banner and brief video (database and actions)

**Files:**
- Create: `supabase/migrations/20261222100000_media_campaign_files.sql`, `supabase/tests/media_campaign_files.test.sql`
- Modify: `src/lib/db/campaign-files.ts`, `src/lib/campaign-image.ts`, `src/app/(portal)/(business)/business/campaigns/attachment-actions.ts`

**Interfaces:**
- Produces (SQL): `campaign_files.kind` accepts `banner` and `video`; new nullable `removed_at`, `expiry_notified_at`, `content_type`; path check allows `.mp4` and the banner's `.jpg`; at most 1 banner and 1 video per campaign and 3 images; a video may be `uploading` (like a PDF); `finish_campaign_video(file_id uuid, owner uuid, path text, bytes integer)` (service role, like `finish_campaign_pdf`); `register_campaign_file` accepts the new kinds; `set_campaign_attachments` and `campaign_attachments()` re-created with banner and video added **and every existing behaviour kept** (copy the current bodies from their latest migration, `20261206100000` or later; check for later re-creations first).
- Produces (TS): `registerCampaignFile` kind `"pdf" | "image" | "banner" | "video"`; `finishCampaignVideo(fileId, ownerId, path, bytes): Promise<boolean>`; `CampaignAttachments` gains `banner: {id; view} | null` and `video: {id; bytes; view; download} | {id; removed: true} | null`; `processBanner(file: File): Promise<{ok: true; jpeg: Buffer} | {ok: false; message: string}>`; actions `uploadCampaignBannerAction(form)`, `startCampaignVideoAction(declaredBytes: number, originalName: string)`, `finishCampaignVideoAction(id: string)`.

- [ ] **Step 1: Write pgTAP** `media_campaign_files.test.sql`: owner registers a video, finishing it moves it to `ready`; a second video on the same draft is refused `too_many_attachments`; another business can't finish or attach it (`file_not_available`); after submit the attachments are locked (`campaign_locked`); a creator with no access reads nothing from `campaign_attachments()`; clients can't insert into `campaign_files`; a removed video appears as `removed` not as a URL.
- [ ] **Step 2: Run** `supabase test db` on a throwaway instance; expect FAIL.
- [ ] **Step 3: Write the migration** as described in Interfaces.
- [ ] **Step 4: Run pgTAP**; expect PASS. Run the existing `campaign_attachments.test.sql`; expect still PASS.
- [ ] **Step 5: Write failing unit tests** for `processBanner` (a 4000×3000 PNG becomes a ≤2000 px 16:9 JPEG with no EXIF; a text file is refused) in `src/lib/campaign-image.test.ts`; implement with `sharp` beside `processCampaignImage`.
- [ ] **Step 6: Implement the actions.** `startCampaignVideoAction` refuses declared bytes failing `checkVideoUpload`, registers an `uploading` row, returns the signed PUT. `finishCampaignVideoAction` follows `finishCampaignPdfAction`: owner lookup first, `mediaObjectSize` must equal the registered declared size and pass `checkVideoUpload`, `sniffVideo(mediaObjectHead(...12))` must not be null, then `moveMediaObject` to `<id>.mp4` and `finishCampaignVideo`; any failure removes the incoming object and the row (`discardCampaignUpload`).
- [ ] **Step 7: Run** `npm run typecheck && npm test`; expect PASS.

### Task 4: Creator submission video (database and actions)

**Files:**
- Create: `supabase/migrations/20261222100100_media_proof_videos.sql`, `supabase/tests/media_proof_videos.test.sql`
- Modify: `src/lib/db/proof-files.ts`, `src/lib/proof-upload.ts` or a new `src/lib/proof-video.ts`, the submit-work Server Action and form (find with `grep -rn "submitWorkAction" src`)

**Interfaces:**
- Produces (SQL): `proof_files.content_type` also allows `video/mp4` and `video/quicktime`; `bytes` limit 20,971,520 for those types (5,242,880 stays for webp); `state` (`uploading`/`ready`, existing rows `ready`), `removed_at`, `expiry_notified_at`; path `<owner id>/<uuid>.mp4`; `register_proof_video(owner uuid, path text, content_type text, bytes integer)` and `finish_proof_video(file_id uuid, owner uuid, bytes integer)` (service role only); a unique rule: at most one video per submission.
- Produces (TS): `registerProofVideo(...)`, `finishProofVideo(...)`; actions `startSubmissionVideoAction(engagementId: string, declaredBytes: number)` (checks the caller is the creator on a hire that may submit) and `finishSubmissionVideoAction(id: string)`; returns the proof file id the form then passes in the existing file-id list to `submit_work`.

- [ ] **Step 1: Read `submit_work`'s current body** (latest migration defining it). Confirm it accepts a proof file id that is a video: it must only check ownership, not-yet-attached and the existing file count. If it filters or counts by content type in a way that breaks, **stop and report**; do not change it.
- [ ] **Step 2: Write pgTAP**: a creator submits work with one link plus one video id and it attaches; two videos in one submission are refused; another creator's video id is refused; video-only submission (no link, no screenshot) is accepted; a 20,971,521-byte registration is refused; the dispute-statement path still takes only webp.
- [ ] **Step 3: Run pgTAP; expect FAIL. Write the migration; run; expect PASS.** Re-run `submissions.test.sql`, `proof_*` tests; expect PASS.
- [ ] **Step 4: Implement the actions** like Task 3's, with the same checks. In the submit action: on a UGC hire (recognised from its agreement, as today) the video counts as one deliverable in place of a link, so a UGC submission needs `links + videos` equal to the deliverable count (write the failing test in the existing `ugc` delivery tests first); on any other campaign the video is extra evidence.
- [ ] **Step 5: Run** `npm test` and `npm run typecheck`; expect PASS.

### Task 5: Business logo

**Files:**
- Create: `supabase/migrations/20261222100200_business_logo.sql`, `supabase/tests/media_business_logo.test.sql`, `src/lib/logo-image.ts`, `src/lib/logo-image.test.ts`
- Modify: the business account page and its actions, `src/lib/db/media.ts` (create)

**Interfaces:**
- Produces (SQL): `business_profiles.logo_path text` (opaque `logos/<uuid>.webp`), `set_business_logo(owner uuid, path text)` (service role; returns the old path or null), `business_logo_paths(owners uuid[])` (security definer; returns `(owner_id, path)` only to the business itself, admins and signed-in influencers: the same people who can already see the business name on campaigns).
- Produces (TS): `processLogo(file: File): Promise<{ok: true; webp: Buffer} | {ok: false; message: string}>` (512 px square cover, WebP); `setBusinessLogo(ownerId, path): Promise<string | null>`; `businessLogoUrls(ownerIds: string[]): Promise<Map<string, string>>`; `uploadLogoAction(form)`, `removeLogoAction()`.

- [ ] **Step 1: Write pgTAP**: a business reads its own logo path; a signed-in influencer reads it; a different business and a signed-out caller read nothing; setting a new logo returns the old path.
- [ ] **Step 2: Run; expect FAIL. Write migration; run; expect PASS.**
- [ ] **Step 3: Failing unit tests for `processLogo`** (a 3000×2000 JPEG with EXIF GPS becomes a 512×512 WebP without EXIF; a PDF is refused). Implement.
- [ ] **Step 4: Implement the actions** (business role only; owner id from the session): save the new object, set the path, delete the old object; if setting fails delete the new object.
- [ ] **Step 5: Show the logo** on the business account page, the creator's campaign page and the creator's job page beside the business name, using `businessLogoUrls`; a missing logo shows the existing initial. Check at 390 px.

### Task 6: Attachments form and campaign page (business and creator)

**Files:**
- Modify: `src/app/(portal)/(business)/business/campaigns/attachments-field.tsx`, `src/components/campaigns/campaign-attachments.tsx`, the admin campaign view
- Create: `src/components/media/video-player.tsx`, `src/components/media/removed-note.tsx`, `src/components/media/video-upload.tsx`

**Interfaces:**
- Produces: `<VideoPlayer view={string} download={string} name={string} />` (a `<video controls preload="metadata">` with a "Download" link; if the element fires `error`, shows only the download link and the words "This video can't be played here; download it to watch."), `<RemovedNote />` (uses `removedAfterWords()`), `<VideoUpload start={...} finish={...} onDone={(id) => void} />` (chooses a file, refuses over 20 MB with "Over 20 MB? Share it as a link instead.", PUTs with `XMLHttpRequest` for progress as the PDF field does, then calls finish; a cancelled or failed upload calls the discard action).

- [ ] **Step 1: Write failing tests** for the pure helpers the components use (declared-size check message; `removedAfterWords`). Component tests are not the project's habit; check the behaviour in the browser instead.
- [ ] **Step 2: Implement** the three components, add banner and video to the attachments form (draft only, locked after submit, summary lists them), render banner and video to people who can see the campaign.
- [ ] **Step 3: Verify in the browser** (`npm run dev` on 3030, local session; if the Chrome tools are down use the headless approach in the local-visual-check memory): upload a 5 MB MP4, an 18 MB MP4, a 21 MB MP4 (refused), a renamed `.txt` (refused after upload with a clear message), then save the draft, submit, and confirm the admin review queue shows the banner and video. Say plainly in the report which of these you could not run.

### Task 7: Creator submit form and review views

**Files:**
- Modify: the submit-work form, the business review page, the creator job page, the admin dispute page

- [ ] **Step 1: Add `VideoUpload`** to the submit-work form (one video, optional; not offered when a campaign is per-click, whose submissions are refused anyway). Over 20 MB the form says to use the links field.
- [ ] **Step 2: Show the video** with `VideoPlayer` for the business on the review page, the creator on their job page and admins on disputes, read through the existing authorised functions (extend the submission read to return the video, or `removed`), signed through `mediaVideoUrls`. A removed video shows `RemovedNote`.
- [ ] **Step 3: Failing test first** for the read: another creator's hire returns no video; then implement. Verify the three views in the browser at 390 px and desktop.

### Task 8: Retention: due lists and notices (database)

**Files:**
- Create: `supabase/migrations/20261222100300_media_retention.sql`, `supabase/tests/media_retention.test.sql`

**Interfaces:**
- Produces (SQL, all service role only): 
  - `media_due_for_warning(retention_days int, warning_days int)` and `media_due_for_deletion(retention_days int)` returning `(area text, file_id uuid, path text, owner_id uuid, other_party_id uuid, hire_id uuid, campaign_id uuid, due_on date)`. A submission video is due when its hire's `settled_at` is at least `retention_days` days ago, there is no open dispute (`disputes` row not decided) on the hire and `removed_at is null`; a brief video is due when its campaign's end time is that old (`closed_at` for closed or cancelled; for completed, the time `complete_finished_campaigns()` set it: **read that function; if it records no timestamp, add a `campaign_ended_at(c)` helper that falls back to `updated_at` for a completed campaign and say so in the migration**).
  - `mark_media_warned(file_ids uuid[])`, `mark_media_removed(file_ids uuid[])` (idempotent; sets `removed_at`, clears nothing else), `notify_media(kind text, ...)` or direct inserts through the same path `notify()` uses, writing `media_expiring` and `media_removed` with facts `{count, date, hire_id | campaign_id}` to each person once.
  - `remove_media_as_admin(file_id uuid, reason text)` (admin; reason 2 to 200 chars; writes `moderation_events`, marks removed, notifies the owner) and the TS wrapper returns the path so the caller deletes the object.
- [ ] **Step 1: Write pgTAP** with fixed times: a video whose hire settled 89 days ago is not due, 90 days ago is; a refunded hire counts the same as a paid one; a hire with an open dispute is never due, and becomes due 90 days after it settles; a cancelled campaign's brief video is due 90 days after `closed_at`; an open or paused campaign's is never due; warn list returns each file once (second call after `mark_media_warned` is empty); `mark_media_removed` twice is a no-op; a non-admin calling `remove_media_as_admin` is refused; a decided notification row exists exactly once per person.
- [ ] **Step 2: Run; expect FAIL. Write migration; run; expect PASS.**

### Task 9: Retention: the daily step

**Files:**
- Create: `src/lib/media-retention.ts`, `src/lib/media-retention.test.ts`, `src/lib/db/media.ts` additions
- Modify: `src/lib/review-deadlines.ts`, its test, `src/app/api/cron/review-deadlines/route.ts`

**Interfaces:**
- Produces: `runMediaRetention(deps: MediaRetentionDeps): Promise<{ warned: number; removed: number; failed: number }>` where `MediaRetentionDeps = { dueForWarning(); dueForDeletion(); markWarned(ids: string[]); markRemoved(ids: string[]); deleteObjects(area: "campaign" | "proof", paths: string[]); notifyExpiring(...); notifyRemoved(...) }`; `ReviewDeadlineDeps.runMediaRetention` and `ReviewDeadlinesResult.mediaRetention: {warned: number; removed: number; failed: number} | null` (null when the step failed; `cronStatus` returns 500 when null or `failed > 0`).
- Order inside the step: warn first, then delete. For deletion: delete the object, **then** mark the row removed, then notify; a file whose object delete failed is not marked, counts as `failed` and is retried next run. Deleting an already missing object counts as success (so a crash between delete and mark heals).

- [ ] **Step 1: Write failing tests** with fakes: a due file is deleted, marked and notified once; running the step twice does the work once; object delete throwing leaves it unmarked and `failed: 1`; object already missing then mark works; marking failing after a delete leaves the next run to finish it without a second notice; nothing due does nothing; warnings go out before deletions and not for files already warned.
- [ ] **Step 2: Run** `node --test src/lib/media-retention.test.ts`; expect FAIL. Implement. Expect PASS.
- [ ] **Step 3: Wire into `review-deadlines.ts`** as a step after `pruneNotifications` and before the orphan clean-ups; update its header comment, `cronStatus`, and the existing test that asserts the whole result shape.
- [ ] **Step 4: Orphan sweep:** extend the daily orphan step so an `uploading` video row (campaign or proof) older than a day is removed with its `incoming/` object (the PDF rule); add a test that a day-old unfinished video row and its object are removed and a fresh one is kept.

### Task 10: Notification words

**Files:**
- Modify: `src/lib/notifications.ts`, `src/lib/notification-email-copy.ts`, `src/lib/notification-email.ts`, their tests

**Interfaces:**
- Produces: kinds `media_expiring` (facts `{count: number, date: string, hire_id?: string, campaign_id?: string}`) and `media_removed` (same facts); both `always` in `EMAIL_POLICY`; each links to the hire page or campaign page for that reader's role (use the existing helpers that build those links per role). Copy: the warning names the date and says to download what they want to keep; for UGC it adds that the usage licence is unaffected but the stored copy will not be kept; the removal notice says what was removed, plainly. No emoji; upbeat-neutral tone as the other emails.

- [ ] **Step 1: Run the existing notification tests**; they fail when a kind lacks words (that is the guard). Add a failing test for each kind with a sample row.
- [ ] **Step 2: Implement `describeNotification` and `describeEmail` cases**; expect PASS.

### Task 11: Admin removal, docs and full regression

**Files:**
- Modify: the admin campaign page (`/campaigns/[id]` admin view) and dispute page, `docs/PROVIDERS.md`, `docs/TODO.md`, CLAUDE.md §5 (the UGC "no video is stored" sentence and the Campaign attachments paragraph), `docs/cloudflare-migration.md` (note the final key layout)

- [ ] **Step 1: Add "Remove" with reason** for a video or banner on the admin views, calling `remove_media_as_admin` then deleting the object; verify a non-admin can't reach it (existing authorised-route patterns).
- [ ] **Step 2: Update the docs** in the same change: PROVIDERS rows for the new storage functions and keys, CLAUDE.md wording (videos ≤ 20 MB are now stored for 90 days; links still work for larger files), TODO items for what is deferred (subscription retention, transcoding, duration check, antivirus, contact-detail check in video).
- [ ] **Step 3: Full verification:** `npm run lint`, `npm run typecheck`, `npm test`, `supabase test db` on a throwaway instance (all existing money, submission, dispute, UGC and attachment tests must still pass untouched), `node scripts/money-race.mjs` unchanged and green. Then the browser walk-through: business adds logo, banner and brief video and sends the campaign; admin approves; creator applies, is hired and paid, submits a 12 MB video; business plays and accepts; fast-forward the clock in the local database to day 76 and 90 and run the cron route with `CRON_SECRET`; confirm both people get the warning, then the notice, the object is gone from storage and pages show "Video removed after 90 days". State which steps could not be run.

---

## Self-review

- **Spec coverage:** logo (5), banner and brief video (3, 6), creator video and UGC replacing a link (4, 7), 20 MB and link fallback (1, 6, 7), deletion clocks per hire and per campaign with dispute hold (8, 9), warn 14 days and notice (8, 9, 10), admin removal (8, 11), retention as one constant (1), private signed links (2, 6, 7), admin review for attachments (existing; checked in 6), money functions untouched (Global Constraints, 11), docs (11).
- **Open points a builder must settle by reading code, not guessing:** whether `submit_work` accepts a video id unchanged (Task 4 step 1 stops if not); the exact current bodies of `set_campaign_attachments` and `campaign_attachments()`; the completed-campaign end timestamp (Task 8). Each is a stop-and-report, not a free choice.
- **Names checked:** `finishCampaignVideo`, `mediaVideoUrls`, `moveMediaObject`, `runMediaRetention`, `removedAfterWords`, `MAX_VIDEO_BYTES` are defined in the task that produces them and used by name in later tasks.
