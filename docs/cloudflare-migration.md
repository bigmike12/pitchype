# Cloudflare migration: audit and plan

Status: **Phase One (audit) and the plan. Nothing in production has been changed**: no DNS,
no nameservers, no bucket. Since 2026-12-22 the storage seam and the R2 driver are
written on branch `media-uploads` but off by default (`STORAGE_PROVIDER=supabase`);
see `docs/TODO.md` §26. Written 2026-12-22 from the repository and
from public DNS lookups; no Cloudflare, Vercel, Supabase-dashboard or registrar
access was used. Things only a dashboard can show are marked **[verify]**.

Goal: Cloudflare for DNS, CDN, WAF/DDoS and R2 media; Vercel stays the host,
Supabase stays the database, auth and source of truth (CLAUDE.md §2, §2a).

---

## 1. Audit findings

### 1.1 DNS today (public lookups, 2026-12-22)

Both domains use **Hostinger's parking nameservers** (`*.dns-parking.com`; the
SOA names `dns.hostinger.com`, so the registrar is probably Hostinger **[verify]**).
No DNSSEC (no DS or DNSKEY), no CAA.

**pitchype.com**

| Name | Type | Value | Purpose |
|---|---|---|---|
| `@` | A | `216.198.79.1` | Vercel |
| `www` | CNAME | `c6ee414a76b4e876.vercel-dns-017.com` | Vercel |
| `@` | MX | `10 mx.zoho.com`, `20 mx2.zoho.com`, `50 mx3.zoho.com` | **Zoho Mail** (the team inbox; `CONTACT_EMAIL`) |
| `@` | TXT | `v=spf1 include:zoho.com include:amazonses.com ~all` | SPF (Zoho + Amazon SES) |
| `@` | TXT | `zoho-verification=zb69953964.zmverify.zoho.com` | Zoho domain proof |
| `@` | TXT | `google-site-verification=Xwoy3t…` | Google Search Console |
| `zmail._domainkey` | TXT | `v=DKIM1; k=rsa; p=…` | Zoho DKIM |
| `resend._domainkey` | TXT | `p=MIGfMA0G…` | Resend DKIM |
| `send` | CNAME | `send.forge.rmta.net` | **Not what Resend's docs show** (they show SES `feedback-smtp…` records). Its target also answers MX `feedback.forge.rmta.net` and SPF `_spf.forge.rmta.net`. Looks like Resend's return-path records but **[verify in Resend → Domains]** before touching |
| `_dmarc` | TXT | `v=DMARC1; p=none;` | DMARC, monitor only |
| `rsend` | CNAME | `rsend-euw1.forge.rmta.net` | Resend-style return path in eu-west-1 (found in Hostinger's zone export 2026-12-22; **[verify in Resend]**) |
| `notificationapi` | MX `10` | `feedback-smtp.us-east-1.amazonses.com` | **NotificationAPI** (SES). Nothing in the code uses it (CLAUDE.md §3 says Resend only), so probably left from an earlier trial. **Copy it for the move; decide whether to delete it afterwards, never during** |
| `notificationapi` | TXT | `v=spf1 include:amazonses.com ~all` | same |
| `notificationapi._domainkey` | TXT | `p=MIGfMA0G…` | same (DKIM) |

**pitchype.me**: `@` A `216.198.79.1`; `www` CNAME the same Vercel name; MX `0 .`
(null MX: no mail); SPF `v=spf1 -all`; DMARC `p=reject`; a Google verification TXT.

**Found from Hostinger's own zone (2026-12-22):** 16 records, 5 of which my lookups missed (`rsend`, the three `notificationapi` ones, listed above; `send` I had). Cloudflare's scan found only 11 and set the site records to Proxied, so both must be fixed before any nameserver change.

**What a lookup cannot see:** subdomains nobody guessed, records with unusual
names, Supabase or Dojah verification records, and anything in Hostinger's zone
that is not published. I probed about 25 common names; the list above is what
exists, **not proof it is complete**. The only complete source is Hostinger's
zone editor/export, and Cloudflare's own import scan (a hint, not a guarantee).
Vercel's DNS panel does not hold these records (the nameservers are not Vercel's).

Supabase's API and Storage are at `byhbrzwhlvfhsrzkzgfx.supabase.co`, not under
our domains, so **no DNS record points at Supabase** and moving DNS cannot break
Supabase traffic. Supabase Auth redirects/site URL are dashboard settings keyed
to `https://pitchype.com`; they only break if the public hostname changes (it
will not).

### 1.2 Storage today

Three Supabase buckets, **all server-written with the secret key, no storage
policies** (so every access decision is in app code, not in storage RLS):

| Bucket | Public | Limits (bucket-enforced today) | Key scheme | Reached through |
|---|---|---|---|---|
| `profile-photos` | yes | 1 MB, `image/webp` | `<media_key>/<version>.webp`, `cover-<v>`, `sample-<id>-<v>`, `hub-bg-<v>`, `link-<id>-<v>` | `profilePhotoUrl`, `coverUrl`, `sampleUrl`, `hubBackgroundUrl`, `linkThumbnailUrl` (URL **computed** from media key + version) |
| `work-proof` | no | 5 MB, `image/webp` | `<owner user id>/<uuid>.webp` | `saveProofFile`, `proofFileUrls` (10-min signed), `deleteProofObjects` |
| `campaign-files` | no | 5 MB, `application/pdf`, `image/jpeg` | `incoming/<id>.pdf` → `<id>.pdf` / `<id>.jpg` | `campaignPdfUploadUrl` (signed PUT from the browser), `readCampaignUpload`, `saveCampaignFile`, `campaignFileUrls` (10-min signed, view + download), `deleteCampaignObjects` |

Everything goes through **one file, `src/lib/storage.ts`** (378 lines); the only
other code touching storage is `scripts/move-photos-to-media-keys.mjs`. The
call sites (`lib/db/*`, `my-page/actions.ts`, `profile/actions.ts`,
`attachment-actions.ts`, `review-deadlines.ts`, `link-thumbnails.ts`) all go
through it. This is already the seam CLAUDE.md §2a asked for.

What matters for the migration:

1. **Public URLs are computed, never stored.** Database rows hold a media key and
   a version, not a URL. Moving public media is therefore *a base-URL change plus
   a file copy*, with **no database rewrite**. Likewise `proof_files.path` and
   `campaign_files.path` hold bucket-relative paths that can be kept unchanged.
2. **Filenames are versioned** (a new version is a new key), so public images are
   immutable and need no cache purge.
3. **Images are processed on our server** (`sharp`: strip metadata, re-encode to
   WebP/JPEG, size caps) before storage; PDFs are cleaned by `@cantoo/pdf-lib`.
   Only the PDF is uploaded browser-to-storage today (signed PUT with progress).
4. **Bucket-level MIME and size limits disappear on R2.** R2 has no
   `allowed_mime_types` or `file_size_limit`. Today they are defence in depth
   behind the server checks; after the move the server checks are the only layer.
5. **Not present today, so not migrated:** business logos or profile pictures,
   campaign banners, creator portfolio **videos**, submission videos. UGC
   delivery is links only ("no video is stored", CLAUDE.md §5). Adding video is a
   new feature, not a migration (see decision D4).
6. `next/image` is used with `unoptimized` on every remote picture and there is
   no `images.remotePatterns`, so Next's image optimiser is not involved. A new
   media host needs **no `next.config.ts` change** for these. The two `<img>`
   uses (campaign attachments, proof list) and the OG-image routes fetch the
   URL directly. There is **no CSP `img-src`**, so a new host is not blocked.
   (If a CSP is added later, `img-src` needs the media host.)
7. The landing page's `Link: rel=preload` response header already embeds
   Supabase image URLs (seen live), so it moves with the base-URL change
   automatically.

### 1.3 Caching and Next.js behaviour

- `cacheComponents` and `use cache` per Hub handle (`hub:<handle>`), revalidated
  on save. Vercel serves HTML with `cache-control: public, max-age=0,
  must-revalidate`, `vary: rsc, next-router-state-tree, …`.
- `_next/static/immutable/*` is already content-hashed and long-cached.
- **Cloudflare's default (no cache rules) does not cache HTML**, only static
  file extensions, and it respects origin `Cache-Control`. So the safe default is
  *no custom cache rules for the site at all*. A "Cache Everything" rule would be
  dangerous here: `Vary: rsc` is ignored by Cloudflare's cache key and could
  serve an RSC payload as a page, or one user's page to another.
- Must never be cached publicly: everything under `/home /account /profile
  /applications /inbox /admin /business /campaigns /jobs /wallet /feedback
  /my-page /hypes /ratings /notifications /onboarding /reset-password`, `/auth/*`,
  `/api/*` (webhooks, cron, connect, hub beacon), `/r/*` (click redirects),
  Hub `/l/*`, all Server Actions (POST) and the CSV exports.

### 1.4 Security headers and middleware

`src/proxy.ts` refreshes the Supabase session on listed paths and skips the Hub
host. `securityHeaderRules()` sets frame-ancestors none, nosniff, referrer
policy and HSTS (host only, no `includeSubDomains`, no preload). Cloudflare does
not remove any of these. Two things to watch: do **not** enable Cloudflare's own
HSTS (it would add `includeSubDomains`/preload decisions for the whole zone),
and keep `Strict-Transport-Security` coming from the app.

### 1.5 Findings that block proxying the site through Cloudflare

These are why the plan keeps the site **DNS-only first** (as you asked).

| # | Issue | Why it matters here | Mitigation |
|---|---|---|---|
| P1 | **Visitor IP.** `clientIp()`, `/r/[code]` and `hashNetwork()` read the first `x-forwarded-for`. Behind Cloudflare, Vercel sees Cloudflare's edge IP, so every visitor in a region looks like one address. | Breaks **rate limits** (login, signup, contact, handle check, hub views, reports) *and* **pay-per-click fraud controls** (the 5-per-network-per-24h limit and the visitor hash). That last one is money: wrongly blocked clicks cost creators, merged visitors undercount. | Read `CF-Connecting-IP`, **only when the request is proven to come from Cloudflare**. Otherwise anyone hitting the Vercel origin directly can forge it and bypass every limit and the click cap. See §2.4 |
| P2 | **Origin is still reachable directly** (`*.vercel.app`, and `pitchype.com` itself with a forged `Host`). Cloudflare's WAF/DDoS/rate limits protect nothing if the origin is open. | The security value of the proxy depends on locking the origin | Shared-secret header added by a Cloudflare rule and checked in the proxy for trust decisions, plus Vercel Firewall rule(s) **[verify plan features]** |
| P3 | **Vercel documents that a reverse proxy in front reduces its own DDoS/WAF/bot features and is not its recommended setup** | We would be trading Vercel's built-in protection for Cloudflare's | Decide whether the site needs the proxy at all (D2) |
| P4 | **Webhooks and server-to-server calls pass through the zone**: Paystack (`/api/webhooks/paystack`), Dojah, TikTok redirect, Supabase `pg_net` calling `<app_url>/api/cron/send-emails` every minute, Vercel Cron. | Bot Fight Mode, managed challenges and the free WAF can 403 or challenge a non-browser caller. A blocked Paystack webhook is a **money incident** (the code retries on 5xx, but a challenge page is a 403 it won't recover from until Paystack's retry window). | Skip rules for those paths **before** proxying; do not enable Bot Fight Mode on the site hostnames; log-only first |
| P5 | **SSL mode.** Vercel issues its own certificate for the host; "Full (strict)" works but certificate issuance/renewal needs the HTTP-01 path to reach Vercel. | Wrong mode causes redirect loops or cert failure | Full (strict), never Flexible |
| P6 | **Timeouts and body size.** Proxied requests are cut at ~100 s; Free-plan body limit is 100 MB. | Fine for us (Server Actions ≤ 6 MB, Vercel's own 4.5 MB / function limits are lower) | None, noted |
| P7 | **Cache purging.** Vercel's deployment invalidation does not reach Cloudflare. | Only matters if HTML or API gets cached, which this plan forbids | Cache nothing but `_next/static` (hashed) and the media host |
| P8 | **TikTok OAuth** keeps its state cookie on the host where sign-in starts; unchanged as long as `www` keeps redirecting to the apex. | Unaffected | Keep the existing redirect |

### 1.6 Conflicts between the brief and CLAUDE.md (flagged, not silently decided)

| Brief | CLAUDE.md | Proposed resolution |
|---|---|---|
| "Storage provider **interface** + R2 implementation" | §2/§2a: no interface hierarchies; a boundary module is plain functions; "a second provider is introduced when needed" | Keep `storage.ts`'s domain functions as the public seam (callers unchanged). Add a small **internal** driver (six primitives: put, get, delete, list, presign-get, presign-put) with a Supabase and an R2 implementation, selected by `STORAGE_PROVIDER`. A second provider genuinely is needed *during* the migration (rollback, dual operation). After the contraction step the Supabase driver is deleted. |
| "Direct-to-R2 uploads where appropriate" | Images must be re-encoded and stripped server-side; "never trust the browser" | Images keep going **through the server** (that is the security control). Direct presigned PUT only for the PDF brief (exists today) and later for video. |
| Video upload, thumbnails, metadata | §2: build for today's requirements; §3: nothing in the table without telling you | Out of scope for the migration; needs a product decision first (D4). |
| `R2_ENDPOINT` + `R2_ACCOUNT_ID` | n/a | Endpoint derives from the account id; keep just the account id. |

---

## 2. Target design

### 2.1 DNS plan (Cloudflare becomes authoritative)

Steps, each reversible until the nameserver change:

1. Add both zones to Cloudflare (Free). Import via scan, then **diff against §1.1 and against Hostinger's zone export**; do not trust the scan.
2. Enter every record from §1.1 exactly. All start **DNS-only (grey cloud)**: apex/`www` A and CNAME to Vercel, all MX, all TXT/DKIM/DMARC, `send` CNAME, verification TXT, `zmail`/`resend` DKIM. Lower TTLs at Hostinger to 300 s a day before the switch.
3. Add Cloudflare's required records for R2 later (§2.3), not now.
4. **DNSSEC:** none exists today, so no DS cleanup is needed; enable DNSSEC in Cloudflare *after* nameservers are confirmed, then add the DS at the registrar.
5. **Nameserver change at the registrar: requires your explicit approval.** Verify with `dig` against Cloudflare's nameservers *before* switching (query them directly and compare to §1.1).
6. After the switch, verify: site, `www`, `pitchype.me`, MX/SPF/DKIM (`dig` plus a Zoho and a Resend test send), Resend domain status "verified", Search Console, Vercel domain status "valid", Supabase auth email flow, one Paystack test webhook.
7. SSL/TLS mode: Full (strict) set now so it is already correct if proxying is ever enabled.

**Must stay DNS-only always:** MX, all mail TXT/DKIM/DMARC/SPF, `send`, verification TXT.
**Proxied candidates (not at first):** apex, `www`, and the `.me` equivalents, only after §2.4 conditions pass. **Proxied by design:** the R2 media hostname.

Rollback: set Hostinger's nameservers back (keep the Hostinger zone untouched until the Cloudflare setup has run clean for 2 weeks). Because DNSSEC is not on, rollback has no DS trap.

### 2.2 CDN

Default: **no cache rules on the site hostnames.** Only:

- `/_next/static/*`: Cloudflare already caches by extension and respects `immutable`; add an explicit rule only if hit ratio shows it is needed.
- Media hostname (§2.3): cache everything under it; keys are versioned so no purge is ever needed. Eligible TTL = origin `Cache-Control: public, max-age=31536000, immutable`, which we set on upload.
- An explicit **Bypass cache** rule (belt and braces) for the private-path list in §1.3, so a future well-meaning "Cache Everything" cannot break it.

### 2.3 R2

Two buckets (public and private must not share a bucket, so one setting can't expose the other):

| R2 bucket | Access | Holds | Key scheme |
|---|---|---|---|
| `pitchype-media` (public) | custom domain `media.pitchype.com` (Cloudflare-cached, no `r2.dev`) | what is in `profile-photos` today | **identical keys**, so no DB or path change |
| `pitchype-private` | **no public access**, S3 API with server credentials only | `work-proof` and `campaign-files` | `work-proof/<old path>`, `campaign-files/<old path>` |

`media.pitchype.com` is a separate host from the app, and the app sets host-only session cookies, so none are sent to it. It is cross-domain for `pitchype.me` pages, which is fine for `<img>`; CORS is only needed for the PDF upload (below).

**Driver functions** (inside `storage.ts`, not exported): `put(bucket, key, bytes, {contentType, cacheControl, ifNoneMatch})`, `get`, `remove`, `list(prefix)`, `presignGet(key, seconds, {downloadName})`, `presignPut(key, seconds, {contentType, contentLength})`. SigV4 against `https://<account>.r2.cloudflarestorage.com`.

**New dependency (needs your OK, CLAUDE.md §2):** `aws4fetch` (one small file, runs on Node/Edge, does presigning). The alternative, the AWS SDK v3, is several large packages; hand-rolling SigV4 is a security risk we shouldn't take. Public reads need no SDK.

Behaviour to carry over or re-check:
- `upsert: false` → `If-None-Match: *` on PUT (R2 supports conditional put) **[verify]**.
- Signed download with a filename → `response-content-disposition` on a presigned GET **[verify R2 honours it]**.
- Presigned PUT can't enforce a size range (no POST policies on R2). Sign `Content-Length` and `Content-Type` into the URL so the client can only send the declared size and type; the server then re-reads the object, re-checks size/magic bytes and cleans it as it does now (`finishCampaignPdfAction`). Authorisation (owner of the draft) is checked before presigning, as today.
- Bucket **CORS** for the PDF upload: allow `PUT` from `https://pitchype.com` only, header `Content-Type`.
- Unpredictable keys: unchanged (UUIDs and media keys).
- Private objects are never public; 10-minute presigned GETs after the same RLS-gated read as today.

Env vars (server-only; none `NEXT_PUBLIC_`):

```env
STORAGE_PROVIDER=supabase        # supabase | r2 (default supabase; local dev and tests stay on Supabase)
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_PUBLIC_BUCKET=pitchype-media
R2_PRIVATE_BUCKET=pitchype-private
R2_PUBLIC_BASE_URL=https://media.pitchype.com
```

Vercel: Production gets live keys; Preview gets a **separate** token scoped to a separate `*-preview` bucket pair (so a preview deploy can never delete production media); Development stays `supabase`. Tokens: "Object Read & Write" scoped to the specific buckets, not account-wide admin.

### 2.4 Proxying the site, and visitor IP (gate before any orange cloud)

Required before proxying `pitchype.com`/`.me`:

1. Cloudflare Transform Rule adds `X-Pitchype-Edge: <secret>` to origin requests; the app trusts `CF-Connecting-IP` **only** if that header matches (constant-time compare, `EDGE_SECRET` env). Otherwise it falls back to today's `x-forwarded-for`. One change in `client-ip.ts` and `r/[code]/route.ts` (they currently each parse the header, which should become one shared function, a real duplication).
2. Tests: header present/absent/forged for both code paths; the click-network limit still counts distinct networks.
3. Skip rules for Paystack, Dojah, TikTok callback, `/api/cron/*`, Supabase `pg_net`, before any managed rule runs.
4. WAF in **log mode** for a week; review events; then enforce.
5. Staged: `pitchype.me` first (public, no sessions, no money except Hype) then `pitchype.com`.

**Honest recommendation:** Vercel already provides DDoS mitigation and a WAF with rate limiting. For the site hostnames, the Cloudflare proxy adds an IP-trust problem (P1/P2) for modest gain. The clear wins are DNS, **R2 + CDN for media**, and cheaper storage. I recommend doing those first and deciding on proxying the site afterwards with real traffic data (D2).

### 2.5 WAF, DDoS, rate limiting (Free plan; **[verify current limits]**)

- Free plan has the **Cloudflare Free Managed Ruleset** and automatic DDoS protection on proxied traffic. The **OWASP Core Ruleset (SQLi/XSS scoring) is a paid-plan feature**, so the brief's "protect against SQL injection and XSS patterns" is only partly available free. Our actual protection there is parameterised queries/RLS/React escaping.
- Free allows a handful of custom rules (about 5) and **one** rate-limiting rule. Use the single rate rule on `POST /login`-style paths only if needed; keep application limits (`isRateLimited`) as the real control; Cloudflare must not be the only one (your rule).
- DDoS protection only applies to proxied hostnames, so it only protects the media host until the site is proxied.

### 2.6 Moving the data (expand, migrate, verify, contract)

1. **Expand:** deploy code with the driver + `STORAGE_PROVIDER=supabase` (no behaviour change; all existing tests must pass). Create buckets, token, domain, CORS.
2. **Copy:** idempotent script `scripts/copy-storage-to-r2.mjs`: lists each Supabase bucket, copies each object to the mapped R2 key if absent (compare size; `--verify` compares size and SHA-256), logs counts, resumable, never deletes. Cloudflare's Super Slurper or `rclone` are alternatives for the bulk copy; I'd still add the verify step.
3. **Verify:** every path referenced from `influencer_profiles` (photo/cover/background versions), `portfolio samples`, `hub_link_thumbnails`, `proof_files`, `campaign_files` exists in R2 with the same size.
4. **Cut over writes+reads:** set `STORAGE_PROVIDER=r2`. New objects land only in R2 from here.
5. **Catch-up copy** of objects created between the copy and the flip; re-verify.
6. **Observe** (two weeks minimum). Supabase buckets stay as they are, **untouched**.
7. **Contract (separately authorised, later):** delete the Supabase driver, update `PROVIDERS.md`, and only then, with a written approval, empty the old buckets. The three `storage.buckets` migrations stay in history (never edited).

Rollback: `STORAGE_PROVIDER=supabase`. Anything uploaded while on R2 is missing from Supabase, so the same script runs in reverse (R2→Supabase, same idempotence) before or just after rolling back. Until the contraction step nothing has been deleted, so rollback is complete.

No database migration is needed. (If we later want a record of which provider holds an object, that is a new decision, not now.)

### 2.7 Tests

- Unit: key mapping, presign output (host, expiry, signed headers) with a fixed clock, `If-None-Match`, error mapping (404 = null, other = throw, as `readCampaignUpload` requires), the edge-IP trust function.
- Integration (needs real R2 test bucket and credentials, so **I cannot run these without your keys**): put/get/delete/list, a presigned URL expiring, PUT with a wrong size/type rejected, private object not reachable without signature, CORS preflight from `pitchype.com`.
- Existing pgTAP and Vitest suites must stay green on `supabase` mode; the same behaviours run against `r2` mode in a staging environment.
- Manual regression list from your §10 on a Vercel preview, before production.

### 2.8 Monitoring and cost

- Cloudflare dashboard: R2 metrics (storage, Class A/B), cache analytics (hit ratio), Security events, DDoS events. Notifications for R2 usage near the free tier. App errors already go to PostHog.
- R2 pricing **[verify at cloudflare.com/r2 pricing before relying]**: free monthly allowance of 10 GB storage, 1 M Class A (writes/lists), 10 M Class B (reads); beyond it about $0.015/GB-month, $4.50 per M Class A, $0.36 per M Class B; **egress free**. Cloudflare Free plan: $0. Current media is small (single-digit MB per creator, ≤ 1 MB images), so this should sit inside the free allowance for a long time.
- Supabase Storage is on a plan with a small bundled quota; moving images off it is the main saving, and egress through Cloudflare's cache is free where Supabase bills it.

---

## 3. Order of work and approvals needed

| Stage | What | Touches production? | Needs your approval |
|---|---|---|---|
| A | This audit and plan | no | read and decide D1-D5 |
| B | `storage.ts` driver + R2 implementation + tests, default `supabase` | no behaviour change on deploy | `aws4fetch` dependency |
| F | Cloudflare DNS zones built, DNS-only, checked against Hostinger's export | no (not authoritative yet) | records reviewed against Hostinger export |
| G | **Nameserver change** (Hostinger to Cloudflare) | yes | **explicit approval**, registrar access |
| C | Create R2 buckets, token, `media.pitchype.com`, CORS; Vercel env vars. **Only after G:** R2 attaches a custom domain only to a zone that is active on Cloudflare, so this cannot come first | yes (new resources only) | **you do these in the dashboard**, steps in §4 |
| D | Copy + verify script; run on staging then production | reads production, writes only R2 | go-ahead before running |
| E | Flip `STORAGE_PROVIDER=r2` | yes | go-ahead |
| H | Optional: edge IP trust, WAF log mode, proxy `pitchype.me` then `.com` | yes | D2, separate approval each |
| I | Contraction: delete Supabase driver, then old objects | **destructive** | separate written approval, not before 2 weeks of stability |

(Stage letters keep their old names; the order to run them is A, B, F, G, C, D, E.)

B is the only stage I can do entirely without your credentials, and Stage D/E need R2 keys.

## 4. Manual dashboard actions (yours)

1. Cloudflare: create account/zones for both domains (Free). Do **not** change nameservers yet.
2. Hostinger: export or screenshot the full DNS zone of both domains; confirm the registrar; tell me if DNSSEC is on.
3. Resend → Domains: confirm what the `send` record is meant to be; confirm status.
4. **After the nameservers are active on Cloudflare (stage G):** Cloudflare R2: enable R2 (needs a payment method on file even for the free tier); create `pitchype-media` and `pitchype-private` (and a preview pair); connect custom domain `media.pitchype.com` to the public bucket; leave `r2.dev` **off**; add CORS to the private bucket (PUT from `https://pitchype.com`).
5. Create two API tokens (production, preview), Object Read & Write, scoped to their buckets. Give them to Vercel's env settings directly; never paste them in chat or commit them.
6. Vercel: add the env vars from §2.3 per environment.

## 5. Decisions I need from you

- **D1.** OK to add `aws4fetch`? (Recommended: yes.)
- **D2.** Proxy the site through Cloudflare, or keep the site DNS-only and use Cloudflare for DNS + R2/CDN only? (Recommended: DNS-only for now, because of P1-P4 and Vercel's own protection; revisit with traffic data.)
- **D3.** Internal two-implementation driver during migration, deleted at contraction, instead of a permanent interface? (Recommended: yes; it matches CLAUDE.md.)
- **D4.** Video: out of scope for the migration (nothing stores video today)? Add later as its own feature, with its own design? (Recommended: yes.)
- **D5.** Public media hostname: `media.pitchype.com`? (The `.me` domain stays unused for media.)
