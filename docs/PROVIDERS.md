# Provider dependencies and how to replace them

Pitchype runs on Vercel and Supabase today, but must be movable to plain
Node.js/Docker, self-hosted Postgres and another auth provider without a
rewrite (CLAUDE.md §2a). This file lists every place the code depends on a
provider and what replacing it would take. **Update it whenever a provider
dependency is added or removed.**

## Supabase Postgres (database)

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Schema | `supabase/migrations/*.sql` | No: plain SQL, Postgres 13+ (`gen_random_uuid`, check constraints, unique index) | Apply the files in filename order with `psql` or any migration runner |
| Database roles | Grants and RLS policies name `anon` and `authenticated` | Yes: these are the roles Supabase's API uses | The app connects as its own role instead; grant that role what `lib/db/*` needs. Keep RLS as defence in depth |
| Queries | `src/lib/db/*.ts` only | Yes: they use `supabase-js` (`.from(...).insert(...)`) | Rewrite those files with a Postgres client (e.g. `pg`, `postgres`). Callers don't change |
| Client setup | `src/lib/supabase/server.ts` | Yes | Delete with the step above |
| Generated types | `src/types/database.ts` via `npm run db:types` | Yes: Supabase CLI | Hand-written row types or another Postgres codegen |
| Database tests | `supabase/tests/*.sql` (pgTAP, run by `supabase test db`) | Partly: pgTAP is standard; the tests switch to the `anon` role | Run with `pg_prove`; switch to the app's role |
| Local stack | `supabase/config.toml`, `supabase start` | Yes | Any local Postgres (e.g. a Docker `postgres` container) |

**Export and restore data:** `supabase db dump --data-only > data.sql` (or
`pg_dump` with the connection string from the dashboard), then restore with
`psql` after applying the migrations.

## Supabase Auth

Identities are app-owned: `public.users` has our own `id`, and business tables
reference it. The provider's user id sits in `users.auth_user_id`, with no
foreign key into Supabase's `auth` schema.

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Sign-up, login, sign-out, password reset, emailed links, "who is signed in" | `src/lib/auth.ts`, the only file that calls `supabase.auth` | Yes | Rewrite this file against the new provider. Callers use `signUp`, `signIn`, `requireUser`, etc. and don't change |
| Session cookies and refresh | `src/proxy.ts` → `src/lib/supabase/proxy.ts` | Yes | The new provider's session handling |
| Identity inside SQL | `public.current_user_id()` and `public.create_app_user()` read `auth.uid()` / `auth.jwt()`. Every RLS policy goes through `current_user_id()` | Yes, but only those two functions | Reimplement them, e.g. from a `current_setting('app.user_id')` the app sets per connection |
| Email templates | `supabase/templates/*.html` (Go template variables like `{{ .TokenHash }}`) | Partly | Port the wording and links to the new provider's templates |
| Sending auth email | Resend, configured as custom SMTP in the Supabase dashboard | Config only | Point the new provider's SMTP at Resend |
| Rate limits on sign-in and token refresh | Supabase counts per IP; calls from our server share the server's IP | Yes | If limits bite at scale: enable IP forwarding (`Sb-Forwarded-For`, needs a secret key) |

Access control lives in both places on purpose: RLS (through
`current_user_id()`) protects every table, and `lib/db` functions take
explicit user ids, so they keep working with a plain Postgres client.

**Moving users out:** `auth.users` (passwords are bcrypt hashes, which most
providers can import) and `public.users` both export with `pg_dump`.

## Supabase Storage (profile photos, covers, work samples and proof of work)

Creators' photos, covers, Hub backgrounds and work samples are processed on our server
(`src/lib/profile-photo.ts`, using `sharp`, which runs anywhere Node does) and
only the result is stored, in the public `profile-photos` bucket:

- photo: a 512px square WebP, `<media key>/<version>.webp`
- cover (since 2026-11-23): 1600×900 WebP, `<media key>/cover-<version>.webp`
- Hub background (since 2026-12-05): 1200×1500 WebP (4:5),
  `<media key>/hub-bg-<version>.webp`
- work sample (since 2026-11-23): longest side 1200px, shape kept,
  `<media key>/sample-<sample id>-<version>.webp`
- Hub link thumbnail (since 2026-12-04): longest side 800px, shape kept,
  `<media key>/link-<link id>-<version>.webp`. Made by our server from the
  picture a link's page names for sharing (or a YouTube video's fixed
  thumbnail address, `i.ytimg.com`), fetched with plain `node:https`
  (`src/lib/link-fetch.ts`), not a provider. `deleteOtherLinkThumbnails`
  lists the folder (`storage.list`) to remove pictures of deleted links.

The folder is the creator's `influencer_profiles.media_key`, a random id that
is not their user id, so public image addresses don't reveal user ids (since
2026-11-23; before that, folders were named by user id, and
`scripts/move-photos-to-media-keys.mjs` copies those across).

Every file is under the bucket's 1MB limit (the pipeline lowers the quality
until it fits). The database stores only version numbers (and sample ids), so
the storage provider never appears in business data. A version is never
reused (`nextImageVersion`), because files are cached for a year under it.

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Upload, delete, public URL | `src/lib/storage.ts`, the only file that touches storage | Yes: `supabase.storage` | Rewrite this file for S3, R2 or local disk (keep the same path scheme). Callers don't change |
| The bucket | `supabase/migrations/*_create_profile_photos_bucket.sql` inserts into `storage.buckets` | Yes | Create the bucket (public read, server-only write) in the new provider; skip this migration on plain Postgres |
| Server-only writes | `src/lib/supabase/admin.ts` (the secret key, `SUPABASE_SECRET_KEY`). No storage policies, so nobody else can write | Yes | The new provider's server credentials |
| Recording the current photo, cover and sample image | `setPhotoVersion`, `setCoverVersion` and `setSampleImageVersion` in `src/lib/db/creators.ts` use the same secret-key client, because creators can't write those columns | Partly | With a direct Postgres connection, the app's own role writes them |

**Export:** download the bucket with the Supabase CLI
(`supabase storage cp -r ss:///profile-photos ./profile-photos --experimental`)
or the Storage API, then upload the same paths to the new provider.

**Proof of work (`work-proof` bucket, Stage 7).** Screenshots creators and
businesses attach to a submission or a dispute statement go through the same
kind of pipeline (`src/lib/proof-image.ts`, `sharp`): contents checked, turned
upright, shrunk to 2,000px on the longest side, saved as WebP with no
metadata, at most 5 MB. Unlike profile photos the bucket is **private**: pages
show them through signed URLs that last 10 minutes.

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Upload, signed URLs, delete | `src/lib/storage.ts` (`saveProofFile`, `proofFileUrls`, `deleteProofObjects`), the only code that touches the bucket. Objects are named `<owner user id>/<uuid>.webp` | Yes: `supabase.storage` | Rewrite those three functions for S3, R2 or a disk behind signed links (keep the path scheme). Callers don't change |
| The bucket | `supabase/migrations/20261117100000_create_submissions.sql` inserts a private bucket (5 MB, `image/webp` only) into `storage.buckets`, with no storage policies | Yes | Create a private bucket in the new provider; skip that insert on plain Postgres |
| Which file belongs to what | `proof_files` table (path, owner, the submission or statement it is attached to), written only by `register_proof_file()` (service role) and the submit and dispute functions | No: plain Postgres | Nothing to change; export the table with the data |
| Removing files that were never attached | `delete_orphan_proof_files()` deletes the rows after a day and returns the paths; the daily job (Scheduled jobs below) then deletes those objects with `deleteProofObjects`. A failed object delete is logged by count and answers 500; the row is already gone, so the leftover file has to be removed by hand | Partly | The storage half is `deleteProofObjects` |

**Export:** as above, for the `work-proof` bucket.

## Supabase Storage (campaign attachments)

A campaign's PDF brief and reference images live in the private `campaign-files`
bucket (5 MB, `application/pdf` and `image/jpeg`), under opaque paths with no user
id: `incoming/<file id>.pdf` while a PDF waits to be checked, then `<file id>.pdf`
or `<file id>.jpg`. The PDF is processed on our server (`src/lib/campaign-pdf.ts`,
using `@cantoo/pdf-lib`, a plain JavaScript library, not a provider) and images in
`src/lib/campaign-image.ts` (`sharp`).

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Signed upload URL (the browser PUTs the PDF with `XMLHttpRequest`, for upload progress, no SDK), download, upload, delete, 10-minute signed read URLs | `src/lib/storage.ts` (`campaignPdfUploadUrl`, `readCampaignUpload`, `saveCampaignFile`, `deleteCampaignObjects`, `campaignFileUrls`) | Yes: `supabase.storage` | Rewrite those functions for S3 or R2: a presigned PUT for the upload, a presigned GET for reading (keep the path scheme). Callers don't change |
| The bucket | `supabase/migrations/20261206100000_campaign_attachments.sql` inserts a private bucket into `storage.buckets`, with no storage policies | Yes | Create a private bucket in the new provider; skip that insert on plain Postgres |
| Which file belongs to what | `campaign_files` and `campaign_links` tables, written through SQL functions | No: plain Postgres | Export the tables with the data |
| Removing files never attached | The daily `review-deadlines` job deletes the stale rows and then their objects with `deleteCampaignObjects`; an admin's removal does the same for one file. A failed object delete is logged and leaves the file to be removed by hand | Partly | The storage half is `deleteCampaignObjects` |

**Export:** as above, for the `campaign-files` bucket.

## Vercel (hosting)

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Running the app | `next build` then `next start` (Node 22.18+) | No | Any Node host. For Docker, add `output: "standalone"` to `next.config.ts` and a small Dockerfile when the move happens |
| Production URL fallback | `src/lib/site.ts` reads `VERCEL_PROJECT_PRODUCTION_URL` | Optional | Set `NEXT_PUBLIC_APP_URL` and the fallback is never used |
| Client IP for rate limiting | `src/components/landing/waitlist-action.ts` reads `x-forwarded-for` | Behaviour, not code | Make sure the proxy in front sets/overwrites `x-forwarded-for` |
| Cached pages (`use cache`) | Footer year | No | Next's default in-memory cache works on one instance; multiple instances need a shared cache handler |
| Function region | Vercel project setting (Frankfurt, next to the database) | Setting only | Host the app near the database |
| Second domain (Creator Hub) | `pitchype.me` is added to the same Vercel project as a domain, with its DNS pointed at Vercel; `HUB_HOST=pitchype.me` and `NEXT_PUBLIC_HUB_URL=https://pitchype.me` in the project's environment. `next.config.ts` rewrites that host's paths into `src/app/hub/*` (`src/lib/hub-routing.ts`) | No: host-conditioned rewrites are plain Next.js | On any Node host or in Docker, point both domains at the same app and set the same two variables; the proxy in front must pass the original `Host` header. Hub pages are cached per handle (`use cache`), so several instances need a shared cache handler, as above |
| Request size | Vercel stops request bodies at 4.5MB, so the browser shrinks photos before upload; `next.config.ts` allows Server Actions up to 6MB for the 5MB photo limit | Behaviour, not code | On other hosts, make sure the proxy in front allows ~6MB bodies |

## Supabase Realtime (live chat and the notifications bell)

New messages and notifications reach people over Realtime. It only pushes a "something
changed" signal: the page then re-reads the thread through the server, so
nothing about what a person may see depends on Realtime.

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Subscribing to new messages | `src/app/(portal)/inbox/[id]/live-updates.tsx` with `src/lib/supabase/browser.ts` (publishable key, the person's session) | Yes | Any push channel (Server-Sent Events from a route handler, Pusher, Ably). The thread only needs an "insert happened" event to refresh |
| Subscribing to notifications | `src/app/(portal)/notification-bell.tsx` (same client; refreshes the shell on a new or re-opened notification) | Yes | The same push channel |
| What gets published | `supabase/migrations/*_create_chat.sql` and `*_create_notifications.sql` add `public.messages` and `public.notifications` to the `supabase_realtime` publication (guarded, so plain Postgres skips it) | Yes | Postgres `LISTEN/NOTIFY` or logical replication feeding the new channel |
| Who receives what | RLS on `messages` (participants only) and `notifications` (the person only) | No | Keep the policy; the new channel must check the same rule |
| Local stack | The `realtime` container must be running (`supabase start` without `-x realtime`) | Yes | — |

Without Realtime the chat still works: sending refreshes the sender's page, and
the other person sees new messages when they reload. The bell likewise
catches up on the next page load. The browser must call
`supabase.realtime.setAuth()` before subscribing, or it joins as anon and
RLS-protected tables are refused.

## Scheduled jobs

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Lapsing unpaid approvals (48 hours) | `src/app/api/cron/expire-engagements/route.ts`, a plain route handler protected by `CRON_SECRET`; it calls `expire_unpaid_engagements()` with the secret-key client | No | Call the URL daily from any scheduler (cron, `pg_cron` with `pg_net`, a GitHub Action) with `Authorization: Bearer $CRON_SECRET` |
| Money checks (daily): settle payouts stuck in `processing`, clear Hypes past their hold and abandon unpaid ones, then record a reconciliation run against Paystack's balance | `src/app/api/cron/money-checks/route.ts` and `src/lib/money-checks.ts`, protected by `CRON_SECRET`; it calls Paystack through `src/lib/paystack.ts` and the database through `src/lib/db/*` | No | Call the URL daily from any scheduler with `Authorization: Bearer $CRON_SECRET`. It answers 500 when any step failed, so alert on that |
| Review deadlines (daily): release submitted work the business didn't review within 7 days, send the 3-day and 1-day review reminders, remove proof files never attached (rows, then the objects in the `work-proof` bucket) | `src/app/api/cron/review-deadlines/route.ts` and `src/lib/review-deadlines.ts`, protected by `CRON_SECRET`; it calls the database through `src/lib/db/submissions.ts` and storage through `src/lib/storage.ts`. Safe to run twice or late | No | Call the URL daily from any scheduler with `Authorization: Bearer $CRON_SECRET`. It answers 500 when any step failed or any hire couldn't be released, so alert on that |
| Identity checks (daily): abandon sessions that never started, ask Dojah about sessions still open after 30 minutes and treat each answer like a webhook | `src/app/api/cron/identity-checks/route.ts` and `runIdentityChecks` in `src/lib/identity.ts`, protected by `CRON_SECRET`; it calls Dojah through `src/lib/dojah.ts` and the database through `src/lib/db/identity.ts`. Safe to run twice (a repeated answer is the same event key) | No | Call the URL daily from any scheduler with `Authorization: Bearer $CRON_SECRET`. It answers 500 when any step failed, so alert on that |
| Post figures (daily): read the views, likes, comments and shares of the TikTok and YouTube videos and Instagram posts submitted on running hires of connected creators | `src/app/api/cron/social-reads/route.ts` and `runSocialReads` in `src/lib/social-posts.ts`, protected by `CRON_SECRET`; it calls TikTok, Google and Meta through `src/lib/tiktok.ts`, `src/lib/youtube.ts` and `src/lib/instagram.ts` and the database through `src/lib/db/social-posts.ts` and `social.ts`. Each platform is read on its own. A submitted video or post it no longer gets back is recorded as not found. Safe to run twice (rows are appended and the latest counts); does nothing for a platform that isn't set up | No | Call the URL daily from any scheduler with `Authorization: Bearer $CRON_SECRET`. The answer counts hires read and failed per platform (`tiktok`, `youtube`, `instagram`), a total `failed`, `youtubeQuotaStopped` and `instagramQuotaStopped`. It answers 500 only when `failed` is above zero: a hire threw, a platform didn't answer usefully for one (an outage, a rate limit, an unexpected reply, or refusing even a refreshed token), a stored token couldn't be opened, or a refreshed one couldn't be saved, so alert on that. A spent YouTube quota or Instagram rate limit is **not** a failure: `youtubeQuotaStopped` or `instagramQuotaStopped` is true, that platform alone is skipped for the rest of that run, and it is tried again at the next run. A hire skipped for any other reason (no working connection, no `video.list`, over) is not a failure |
| The schedule | `vercel.json` (`crons`): `expire-engagements` at 03:00 UTC, `review-deadlines` at 03:15 UTC, `settle-clicks` at 03:20 UTC, `money-checks` at 03:30 UTC, `send-emails` at 03:45 UTC, `identity-checks` at 03:50 UTC, `social-reads` at 04:00 UTC | Yes: Vercel Cron | Any of the schedulers above |
| Sending due notification emails (Stage 8): chat emails once their 6 hours pass (and the thread is still unread), and retries of failed sends | `src/app/api/cron/send-emails/route.ts` and `src/lib/send-emails.ts`, protected by `CRON_SECRET`. Actions, webhooks and the other daily jobs call the same `sendDueEmails()`, so this route is only a backstop. It answers 500 when any send failed | No | Call the URL every minute from any scheduler with `Authorization: Bearer $CRON_SECRET` |
| The per-minute backstop | `supabase/migrations/20261118100100_email_schedule.sql`: a `pg_cron` job `send-notification-emails` runs `public.call_send_emails_route()`, which asks `pg_net` (`net.http_get`) to call the route. The site URL and the bearer secret are read from Supabase Vault (`app_url`, `cron_secret`) at run time. The function does nothing until both entries exist, and the migration skips the schedule where `pg_cron` or `pg_net` isn't available | Yes: `pg_cron`, `pg_net` and Vault are Supabase extensions | Drop the job and the function, and have any scheduler (cron, a GitHub Action, a hosted cron) call the route every minute with the bearer secret. Without it emails still send; only the chat delay and retries wait for the daily Vercel call. Keep the `net` schema out of the exposed API schemas (`api.schemas` in `supabase/config.toml`, and the hosted project's API settings), because `pg_net` queues request headers, including the bearer secret, in `net.http_request_queue` until its worker sends them |

All the routes share one rule (`src/app/api/cron/authorised.ts`): with no `CRON_SECRET`
set, nothing is authorised, so set it in every environment that should run them.

## Build-time only

- **Google Fonts** via `next/font`: downloaded at build time and served from
  our own domain. The build needs internet access; visitors never contact Google.

## Dojah (identity checks: NIN + selfie, CAC lookup, sanctions/PEP screening)

**Not in use while identity checks are switched off** (the MVP default since 2026-11-25; `identity_settings`, migration `20261129100000`). While off, nothing calls Dojah and the Dojah variables may be left empty; the admin switch on `/admin/identity` refuses to turn checks on until they are set.

Added 2026-11-23 (design: `docs/superpowers/specs/2026-11-22-identity-verification-design.md`). Dojah is a **data processor**: see "What Dojah receives" below. Nothing has run against Dojah's sandbox yet; each assumption is listed in `docs/TODO.md` §14.

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Every server call to Dojah: `GET /api/v1/kyc/cac/advance` (company and directors), `GET /api/v1/kyc/verification?reference_id=` (the webhook's backstop), `POST /api/v2/aml/screening` (PEP and sanctions, individual or organization); the webhook signature check; the keys the widget needs | `src/lib/dojah.ts`, the only file that calls Dojah. Plain `fetch`, 15 second timeout, no retries. Auth is `Authorization: <secret key>` **with no `Bearer`** plus `AppId`. `DojahError` never carries a key or a run of 9 or more digits | Yes | Rewrite this file for the new provider, keeping the function names and results |
| NIN and selfie | Dojah's hosted widget (EasyOnboard): `https://widget.dojah.io/widget.js`, loaded only on the identity pages through `next/script` (`src/components/identity/dojah-widget.tsx`), no npm package. The person types the number inside Dojah's widget; it reaches our server only in the signed webhook, where it is fingerprinted and dropped. **There is no CSP today** (`next.config.ts` sets no headers); if one is added it must allow `widget.dojah.io` and `identity.dojah.io` (script, frame, connect), and a `Permissions-Policy` that delegates `camera` and `geolocation` to `identity.dojah.io` (Dojah's docs: needed for the camera in an iframe on Android) | Yes | A provider with a hosted liveness flow and a signed result event; adapt `decideIdentityResult` |
| The webhook | `src/app/api/webhooks/dojah/route.ts` (thin adapter) and `handleDojahWebhook` / `applyIdentityEvent` in `src/lib/identity.ts`. Subscribe the `kyc_widget` service. `x-dojah-signature` = hex HMAC-SHA256 of the raw body with the subscription's **webhook secret** (not the API secret key), checked in constant time before parsing; 401 if wrong. Only `pit_id_<32 hex>` references are ours; 200 stops retries, 5xx makes Dojah retry. Dojah's IP (135.119.89.106) is not relied on | Yes: event shape, signature | A new adapter feeding `decideIdentityResult` |
| The decision | `decideIdentityResult()` (pure): verified only if the session is Completed, the overall status is true, the government-data and selfie steps passed, the ID type fits and the name matches; the step keys are read in one helper (`stepPassed`), marked "verify in sandbox" | No | Keep; change the step lookups |
| Environment variables (server-only; `DOJAH_PUBLIC_KEY` is passed to the widget as a prop, not a `NEXT_PUBLIC_` variable) | `DOJAH_BASE_URL` (`https://sandbox.dojah.io` or `https://api.dojah.io`), `DOJAH_APP_ID`, `DOJAH_SECRET_KEY`, `DOJAH_PUBLIC_KEY`, `DOJAH_WEBHOOK_SECRET`, `DOJAH_WIDGET_ID_NIN`, `IDENTITY_FINGERPRINT_KEY` (`openssl rand -base64 32`; keep a copy) | Yes | The new provider's credentials |
| Dashboard setup (once per environment) | Complete compliance; get sandbox and live keys; build one EasyOnboard flow (NIN + liveness selfie) **without Dojah's AML step** (we screen separately, once per person), theme them, publish and note the widget ids; subscribe `https://<domain>/api/webhooks/dojah` to `kyc_widget` and copy the webhook secret; fund the wallet (calls answer 402 when it is empty) | Yes | Equivalent settings elsewhere |

**What Dojah receives (processor):** the person's legal name, NIN, a live selfie and the government record it fetches (widget flows); the company name, type and RC/BN number (CAC lookup); a name and date of birth, or a company name (screening). **What we keep:** the result, the legal name on record, the last 3 digits, the date of birth, a fingerprint, the company details and a trimmed copy of Dojah's answer (no number, name, date of birth, image or link). Never a selfie, an ID image or a full number (CLAUDE.md §7). Data-processing terms and the transfer assessment are an owner task (`docs/TODO.md` §14).

**How to replace Dojah:** rewrite `src/lib/dojah.ts`, the widget component, the webhook adapter and the step lookups in `decideIdentityResult`; the gates, the statuses, the fingerprints, screening records and the admin page do not know Dojah exists.

## Paystack (payments and payouts)

One provider, no abstraction over it (CLAUDE.md §2). Amounts are integer kobo
everywhere, which is also what Paystack uses, so nothing is converted.

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Every call to Paystack: start a transaction, verify a transaction, list banks, resolve an account name, create a transfer recipient, send and verify a transfer, read the balance, fetch a dispute (Hype chargebacks); and the webhook signature check | `src/lib/paystack.ts`, the only file that calls Paystack. Plain `fetch`, 15 second timeout, no retries; errors never carry the key or a full account number | Yes | Rewrite this file for the new provider, keeping the function names and results. Callers don't change |
| The webhook | `src/app/api/webhooks/paystack/route.ts` (a thin adapter) and `handlePaystackWebhook` in `src/lib/payments.ts`, which checks the signature on the raw body, reads only the event name and reference, then verifies with Paystack | Yes: Paystack's event names, signature header (`x-paystack-signature`, HMAC SHA-512) and payload | Write a new adapter that maps the provider's events onto `confirmCardPayment`, `confirmTransfer`, `confirmHype` (fan payments, `pit_hy_` references) and `confirmHypeDispute` (chargebacks). The rules after that (idempotency, retries) don't change |
| The payment callback | `src/app/(portal)/(business)/business/engagements/[id]/pay/return/page.tsx`: the page Paystack's hosted checkout sends the business back to. It verifies the payment with Paystack server-side (`confirmCardPayment`) before showing a result. Hypes have their own, `src/app/hub/hype/return/page.tsx` on the hub domain (`confirmHype`) | Yes: `callback_url` and hosted checkout | Point the new provider's return URL at it; keep the server-side verification |
| Payouts | Paystack Transfer API through `initiateTransfer`, `verifyTransfer`, `createTransferRecipient`, called from the admin approval (`src/app/(portal)/(admin)/admin/money/actions.ts`), the webhook and the daily money check | Yes | A provider with bank transfers and a way to look a transfer up by our reference |
| References we send | `pit_<32 hex>` for a card payment (made by `start_payment()`) and `pit_po_<32 hex>` for a payout (made by `approve_payout()`); the webhook accepts only these shapes | Format only | Keep the formats, or change the two constraints and the two patterns together |
| Environment variable | `PAYSTACK_SECRET_KEY` (server-only, never a `NEXT_PUBLIC_` name). Test and live modes use different keys. Checkout is Paystack's hosted page, so no public key is used | Yes | The new provider's server credential |
| Dashboard setup (once per environment) | Settings, API Keys and Webhooks: set the webhook URL to `https://<your domain>/api/webhooks/paystack` and receive `charge.success`, `transfer.success`, `transfer.failed`, `transfer.reversed` and, for Hype chargebacks, `charge.dispute.create`, `charge.dispute.remind` and `charge.dispute.resolve` (their payloads are still to be confirmed in test mode, `docs/TODO.md` §20). Test and live modes each have their own URL and key. For payouts to work live, OTP confirmation for transfers must be switched off in the dashboard, or transfers wait for a code nobody will enter | Yes | Equivalent webhook and transfer settings elsewhere |
| What the database depends on | The money functions in `supabase/migrations/20261113*.sql` are plain Postgres (plpgsql, `security definer`, `search_path = ''`) and never call Paystack: the server gives them verified numbers. The only Supabase-specific part is the grants, which name `anon`, `authenticated` and `service_role` (the roles the API uses, as in the Supabase Postgres section) | Partly | Grant the same functions to the app's own roles. Functions that check `current_user_id()` themselves are for signed-in people; the rest are for the server only. Never grant the server-only ones to a role the browser can reach |
| Money settings that are data | `fee_config` (fees, minimum payout, transfer fee tiers, stamp duty, Hype amounts, fee, hold and early-release rate, and Paystack's rate for one test) | No | Add a version; rows are never edited |

**How to replace Paystack:** change `src/lib/paystack.ts`, the webhook
adapter and, if the new provider has different reference rules, the two
reference formats above. The ledger, escrow, settlement, payout and
reconciliation rules do not know Paystack exists, except that the ledger's
cash account is called `paystack` and the Paystack fee account
`paystack_fees`; rename those two with a migration if you want the names to
match.

The transfer fee tiers and stamp duty in `fee_config` and `src/lib/fees.ts`
were taken from Paystack's support article on transfers on 2026-11-13. Check
them again against the live rates before launch.

## Resend (transactional email)

Auth emails also go through Resend, but as SMTP configured in Supabase (see
Supabase Auth above). This section covers the notification emails the app
sends itself (Stage 8). One provider, no abstraction over it (CLAUDE.md §2).

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Sending one email | `src/lib/resend.ts` (`sendEmail`), the only file that calls Resend. Plain `fetch` to `POST https://api.resend.com/emails`, 15 second timeout, no retries; the `Idempotency-Key` header is the message's `idempotencyKey`; errors (`ResendError`, with the HTTP status or 0) never carry the API key or an email address | Yes | Rewrite this file for the new provider (or SMTP), keeping `sendEmail(message)` and the `ResendError` it throws. Callers don't change |
| Retrying | The email queue over the `notifications` table, not this file: a thrown `ResendError` leaves the row to be tried again | No | Nothing to change |
| Environment variables | `RESEND_API_KEY` (server-only, never a `NEXT_PUBLIC_` name) and `FROM_EMAIL` (the sender, e.g. `Pitchype <hello@yourdomain>`, on a domain verified in Resend) | Yes | The new provider's credential and a verified sender |
| Dashboard setup (once per environment) | Verify the sending domain (SPF and DKIM) and create an API key limited to sending | Yes | The same domain checks at the new provider |

## TikTok (connected accounts)

Added 2026-12-11 (design: `docs/superpowers/specs/2026-12-11-social-connect-design.md`). Optional for creators; without the three variables below, connecting isn't offered and the daily job does nothing. One provider, no abstraction over it (CLAUDE.md §2). **Nothing has run against TikTok yet** (`docs/TODO.md` §18).

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Every call to TikTok: the sign-in address, code exchange and refresh (`/v2/oauth/token/`), revoke, the account (`/v2/user/info/`), the newest videos (`/v2/video/list/`) and videos by ID (`/v2/video/query/`) | `src/lib/tiktok.ts`, the only file that calls TikTok. Plain `fetch`, 15 second timeout, no retries; errors are fixed text and never carry a token, a key or anything TikTok sent | Yes | Rewrite this file for another source, keeping the function names and results |
| The sign-in | `src/app/api/connect/tiktok/start` and `callback` (thin adapters), `src/lib/connect-tiktok.ts`; PKCE with a **hex** SHA-256 challenge | Yes | The new provider's OAuth flow |
| Reading links | `src/lib/social-links.ts` takes the video ID from `tiktok.com/@…/video/<id>`; short links aren't resolved | Yes | The new platform's link shapes |
| Stored tokens | Sealed by `src/lib/social-crypto.ts` (`node:crypto`, AES-256-GCM) into `social_connections`; only `src/lib/db/social.ts` handles them | No: plain Postgres and Node. The table allows `platform` `tiktok`, `youtube` and `instagram` only | Another platform needs the check constraint widened and its own design |
| Environment variables (server-only, never a `NEXT_PUBLIC_` name) | `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, and `SOCIAL_TOKEN_KEY` (ours: `openssl rand -base64 32`, one per environment; keep a copy. If it is lost or changed, stored tokens can't be opened and each creator has to disconnect and connect again) | The first two | The new provider's credentials; `SOCIAL_TOKEN_KEY` stays |
| Dashboard setup (once per environment) | Create the app with Login Kit and four scopes: `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list`. Register the redirect URI `https://<NEXT_PUBLIC_APP_URL host>/api/connect/tiktok/callback` exactly (https only, so the sign-in can't be tried on localhost). Submit for app review with all four scopes. The privacy policy and a data-deletion page must cover connected accounts | Yes | Equivalent settings elsewhere |
| Other hosts | The state cookie is set on the host where the sign-in starts, so any other domain serving the app (such as `www`) must redirect to `NEXT_PUBLIC_APP_URL`'s | No | Keep the redirect at the proxy or host |

**What we read and keep:** the account's TikTok ID and username, the scopes granted and the sealed tokens; for audience checks, the follower count and the newest public videos (up to 20, submitted or not), keeping only the view counts of up to 10 from the last 90 days; for a hire's submitted videos, their ID, link, views, likes, comments and shares, and later whether one was no longer there. No captions or thumbnails. Disconnecting deletes the tokens and keeps the figures already read.

**How to replace TikTok:** rewrite `src/lib/tiktok.ts`, the two routes and the link parser. Audience cut-offs and flags don't know where a check came from; the platform name is also in the two tables' functions and constraints, the results rules (`src/lib/campaign-results.ts`) and the screens' words.

## YouTube (connected accounts)

Added 2026-12-12 (design: `docs/superpowers/specs/2026-12-12-youtube-connect-design.md`). Optional for creators; without `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` and `SOCIAL_TOKEN_KEY`, connecting YouTube isn't offered and the daily job skips YouTube. It shares TikTok's token store, figure tables and verification rule; there is no abstraction over the two (CLAUDE.md §2). **Nothing has run against Google yet** (`docs/TODO.md` §18).

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Every call to Google for YouTube: the sign-in address (`accounts.google.com/o/oauth2/v2/auth`), code exchange and refresh (`oauth2.googleapis.com/token`), revoke (`oauth2.googleapis.com/revoke`), the channel (`channels.list`), the newest uploads (`playlistItems.list`) and videos by ID (`videos.list`) | `src/lib/youtube.ts`, the only file that calls Google. Plain `fetch`, 15 second timeout, no retries; errors are fixed text and never carry a token, a secret or anything Google sent. A spent daily quota (a 403 `quotaExceeded` or `dailyLimitExceeded`) is its own error code, distinct from a refused token | Yes | Rewrite this file for another source, keeping the function names and results |
| The sign-in | `src/app/api/connect/youtube/start` and `callback` (thin adapters), `src/lib/connect-youtube.ts`; PKCE with a **base64url** SHA-256 challenge (TikTok's is hex), `access_type=offline` and `prompt=consent` so a refresh token is issued; the cookie is `pit_youtube_connect`. The one scope is `https://www.googleapis.com/auth/youtube.readonly` | Yes | The new provider's OAuth flow |
| Refresh | `src/lib/social-tokens.ts` (shared with TikTok) calls `refreshTokens` in `youtube.ts`. Google doesn't rotate refresh tokens and usually returns none on a refresh, so the stored one is kept; if Google sends a new one it replaces it. Only a refused grant (`invalid_grant`) marks `needs_reconnect`; an outage, a rate limit or a spent quota marks nothing | Partly | Keep the function shape; the shared layer doesn't know either provider |
| Reading links | `src/lib/social-links.ts` takes the video ID from `youtube.com/watch?v=`, `/shorts/`, `m.youtube.com` and `youtu.be/`; the ID alone says nothing about ownership, so a video counts only when its `snippet.channelId` equals the connection's channel id | Yes | The new platform's link shapes |
| Stored tokens | As for TikTok: sealed by `src/lib/social-crypto.ts` into `social_connections`; only `src/lib/db/social.ts` handles them | No | None |
| Environment variables (server-only, never a `NEXT_PUBLIC_` name) | `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, and the shared `SOCIAL_TOKEN_KEY` (see TikTok) | The first two | The new provider's credentials; `SOCIAL_TOKEN_KEY` stays |
| Dashboard setup (once per environment) | In Google Cloud: a project with the YouTube Data API v3 enabled, an OAuth client of type web application, and the redirect URI `https://<NEXT_PUBLIC_APP_URL host>/api/connect/youtube/callback` registered exactly. The app must pass Google's OAuth verification (expected; to confirm) and be published out of Testing (in Testing, refresh tokens last about 7 days (expected; to confirm)). The privacy notice must cover connected accounts | Yes | Equivalent settings elsewhere |
| Other hosts | As for TikTok: the state cookie is set on the host where the sign-in starts, so any other domain serving the app must redirect to `NEXT_PUBLIC_APP_URL`'s | No | Keep the redirect at the proxy or host |

**What we read and keep:** the channel's id, handle and subscriber count (when the channel shows it), the scope granted and the sealed tokens; for audience checks, the channel's newest uploads (up to 50) and, for those from the last 90 days, each video's views, length and shape (its encoded width and height, which Google gives only to the video's owner), keeping only the view counts of the 10 newest long videos; for a hire's submitted videos, their ID, link, views, likes and comments (never a share count: YouTube has none; a count a channel hides is stored as null, not zero), and later whether one was no longer there. No titles, descriptions, comments' text or thumbnails kept, and no demographics or analytics reports. Disconnecting deletes the tokens and keeps the figures already read; a creator can also remove our access at myaccount.google.com/permissions.

**How to replace YouTube:** rewrite `src/lib/youtube.ts`, the two routes and the link parser. The shared pieces (token layer, figure tables, verification, results rules) are keyed by platform name, as for TikTok.

## Instagram (connected accounts)

Added 2026-12-13 (design: `docs/superpowers/specs/2026-12-13-instagram-connect-design.md`). Optional for creators; without `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET` and `SOCIAL_TOKEN_KEY`, connecting Instagram isn't offered and the daily job skips Instagram. It shares TikTok's token store, figure tables and verification rule; there is no abstraction over the platforms (CLAUDE.md §2). **Nothing has run against Meta yet, and the endpoints, fields and error codes below come from Meta's docs read on 2026-12-13** (`src/lib/instagram.ts` lists what is not confirmed; `docs/TODO.md` §18 has the owner checks).

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Every call to Meta for Instagram: the sign-in address (`instagram.com/oauth/authorize`), the short-lived token (`api.instagram.com/oauth/access_token`), the long-lived token and its refresh (`graph.instagram.com/access_token` and `/refresh_access_token`), the account (`/me`), the newest posts (`/me/media`) and a post's insights (`/<media id>/insights`). Instagram API with Instagram Login: host `graph.instagram.com`, no Facebook Page | `src/lib/instagram.ts`, the only file that calls Meta. Plain `fetch`, 15 second timeout, no retries; errors are fixed text and never carry a token, a secret or anything Meta sent. The Graph error codes it maps (190 refused; 4, 17, 32, 613 and HTTP 429 rate limited; 10 and 200 to 299 permission) are expected; to confirm | Yes | Rewrite this file for another source, keeping the function names and results |
| The sign-in | `src/app/api/connect/instagram/start` and `callback` (thin adapters), `src/lib/connect-instagram.ts`; no PKCE; the cookie is `pit_instagram_connect`. Scopes `instagram_business_basic` and `instagram_business_manage_insights`, read-only. Only a Business or Creator account connects (`account_type`; its spelling is expected, to confirm) | Yes | The new provider's OAuth flow |
| Refresh | `src/lib/social-tokens.ts` (shared) calls `refreshLongLived` in `instagram.ts`. There is no refresh token: the long-lived token (about 60 days, a stored expiry is clamped to 60) is refreshed with itself, only while unexpired and at least 24 hours old, so Pitchype refreshes with a 7-day lead (the other platforms: 5 minutes). A refused refresh marks `needs_reconnect` (`refresh_refused`); a token that expired unused does too (`refresh_expired`); an outage or rate limit marks nothing and an unexpired stored token is used for that read. **A connection nobody reads for 60 days expires and the creator reconnects; there is no sweep for idle connections** | Partly | Keep the function shape; the shared layer doesn't know the provider |
| Reading links | `src/lib/social-links.ts` takes the shortcode from `https://instagram.com` or `www.instagram.com` links with `/reel/`, `/p/` or `/tv/` (the host is checked first). The shortcode alone says nothing about ownership, so a post counts only when it is in the connected account's own newest 50 posts (`src/lib/social-posts.ts`) | Yes | The new platform's link shapes |
| Stored tokens | As for TikTok: sealed by `src/lib/social-crypto.ts` into `social_connections`; only `src/lib/db/social.ts` handles them. No revoke call was found, so disconnecting deletes the stored token and does not tell Meta | No | As for TikTok |
| Environment variables (server-only, never a `NEXT_PUBLIC_` name) | `INSTAGRAM_CLIENT_ID`, `INSTAGRAM_CLIENT_SECRET`, and the shared `SOCIAL_TOKEN_KEY` (see TikTok) | The first two | The new provider's credentials; `SOCIAL_TOKEN_KEY` stays |
| Dashboard setup (once per environment) | In Meta for Developers: an app with the Instagram product (Instagram API with Instagram Login), the redirect URI `https://<NEXT_PUBLIC_APP_URL host>/api/connect/instagram/callback` registered exactly, and the two permissions. Until the app passes App Review (and, for others than the app's own testers, Business Verification), only people added as app testers can connect (expected; to confirm). The privacy notice must cover connected accounts | Yes | Equivalent settings elsewhere |
| Other hosts | As for TikTok: the state cookie is set on the host where the sign-in starts, so any other domain serving the app must redirect to `NEXT_PUBLIC_APP_URL`'s | No | Keep the redirect at the proxy or host |

**What we read and keep:** the account's id, username, account type (not stored) and follower count (when Instagram shares it), the scopes granted and the sealed token; for audience checks, the newest 25 posts and, for the 10 newest Reels from the last 90 days, each Reel's views (only the view counts are kept); for a hire's submitted links, the newest 50 posts and, for the posts the links name, their shortcode, link, views, likes, comments and shares (a count Instagram doesn't give is stored as null, not zero), and later whether one was no longer there. No captions, thumbnails, comments' text, stories or demographics kept. Disconnecting deletes the token and keeps the figures already read; a creator can also remove our access in their Instagram settings.

**How to replace Instagram:** rewrite `src/lib/instagram.ts`, the two routes and the link parser. The shared pieces (token layer, figure tables, verification, results rules) are keyed by platform name, as for TikTok and YouTube.

## PostHog (error reporting)

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Reporting server errors: thrown errors (Next.js calls `onRequestError` for every request error) and the money-checks job's failed steps | `src/lib/observability.ts` (`reportServerError`), the only file that calls PostHog; hooked in `src/instrumentation.ts` and `src/app/api/cron/money-checks/route.ts`. Plain `fetch` to `POST <host>/capture/` with one `$exception` event, 5 second timeout, no retries; never throws | Yes | Rewrite `reportServerError` for the new service, keeping its signature. Callers don't change |
| What is sent | Error name, message and stack, scrubbed of email addresses, numbers of nine or more digits and the server secrets. `distinct_id` is the fixed string `server`, and `$process_person_profile` is off: no person profiles, no session replay, no autocapture (none of those are enabled in the client) | Yes | Keep the same limits when replacing it |
| Environment variables | `POSTHOG_PROJECT_API_KEY` (the `phc_` project key; unset means nothing is sent) and `POSTHOG_HOST` (defaults to `https://us.i.posthog.com`; use `https://eu.i.posthog.com` for the EU cloud) | Yes | The new service's key and host |
| Dashboard setup (once per environment) | Create the project, copy the project key, and choose the region when creating it (it can't be moved later) | Yes | The same at the new provider |

## Google Tag Manager and Google Analytics (visitor statistics)

| What | Where | Provider-specific? | To replace |
|---|---|---|---|
| Loading the tag | `src/components/analytics/analytics.tsx` (`Analytics`), the only file that loads Google's script; rendered by `src/app/(marketing)/layout.tsx`, so it runs on the public pages only, never on sign-in, sign-up, onboarding or the portal. Loads `gtm.js` with `next/script` only after the visitor clicks Allow; the choice is kept in `localStorage` (`pitchype-analytics`). Leaving the public pages with GTM loaded reloads the page so it stops | Yes | Swap the two `Script` tags for the new service's snippet; the consent banner and its rules stay |
| Changing the choice | "Cookie choices" in the footer (`CookieChoicesButton`) reopens the banner; turning it off reloads the page without GTM | No | Nothing |
| Environment variables | `NEXT_PUBLIC_GTM_ID` (`GTM-…`; unset means no script and no banner). Production only | Yes | The new service's id |
| Dashboard setup (once) | In GTM: a Google tag (GA4 measurement id) firing on all pages. GA4's enhanced measurement counts page changes from browser history, which is how pages reached by client-side navigation are counted. Keep Google signals and ads personalisation off: the privacy notice says we don't use details for advertising | Yes | The same at the new provider |
| Privacy wording | `src/app/(marketing)/privacy/page.tsx` ("What we collect", "Who handles it") | No | Update the wording |
