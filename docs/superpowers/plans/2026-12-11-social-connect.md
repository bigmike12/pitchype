# TikTok connect and campaign analytics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Creators connect their TikTok account through TikTok's official sign-in; Pitchype reads their follower count and recent video views as audience checks, and reads the views, likes, comments and shares of the posts they submit for a hire, shown to the business on the campaign results.

**Architecture:** One boundary file (`src/lib/tiktok.ts`) is the only code that calls TikTok. Tokens are sealed with AES-256-GCM (`src/lib/social-crypto.ts`) and stored in `social_connections`, readable only by the service role through `src/lib/db/social.ts`. Connected reads become `audience_checks` rows with `source = 'connected'`, so the existing flag rules apply unchanged. Post figures are append-only `post_metric_snapshots`, read after each submission or checkpoint evidence and daily until the hire settles, and only for links that match a video on the creator's own TikTok account. No money function is touched.

**Tech Stack:** Next.js App Router (route handlers, server actions, `after()`), TypeScript strict, Supabase Postgres (plpgsql, RLS, pgTAP), `node:crypto`, `node --test` for unit tests. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-11-social-connect-design.md` (approved 2026-12-11). Also read `docs/superpowers/specs/2026-11-27-audience-check-design.md` §5 for the flag rules this plan reuses.

## Global Constraints

- Branch: create `social-connect` from `main` before Task 1. Do not work on `campaign-results`.
- Tests: `node --test <file>` (the repo's runner is `node --test "src/**/*.test.ts"`). The spec says Vitest; the repo does not use it, so this plan does not add it (CLAUDE.md §2: no new dependency without need).
- Migrations: new timestamped files only, starting `20261211100000`. Never edit an applied migration.
- Local database: do not run `supabase db reset` on the shared local stack (memory: local-dev-ports, local-db-cray-drift). Apply and test migrations on a throwaway local instance (`supabase start` in a fresh copy, or `supabase db reset` with `--workdir` pointing at a scratch clone).
- Money: no task may call, change or add a money function, ledger write, escrow or wallet. Snapshots and checks never change a hire's status.
- Figures: a read covers only the 10 most recent videos from the last 90 days in the counted format (TikTok videos). Fewer than 5 is "not enough recent posts", never a flag.
- Connection: one TikTok account per creator, and one creator per TikTok account. The account's handle must equal the creator's verified TikTok handle.
- Tokens: never in logs, errors, notifications or responses. Only sealed values are stored.
- Cookies: the connect state cookie is named `pit_tiktok_connect`, `httpOnly`, `SameSite=Lax`, `Secure` in production, 10 minutes.
- Scopes requested, exactly: `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list` (`user.info.profile` added at pre-flight: TikTok only returns `username` under it).
- Refresh an access token when it has under 5 minutes left.
- Daily limit on "Update figures": at most one read per platform per 24 hours per creator.
- Local test commands need Node 26: `export PATH=/opt/homebrew/bin:$PATH`. Never run `next build`/`next start` here (it can reach production).
- pgTAP on the throwaway instance: copy `supabase/` to a scratch folder, set `project_id = "pitchype-check"`, shift ports 5432x -> 5532x, `supabase start -x studio,edge-runtime,logflare,vector,supavisor,postgres-meta,imgproxy,realtime,mailpit` (Homebrew `supabase`, not npx), `supabase test db`, then `supabase stop --no-backup` at once (Docker has only 4 GB).
- Environment (server only, names in `.env.example`): `SOCIAL_TOKEN_KEY` (32 bytes, base64), `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`.
- Callbacks are on the main domain (`pitchype.com`), never the hub host.
- Mobile first at 390px; design-system tokens only (CLAUDE.md §4a).
- Commit messages end with `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **TikTok link shapes:** `https://www.tiktok.com/@user.name_1/video/123`, `m.tiktok.com`, a trailing slash, a query string (`?lang=en`), uppercase host, `http`, and `vt.tiktok.com` short links. Expected: the canonical forms give the video ID, short links and other hosts give `null` (shown as not matched, never read). Covered by Task 4.
2. **Token expiry during a read:** the access token expires between the check and the call, or the refresh is refused. Expected: one refresh and a retry; a refused refresh sets `needs_reconnect` and reads nothing further. Covered by Task 6 and Task 8.
3. **Disconnect during a read:** the creator disconnects after the read started and before the check is written. Expected: no check or snapshot is written for a connection that no longer exists. Covered by Task 8 (the write re-checks the connection row under lock) and Task 10.
4. **A submitted video removed or made private:** TikTok no longer lists it. Expected: the link is shown as not matched; the existing snapshot stays; nothing is deleted. Covered by Task 9.
5. **Two creators connect the same TikTok account at once:** Expected: one succeeds; the other gets `account_connected_elsewhere`, with no partial row. Covered by Task 3 (unique index) and Task 5.

Also covered: stats declined (Task 6, Task 7), a 24-hour read limit (Task 8), a `state` mismatch on callback (Task 2).

---

### Task 1: Token sealing

**Files:**
- Create: `src/lib/social-crypto.ts`
- Test: `src/lib/social-crypto.test.ts`

**Interfaces:**
- Produces: `sealToken(plain: string): string`, `openToken(sealed: string): string`, `class SocialCryptoError extends Error`.

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/social-crypto.test.ts
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { beforeEach, describe, it } from "node:test";

import { openToken, sealToken, SocialCryptoError } from "./social-crypto.ts";

const KEY_A = randomBytes(32).toString("base64");
const KEY_B = randomBytes(32).toString("base64");

describe("sealToken / openToken", () => {
  beforeEach(() => {
    process.env.SOCIAL_TOKEN_KEY = KEY_A;
  });

  it("round-trips a token", () => {
    assert.equal(openToken(sealToken("act.abc123")), "act.abc123");
  });

  it("never stores the plain text", () => {
    const sealed = sealToken("act.abc123");
    assert.ok(!sealed.includes("act.abc123"));
    assert.match(sealed, /^v1:/);
  });

  it("uses a fresh nonce each time", () => {
    assert.notEqual(sealToken("same"), sealToken("same"));
  });

  it("refuses a changed ciphertext", () => {
    const parts = sealToken("act.abc123").split(":");
    const last = parts[3]!;
    parts[3] = (last[0] === "A" ? "B" : "A") + last.slice(1);
    assert.throws(() => openToken(parts.join(":")), SocialCryptoError);
  });

  it("refuses another key", () => {
    const sealed = sealToken("act.abc123");
    process.env.SOCIAL_TOKEN_KEY = KEY_B;
    assert.throws(() => openToken(sealed), SocialCryptoError);
  });

  it("refuses a missing or short key without echoing anything", () => {
    process.env.SOCIAL_TOKEN_KEY = "";
    assert.throws(() => sealToken("x"), SocialCryptoError);
    process.env.SOCIAL_TOKEN_KEY = randomBytes(16).toString("base64");
    assert.throws(() => sealToken("x"), (e: unknown) =>
      e instanceof SocialCryptoError && !e.message.includes("x"),
    );
  });

  it("refuses a value that isn't in the v1 format", () => {
    assert.throws(() => openToken("nonsense"), SocialCryptoError);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test src/lib/social-crypto.test.ts`
Expected: FAIL, `Cannot find module './social-crypto.ts'`.

- [ ] **Step 3: Implement `src/lib/social-crypto.ts`**

Use `aes-256-gcm` from `node:crypto`, a random 12-byte nonce per call, and the format `v1:<nonce b64>:<ciphertext b64>:<tag b64>`. Read the key from `SOCIAL_TOKEN_KEY` the way `identity-crypto.ts` does: base64, exactly 32 bytes, otherwise throw `SocialCryptoError` with a fixed message. `openToken` throws `SocialCryptoError` for a bad format or a failed auth tag, never including the value.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test src/lib/social-crypto.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/social-crypto.ts src/lib/social-crypto.test.ts
git commit -m "Seal social account tokens with AES-256-GCM"
```

---

### Task 2: Connect state and the callback check

**Pre-flight rulings (these override the text below):**

- `connectionStatusText` returns the "didn't share follower and view figures" sentence when **either** `user.info.stats` or `video.list` is missing, and also when `user.info.profile` is missing. "Connected" needs all four scopes. Add `user.info.profile` to the test's all-granted list.
- The constant for all-granted scopes lives in this file (no import from `tiktok.ts` needed).

**Files:**
- Create: `src/lib/social-connect.ts`
- Test: `src/lib/social-connect.test.ts`

**Interfaces:**
- Produces:
  - `CONNECT_COOKIE = "pit_tiktok_connect"`, `CONNECT_TTL_SECONDS = 600`
  - `newConnectState(): { state: string; verifier: string }`: 32 random bytes each, base64url.
  - `serialiseConnectState(s: { state: string; verifier: string }): string` and `parseConnectState(value: string | undefined): { state: string; verifier: string } | null`
  - `callbackMatches(stored: { state: string } | null, returned: string | null): boolean`: constant-time compare; `false` when either side is missing.
  - `connectionStatusText(status: "connected" | "needs_reconnect", scopes: string[]): string` (used by Task 7)

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/social-connect.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  callbackMatches,
  connectionStatusText,
  newConnectState,
  parseConnectState,
  serialiseConnectState,
} from "./social-connect.ts";

describe("connect state", () => {
  it("makes distinct base64url values", () => {
    const a = newConnectState();
    const b = newConnectState();
    assert.notEqual(a.state, b.state);
    assert.notEqual(a.verifier, b.verifier);
    assert.match(a.verifier, /^[A-Za-z0-9_-]{43}$/);
  });

  it("round-trips through the cookie value", () => {
    const s = newConnectState();
    assert.deepEqual(parseConnectState(serialiseConnectState(s)), s);
  });

  it("reads a missing or garbled cookie as no state", () => {
    assert.equal(parseConnectState(undefined), null);
    assert.equal(parseConnectState("not json"), null);
  });
});

describe("callbackMatches", () => {
  it("accepts the state it stored", () => {
    assert.equal(callbackMatches({ state: "abc" }, "abc"), true);
  });

  it("refuses a different, missing or absent state", () => {
    assert.equal(callbackMatches({ state: "abc" }, "abd"), false);
    assert.equal(callbackMatches({ state: "abc" }, null), false);
    assert.equal(callbackMatches(null, "abc"), false);
    assert.equal(callbackMatches(null, null), false);
  });
});

describe("connectionStatusText", () => {
  it("says so when stats were declined", () => {
    assert.equal(
      connectionStatusText("connected", ["user.info.basic", "video.list"]),
      "Connected, but TikTok didn't share follower and view figures",
    );
  });

  it("says it's connected when all three scopes were granted", () => {
    assert.equal(
      connectionStatusText("connected", ["user.info.basic", "user.info.stats", "video.list"]),
      "Connected",
    );
  });

  it("asks for a reconnect", () => {
    assert.equal(
      connectionStatusText("needs_reconnect", ["user.info.basic"]),
      "Reconnect TikTok to keep figures up to date",
    );
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test src/lib/social-connect.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `src/lib/social-connect.ts`**

Use `randomBytes` and `timingSafeEqual` from `node:crypto`. Serialise as JSON. The three words are the exact strings in the tests. `callbackMatches` compares with equal lengths only (returns `false` on length mismatch before `timingSafeEqual`). Keep this file free of `next/*` imports so it runs under `node --test`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test src/lib/social-connect.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/social-connect.ts src/lib/social-connect.test.ts
git commit -m "Add connect state and callback checks for TikTok"
```

---

### Task 3: Connection tables and functions

**Pre-flight rulings (these override the text below):**

- `mark_social_needs_reconnect` has **no notification call** here; `notification_kind` is an enum and the value does not exist yet. Task 12 replaces the function.
- `update_social_tokens` also sets `status = 'connected'` and `last_error = null` (a successful refresh proves the connection works).
- `save_social_connection` locks the creator's `influencer_platforms` row (`for update`), not the `users` row (a `for update` lock on `users` can deadlock with notification inserts). The handle comparison is on lower-cased values. Verified-handle rule: `influencer_platforms` joined to `verification_requests` with the same handle and `status = 'verified'` (see `write_audience_check`).
- The "no token columns" test must check `pg_get_function_result('public.own_social_connections()'::regprocedure)` does not contain `_enc` or `token`; the `information_schema.columns` query in the outline passes trivially and is not allowed.
- Follow the existing pgTAP files for fixtures, roles and plan counts.

**Files:**
- Create: `supabase/migrations/20261211100000_social_connections.sql`
- Test: `supabase/tests/social_connections.test.sql`

**Interfaces:**
- Produces (SQL):
  - table `public.social_connections (user_id, platform social_platform, external_id text, handle text, scopes text[], status text in ('connected','needs_reconnect'), access_token_enc text, refresh_token_enc text, access_expires_at timestamptz, refresh_expires_at timestamptz, connected_at, last_read_at, last_error text, updated_at)`; primary key `(user_id, platform)`; unique `(platform, external_id)`; `platform` checked to `'tiktok'` for now.
  - `public.own_social_connections()`: `security definer`, for `current_user_id()`. Returns `(platform, handle, scopes, status, connected_at, last_read_at, last_error)`. Never the token columns.
  - `public.save_social_connection(creator uuid, on_platform social_platform, account_id text, account_handle text, granted_scopes text[], access_enc text, refresh_enc text, access_expires timestamptz, refresh_expires timestamptz)`: service role only. Refuses with `handle_not_verified` (the handle is not the creator's verified handle on that platform, using the same rule as `write_audience_check`) and `account_connected_elsewhere` (the unique index would fire; check first and raise). Upserts the row for `(creator, platform)`.
  - `public.delete_social_connection(creator uuid, on_platform social_platform)`: service role only; deletes the row.
  - `public.update_social_tokens(creator uuid, on_platform social_platform, access_enc text, refresh_enc text, access_expires timestamptz, refresh_expires timestamptz)`: service role only; same lock order; refuses `no_connection` if the row is gone.
  - `public.mark_social_needs_reconnect(creator uuid, on_platform social_platform, reason text)`: service role only; sets `status = 'needs_reconnect'` and `last_error = reason`. The notification it writes needs the kind added in Task 12; until then the function is created here and tested without the notify step.

- [ ] **Step 1: Write the failing pgTAP test**

```sql
-- supabase/tests/social_connections.test.sql
begin;
select plan(6);

-- Fixtures: two creators with a verified TikTok handle (use the helper the
-- audience-check tests use: see supabase/tests/audience_checks.test.sql).
-- ...

select throws_ok(
  $$ set local role anon; select * from public.social_connections $$,
  '42501', null, 'anon cannot read the table'
);
select throws_ok(
  $$ set local role authenticated; select access_token_enc from public.social_connections $$,
  '42501', null, 'signed-in users cannot read tokens'
);
select lives_ok(
  $$ select * from public.own_social_connections() $$,
  'a creator can read their own status'
);
select is(
  (select count(*)::int from information_schema.columns
    where table_schema = 'public' and table_name = 'own_social_connections'
      and column_name like '%_enc'),
  0, 'own_social_connections returns no token columns'
);
select throws_ok(
  $$ select public.save_social_connection(
       '<creator-without-verified-tiktok>', 'tiktok', 'ext-1', 'nope',
       array['user.info.basic'], 'v1:x', 'v1:x', now(), now()) $$,
  'P0001', 'handle_not_verified', 'refuses an unverified handle'
);
select throws_ok(
  $$ select public.save_social_connection(
       '<second-creator>', 'tiktok', 'ext-1', '<handle-of-first>',
       array['user.info.basic'], 'v1:x', 'v1:x', now(), now()) $$,
  'P0001', 'account_connected_elsewhere', 'refuses an account another creator holds'
);

select * from finish();
rollback;
```

Replace the `<…>` placeholders with the real fixture setup used by `supabase/tests/audience_checks.test.sql` (read it first; it creates verified creators). The test plan count must match.

- [ ] **Step 2: Run the test to verify it fails**

Run it on the throwaway instance (see Global Constraints): `supabase test db --workdir <scratch>` or the scratch-clone equivalent.
Expected: FAIL, `relation "public.social_connections" does not exist`.

- [ ] **Step 3: Write the migration**

- Create the table with the columns above; `status` check; `scopes` default `'{}'`.
- `alter table … enable row level security;` and `revoke all on public.social_connections from anon, authenticated;`. No policies: default deny (CLAUDE.md §7).
- `own_social_connections` and `save_social_connection` as described. In `save_social_connection`, lock the creator's `users` row first (`for update`), then check the handle with the same lookup `write_audience_check` uses (read that function in `supabase/migrations/20261204100500_audience_review_fixes.sql` and copy its verified-handle query), then check the account, then upsert. Grant `execute` to `service_role` only on the two write functions; `own_social_connections` to `authenticated`.
- `delete_social_connection` locks the same row and deletes it. Grant to `service_role` only.

- [ ] **Step 4: Run the test to verify it passes**

Run: the same pgTAP command as Step 2.
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261211100000_social_connections.sql supabase/tests/social_connections.test.sql
git commit -m "Store TikTok connections with tokens readable only by the server"
```

---

### Task 4: TikTok link parsing

**Files:**
- Create: `src/lib/social-links.ts`
- Test: `src/lib/social-links.test.ts`

**Interfaces:**
- Produces: `tiktokVideoId(url: string): string | null`. Returns the numeric ID for `https://www.tiktok.com/@<handle>/video/<digits>` on `tiktok.com`, `www.tiktok.com` or `m.tiktok.com`, with an optional trailing slash and any query string. Returns `null` for everything else, including `vt.tiktok.com`, other hosts, `http:`, non-numeric IDs and a missing `@handle`.

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/social-links.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { tiktokVideoId } from "./social-links.ts";

describe("tiktokVideoId", () => {
  it("reads the canonical form", () => {
    assert.equal(tiktokVideoId("https://www.tiktok.com/@ada.l_1/video/7301234567890123456"), "7301234567890123456");
  });

  it("accepts the mobile host, a trailing slash and a query string", () => {
    assert.equal(tiktokVideoId("https://m.tiktok.com/@ada/video/123/"), "123");
    assert.equal(tiktokVideoId("https://tiktok.com/@ada/video/123?lang=en"), "123");
    assert.equal(tiktokVideoId("https://WWW.TIKTOK.COM/@ada/video/123"), "123");
  });

  it("does not resolve short links", () => {
    assert.equal(tiktokVideoId("https://vt.tiktok.com/ZSabc/"), null);
  });

  it("refuses other hosts, plain http, non-numeric IDs and missing handles", () => {
    assert.equal(tiktokVideoId("http://www.tiktok.com/@ada/video/123"), null);
    assert.equal(tiktokVideoId("https://www.youtube.com/@ada/video/123"), null);
    assert.equal(tiktokVideoId("https://www.tiktok.com/@ada/video/abc"), null);
    assert.equal(tiktokVideoId("https://www.tiktok.com/video/123"), null);
    assert.equal(tiktokVideoId("not a url"), null);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test src/lib/social-links.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

Use `new URL(...)` inside a `try`; check `protocol === "https:"`, the host set above (lower-cased by `URL`), the path with the regex `^/@[^/]+/video/(\d+)/?$`. Return the group or `null`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test src/lib/social-links.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/social-links.ts src/lib/social-links.test.ts
git commit -m "Read TikTok video IDs from submitted links"
```

---

### Task 5: The TikTok boundary

**Pre-flight rulings (these override the text below):**

- Verified against TikTok's docs on 2026-12-11; use these, not the outline below where they differ.
- `TIKTOK_SCOPES = ["user.info.basic", "user.info.profile", "user.info.stats", "video.list"]`. `username` needs `user.info.profile`; `follower_count` needs `user.info.stats`. Request only the `fields` the granted scopes allow (a field outside them is refused with `scope_not_authorized`, HTTP 401), so `fetchAccount(accessToken, grantedScopes)`; `handle` is `string | null` (null without `user.info.profile`), lower-cased.
- Authorize: `https://www.tiktok.com/v2/auth/authorize/` with `client_key`, `scope` (comma-separated), `redirect_uri`, `state`, `response_type=code`, `code_challenge`, `code_challenge_method=S256`. `codeChallenge` is the **hex** SHA-256 of the verifier (TikTok's form, not RFC 7636 base64url). Test vector: verifier `dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk` -> `13d31e961a1ad8ec2f16b10c4c982e0876a878ad6df144566ee1894acb70f9c3`.
- Token exchange and refresh: `POST https://open.tiktokapis.com/v2/oauth/token/`, `application/x-www-form-urlencoded`; response `access_token`, `expires_in`, `refresh_token`, `refresh_expires_in`, `open_id`, `scope` (comma-separated). Always use the returned lifetimes. OAuth errors are flat `{error, error_description, log_id}`, even with HTTP 200 possible: check for `error` first. Data API errors are nested `{error: {code, message, log_id}}` with `code === "ok"` on success.
- Add `revokeAccess(accessToken: string): Promise<void>`: `POST https://open.tiktokapis.com/v2/oauth/revoke/` with `client_key`, `client_secret`, `token`.
- User info: `GET https://open.tiktokapis.com/v2/user/info/?fields=...` with `Authorization: Bearer`.
- `listVideos`: `POST https://open.tiktokapis.com/v2/video/list/?fields=id,create_time,view_count,like_count,comment_count,share_count`, JSON `{max_count: 20, cursor?}`; response `data.videos`, `data.cursor`, `data.has_more`; `create_time` is epoch **seconds**; public videos, newest first.
- Add `queryVideos(accessToken: string, ids: string[]): Promise<TikTokVideo[]>`: `POST https://open.tiktokapis.com/v2/video/query/?fields=...` (same fields), JSON `{filters: {video_ids}}`, at most 20 ids per request (this function takes at most 20 and throws a plain `Error` otherwise). TikTok verifies the videos belong to the authorized user.
- Inject `fetch` the same way `src/lib/dojah.ts` or `src/lib/paystack.ts` and their tests do (read them first).

**Files:**
- Create: `src/lib/tiktok.ts`
- Test: `src/lib/tiktok.test.ts`

**Interfaces:**
- Produces:
  - `TIKTOK_SCOPES = ["user.info.basic", "user.info.stats", "video.list"] as const`
  - `codeChallenge(verifier: string): string`: S256, base64url, no padding.
  - `authorizeUrl(input: { state: string; challenge: string; redirectUri: string }): string`
  - `type TokenSet = { accessToken: string; refreshToken: string; accessExpiresAt: Date; refreshExpiresAt: Date; openId: string; grantedScopes: string[] }`
  - `exchangeCode(input: { code: string; verifier: string; redirectUri: string }): Promise<TokenSet>`
  - `refreshTokens(refreshToken: string): Promise<TokenSet>`
  - `fetchAccount(accessToken: string): Promise<{ openId: string; handle: string; followerCount: number | null }>`: `followerCount` is `null` when `user.info.stats` was not granted.
  - `listVideos(accessToken: string, cursor: number | null): Promise<{ videos: TikTokVideo[]; nextCursor: number | null }>` where `type TikTokVideo = { id: string; createdAt: Date; views: number; likes: number; comments: number; shares: number }`. Page size 20.
  - `class TikTokError extends Error { code: string; status: number }`. `code` is `"refused" | "rate_limited" | "unavailable" | "unknown"`. Never includes tokens or response bodies.

- [ ] **Step 1: Confirm the endpoints before writing code**

Read TikTok's current docs (Login Kit authorize, token exchange and refresh; User Info; Video List) and record the exact URLs and field names in a comment block at the top of `src/lib/tiktok.ts`. The spec leaves these to build time. If a field differs from this plan, use TikTok's name and say so in the PR.

- [ ] **Step 2: Write the failing tests**

Test with an injected `fetch` (a module-level `let fetchImpl = globalThis.fetch` that tests can replace, or pass the function as an optional last argument; choose one and use it consistently).

```ts
// src/lib/tiktok.test.ts (outline; write full assertions)
// codeChallenge: RFC 7636 test vector
//   verifier "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
//   -> challenge "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
// authorizeUrl: contains client_key, redirect_uri, scope "user.info.basic,user.info.stats,video.list",
//   state, code_challenge, code_challenge_method=S256, response_type=code
// exchangeCode: posts to the token endpoint with code, code_verifier, grant_type=authorization_code;
//   returns TokenSet with accessExpiresAt ≈ now + expires_in seconds
// exchangeCode with an error body: throws TikTokError with code "refused"; message has no token
// refreshTokens: posts grant_type=refresh_token; returns the NEW refresh token
// refreshTokens refused: throws TikTokError code "refused"
// fetchAccount with stats not granted: followerCount === null
// listVideos: maps view_count -> views, paginates with cursor/has_more
// HTTP 429: TikTokError code "rate_limited"; HTTP 500: "unavailable"
```

Write each as a real `it(...)` with `assert.equal` on the values above.

- [ ] **Step 3: Run the tests to verify they fail**

Run: `node --test src/lib/tiktok.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 4: Implement `src/lib/tiktok.ts`**

Plain `fetch`, 15-second timeout via `AbortSignal.timeout(15_000)`, no retries (CLAUDE.md §2a pattern from `src/lib/paystack.ts`). Read `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET` from the environment inside each function, never at import time. Map HTTP status and TikTok's error field to `TikTokError` codes; build messages from fixed text.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test src/lib/tiktok.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/tiktok.ts src/lib/tiktok.test.ts
git commit -m "Add the TikTok boundary: sign-in, account, and video list"
```

---

### Task 6: Database access for connections

**Pre-flight rulings (these override the text below):**

- `node --test` cannot resolve `@/` imports. Put the pure row mappers and their types in `src/lib/social-rows.ts` (relative `.ts` imports only) with the test in `src/lib/social-rows.test.ts`; `src/lib/db/social.ts` imports them.
- `saveSocialConnection` returns the refusal codes `handle_not_verified` and `account_connected_elsewhere` (also map a unique violation 23505 to the latter).
- From Task 3 as built: the service role may only select the table and update `last_read_at` directly (everything else goes through the functions); `last_error` must match `^[a-z0-9_]{1,64}$`. Read the migration `20261211100000_social_connections.sql` for the exact signatures.
- Database errors: throw or return `error.code` only, never `message`, `details` or the error object (a constraint failure can carry part of a sealed token in `details`).
- Add the new functions' types to `src/types/database.ts` by hand in the repo's generated style if types can't be regenerated, so `tsc` passes.

**Files:**
- Create: `src/lib/db/social.ts`
- Test: `src/lib/db/social.test.ts` (row mapping only; the database behaviour is covered by Task 3)

**Interfaces:**
- Consumes: `sealToken`, `openToken` (Task 1); `createAdminClient` from `src/lib/supabase/admin.ts`; `createSessionClient` from `src/lib/supabase/server.ts`; `Result` and `refused` from `src/lib/db/refusal.ts`.
- Produces:
  - `type OwnSocialConnection = { platform: "tiktok"; handle: string; scopes: string[]; status: "connected" | "needs_reconnect"; connectedAt: string; lastReadAt: string | null; lastError: string | null }`
  - `ownSocialConnections(): Promise<OwnSocialConnection[]>`
  - `type StoredConnection = { userId: string; platform: "tiktok"; externalId: string; handle: string; status: ...; accessToken: string; refreshToken: string; accessExpiresAt: Date; refreshExpiresAt: Date; lastReadAt: Date | null }`: tokens already opened.
  - `readStoredConnection(userId: string, platform: "tiktok"): Promise<StoredConnection | null>`: service role; opens the tokens here, and only here.
  - `saveSocialConnection(input: { userId; platform; externalId; handle; scopes: string[]; accessToken; refreshToken; accessExpiresAt: Date; refreshExpiresAt: Date }): Promise<Result<void>>`: seals the tokens, calls `save_social_connection`.
  - `saveRefreshedTokens(userId, platform, accessToken, refreshToken, accessExpiresAt, refreshExpiresAt): Promise<void>`: seals, calls `update_social_tokens` (Task 3).
  - `markNeedsReconnect(userId, platform, code: string): Promise<void>`: calls `mark_social_needs_reconnect` (Task 3).
  - `disconnectSocialConnection(userId, platform): Promise<void>`: calls `delete_social_connection`.
  - `touchLastRead(userId, platform, at: Date): Promise<void>`.

- [ ] **Step 1: Write the failing test for the row mapper**

Export a pure `mapOwnConnection(row)` and `mapStored(row, openFn)` (the `openFn` parameter lets the test pass a fake opener). Test that `mapStored` opens both tokens and that `mapOwnConnection` has no token keys (`Object.keys(...)` contains none of `token`, `enc`).

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test src/lib/db/social.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

Follow `src/lib/db/audience.ts` for session RPCs and `src/lib/db/refusal.ts` for refusals. Only `readStoredConnection` and the two save functions touch token ciphertext. Errors never include a token; wrap the Supabase error codes the way `refused` does.

- [ ] **Step 4: Run it to verify it passes**

Run: `node --test src/lib/db/social.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/db/social.ts src/lib/db/social.test.ts
git commit -m "Add database access for TikTok connections"
```

---

### Task 7: Connect routes

**Pre-flight rulings (these override the text below):**

- Follow the repo's `deps` pattern (`src/lib/review-deadlines.ts`): `finishConnectTiktok(input, deps?)`, real dependencies loaded by dynamic import, so the node test needs no `@/` resolution.
- Redirect URI: `${NEXT_PUBLIC_APP_URL}/api/connect/tiktok/callback` (strip a trailing slash). TikTok requires https and an exact match with no query or fragment. Both routes are on the main domain; the profile redirect is `/profile?tiktok=<reason>#platforms`.
- Add a reason `"missing_scope"`: if `user.info.profile` was not granted there is no handle to match, so revoke the token (best effort), save nothing and say so. Other declined scopes still save.
- The routes are for a signed-in creator only; a signed-out or non-creator request is redirected the same way other creator pages do it.

**Files:**
- Create: `src/app/api/connect/tiktok/start/route.ts`
- Create: `src/app/api/connect/tiktok/callback/route.ts`
- Create: `src/lib/connect-tiktok.ts` (the callback's decisions, kept out of the route so they can be tested)
- Test: `src/lib/connect-tiktok.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 5, 6.
- Produces:
  - `startConnectTiktok(): Promise<{ location: string; cookie: string }>`: requires a signed-in creator (`requireUser` from `src/lib/auth.ts` with the creator role); makes state and verifier; returns the TikTok URL and the cookie value.
  - `finishConnectTiktok(input: { userId: string; cookie: string | undefined; state: string | null; code: string | null }): Promise<{ ok: true } | { ok: false; reason: "state" | "declined" | "not_verified" | "elsewhere" | "failed" }>`. Checks `callbackMatches`, exchanges the code, calls `fetchAccount`, calls `saveSocialConnection`. If `grantedScopes` lacks `user.info.stats`, still saves.

- [ ] **Step 1: Write the failing tests** for `finishConnectTiktok` with injected collaborators: a missing or mismatched state gives `reason: "state"` and calls no TikTok function; a `code` of `null` with `error=access_denied` gives `"declined"`; a save returning `handle_not_verified` gives `"not_verified"`; `account_connected_elsewhere` gives `"elsewhere"`. Pass the collaborators as an object argument so the test can stub them.

- [ ] **Step 2: Run to verify it fails.** `node --test src/lib/connect-tiktok.test.ts` → module not found.

- [ ] **Step 3: Implement.** The route handlers are thin: `start` sets the cookie and redirects with `NextResponse.redirect`; `callback` reads `state`, `code`, `error` from the query, calls `finishConnectTiktok`, clears the cookie, and redirects to `/profile#platforms` with a neutral `?tiktok=<reason>` value. Redirect targets are fixed paths, never from input (CLAUDE.md §7).

- [ ] **Step 4: Run to verify it passes.** `node --test src/lib/connect-tiktok.test.ts` → PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/connect/tiktok src/lib/connect-tiktok.ts src/lib/connect-tiktok.test.ts
git commit -m "Connect a TikTok account through its sign-in"
```

---

### Task 8: Reading a connected account as an audience check

**Pre-flight rulings (these override the text below):**

- `record_audience_check` **already exists** (the admin wrapper). Do not create or rename anything with that name. Instead: drop the 5-argument `write_audience_check` and recreate it with a sixth parameter `check_source text default 'admin'`, body copied from `20261204100500_audience_review_fixes.sql` unchanged except that it inserts `source = check_source` and its notification condition becomes `if check_source = 'connected' or creator is distinct from actor then` (a flag change always tells the creator, design 2026-11-27 §5.7). Re-state the revoke: no grant to any role. Existing 5-argument callers keep working through the default.
- `record_connected_audience_check(creator uuid, on_platform social_platform, account_handle text, follower_count integer, recent_views integer[])`, service role only: takes locks in this order, matching `write_audience_check` so nothing deadlocks: the platform's `audience_cutoffs` row `for share`, then the creator's `influencer_platforms` row `for update`, then the `social_connections` row `for update` (refuse `no_connection`); refuses `handle_changed` unless `lower(account_handle)` equals the creator's platform handle, then calls `write_audience_check(creator, on_platform, follower_count, recent_views, creator, 'connected')`. Do not lock the `users` row. `update_social_tokens` already exists from Task 3.
- Token freshness is **one shared function** used here and in Task 11, in `src/lib/social-tokens.ts`: `connectedAccessToken(userId: string, now: Date, deps?): Promise<{ok: true, accessToken: string, connection} | {ok: false, reason: "not_connected" | "needs_reconnect" | "unavailable"}>`. TikTok rotates refresh tokens and kills the old one at once, so when a refresh is `refused`, re-read the stored connection: if its refresh token differs from the one just used, another process refreshed; use the stored access token. Only otherwise call `markNeedsReconnect`. A `rate_limited` or `unavailable` refresh returns `unavailable` and marks nothing. Test both paths. A connection already `needs_reconnect` returns `needs_reconnect` without calling TikTok.
- Follow the `deps` pattern of `src/lib/review-deadlines.ts` for `readTiktokAudience(userId, now, options?: {ignoreDailyLimit?: boolean}, deps?)`.
- Without `user.info.stats` or `video.list` there is nothing to check: return `missing_scope` and write nothing.
- One page of `listVideos` (20, newest first) is enough for 10 videos; no paging loop. The 200-video cap in the outline below is dropped. Clamp each view count to 2147483647 (the column is `integer`).
- Call `touchLastRead` only after a successful write.

**Files:**
- Create: `src/lib/social-reads.ts`
- Test: `src/lib/social-reads.test.ts`
- Create: `supabase/migrations/20261211100100_connected_audience_checks.sql`
- Test: `supabase/tests/connected_audience_checks.test.sql`

**Interfaces:**
- Consumes: `tiktok.ts` (Task 5), `db/social.ts` (Task 6), `audience.ts` (existing).
- Produces:
  - `recentQualifyingViews(videos: TikTokVideo[], now: Date): number[]`: keeps videos created in the last 90 days, newest first, the first 10 views values. Pure.
  - `canRead(lastReadAt: Date | null, now: Date): boolean`: `true` when `lastReadAt` is null or 24 hours or more ago. Pure.
  - `readTiktokAudience(userId: string, now: Date): Promise<Result<{ checkId: string }>>`: loads the stored connection; returns `refused("read_too_soon")` if `!canRead`; refreshes tokens when under 5 minutes remain (`refreshTokens` then `saveRefreshedTokens`); on a refused refresh calls `markNeedsReconnect(…, "refresh_refused")` and returns `refused("needs_reconnect")`; fetches the account, and if the handle changed refuses with `handle_changed`; lists the newest videos (up to 10 pages) and calls `recordConnectedCheck`; then `touchLastRead`.
  - Migration function `public.record_connected_audience_check(creator uuid, on_platform social_platform, follower_count integer, recent_views integer[])`: service role only. Locks the creator's `users` row and the connection row (`for update`), refuses `no_connection` if the row is gone (Review Focus 3), then calls the internal writer below.
  - Internal `public.record_audience_check(creator, platform, follower_count, recent_views, actor uuid, source text)`: `security definer`, no grant to any role. The body of `write_audience_check` moved here unchanged, with `source` passed into the insert. `write_audience_check` (admin) and `record_connected_audience_check` (server) both call it.

- [ ] **Step 1: Write the failing unit tests** (`social-reads.test.ts`):
  - `recentQualifyingViews`: a video 91 days old is excluded; an 11th video is excluded; the result is newest first; an empty list gives `[]`.
  - `canRead`: `null` → true; 23h59m ago → false; exactly 24h ago → true.

- [ ] **Step 2: Run to verify they fail.** `node --test src/lib/social-reads.test.ts` → module not found.

- [ ] **Step 3: Implement the pure functions** and `readTiktokAudience`, with the paging loop capped at 10 pages of 20 videos (200 newest videos). **Flagged for the owner:** a link older than the newest 200 videos reads as "not matched" (Task 11). State this in the PR.

- [ ] **Step 4: Write the pgTAP tests** (`connected_audience_checks.test.sql`):
  - a connected check writes a row with `source = 'connected'` and `checked_by` equal to the creator;
  - `record_connected_audience_check` is refused for `authenticated` (grant check);
  - a connected check for a creator with no connection row raises `no_connection`;
  - `write_audience_check` (admin) still records `source = 'admin'` and still refuses non-admins (the existing audience tests must still pass unchanged).

- [ ] **Step 5: Write the migration.** Drop the old `source` check and add `check (source in ('admin','connected'))`. Move the body of `write_audience_check` into `record_audience_check` with a `source` parameter; make `write_audience_check` a thin wrapper that keeps its admin check and passes `'admin'`. Add `record_connected_audience_check` (service role; same lock order as Task 3). Run the pgTAP suite on the throwaway instance: `audience_checks` tests must still pass.

- [ ] **Step 6: Run everything.** `node --test src/lib/social-reads.test.ts` → PASS; pgTAP on the throwaway instance → PASS.

- [ ] **Step 7: Commit**

```bash
git add src/lib/social-reads.ts src/lib/social-reads.test.ts supabase/migrations/20261211100100_connected_audience_checks.sql supabase/tests/connected_audience_checks.test.sql
git commit -m "Read a connected TikTok account into audience checks"
```

---

### Task 9: Profile card and the "Update figures" action

**Pre-flight rulings (these override the text below):**

- Also wire two things the spec requires and the outline misses: (a) after a successful connect, the callback route runs a first read in `after()` (`ignoreDailyLimit: true`), failures swallowed and logged without tokens; (b) in `requestAudienceRecheckAction`, when the platform is TikTok and connected, read at once after the request is created (`ignoreDailyLimit: true`; the write answers the request). A failed read leaves the request open for an admin.
- Keep Disconnect reachable even when the creator removed or changed their TikTok handle (the connection and its tokens remain until disconnected).
- Disconnect calls `revokeAccess` best effort (get a token via `connectedAccessToken`; ignore failure), then deletes the connection.
- The Connect button also shows the case where the creator has no verified TikTok handle: say "Verify your TikTok handle first" instead of the button.

**Files:**
- Create: `src/app/(portal)/(influencer)/profile/social-connection.tsx` (client, the card)
- Modify: `src/app/(portal)/(influencer)/profile/page.tsx` (render it in the Platforms tab, the `#platforms` section, and load `ownSocialConnections()` in the existing `Promise.all`)
- Modify: `src/app/(portal)/(influencer)/profile/actions.ts` (two actions: `updateSocialFiguresAction`, `disconnectSocialAction`)
- Test: `src/lib/social-connect.test.ts` already covers the words (Task 2)

**Interfaces:**
- Consumes: `ownSocialConnections` (Task 6), `readTiktokAudience` (Task 8), `disconnectSocialConnection` (Task 6), `connectionStatusText` (Task 2).
- Produces: `updateSocialFiguresAction(): Promise<FormState>` and `disconnectSocialAction(): Promise<FormState>`. Both call `requireUser` and check the creator role first. Errors map to fixed words: `read_too_soon` → "You can update figures once a day.", `needs_reconnect` → "Reconnect TikTok to keep figures up to date.", otherwise "Something went wrong. Try again."

- [ ] **Step 1: Write the card.** A `Connect TikTok` link button (a plain `<a href="/api/connect/tiktok/start">`) when not connected; when connected: `connectionStatusText`, the handle, `lastReadAt` ("Last read 2 days ago" using the existing `formatDate`), "Update figures" and "Disconnect" buttons using the design system `Button`. Show the `?tiktok=` notice from the callback as a `FormMessage`. Use `Skeleton` in the page's Suspense fallback if the section is streamed (CLAUDE.md §4a).

- [ ] **Step 2: Wire the actions and the page.** Revalidate `/profile` after each action.

- [ ] **Step 3: Check the layout at 390px.** Use the local visual-check method from memory (headless Chrome with a session cookie) or say in the PR that it was not checked.

- [ ] **Step 4: Run lint and type-check.** `npm run lint` and `npx tsc --noEmit` → no errors in the changed files.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(portal)/(influencer)/profile"
git commit -m "Show the TikTok connection on the creator's profile"
```

---

### Task 10: Post links: matching submitted links to the creator's own videos

**Pre-flight rulings (these override the text below):**

- Counts are `bigint`, not `integer`.
- `record_post_snapshots(hire, rows)` also: locks the creator's `social_connections` row and refuses `no_connection` if it is gone (a disconnect during a read writes nothing); refuses `link_not_on_hire` for a row whose `url` is not among `hire_post_links(hire)`. Add pgTAP for both.
- Replace `connected_post_figures(campaign)` with `hire_post_figures(hires uuid[])`: `security definer`, granted to `authenticated`, returning the latest snapshot per `(engagement_id, post_id)` only for hires where the caller is the creator, the business, or an admin. Both the business results and the creator job page use it.
- `matchPosts` takes `(links, ownVideos: Map<string, TikTokVideo>)` as written.

**Files:**
- Create: `supabase/migrations/20261211100200_post_metric_snapshots.sql`
- Test: `supabase/tests/post_metric_snapshots.test.sql`
- Create: `src/lib/social-posts.ts` (pure matching)
- Test: `src/lib/social-posts.test.ts`

**Interfaces:**
- Produces (SQL):
  - table `public.post_metric_snapshots (id uuid pk, engagement_id uuid references engagements, platform social_platform, post_id text, url text, views integer, likes integer, comments integer, shares integer, read_at timestamptz, source text check (source = 'connected'))`, append-only (`reject_change`), RLS on with no policies.
  - `public.hire_post_links(hire uuid)`: service role only. Returns the distinct links from `submissions.links` and `checkpoint_evidence.links` for that hire.
  - `public.record_post_snapshots(hire uuid, rows jsonb)`: service role only. Refuses unless the hire is `in_progress`, `submitted` or `denied`. Inserts each row.
  - `public.connected_post_figures(campaign uuid)`: `security definer`, readable by the campaign's business and admins only, the same viewer rule as the campaign results loader. Returns the latest snapshot per `(engagement_id, post_id)`.
- Produces (TS): `matchPosts(links: string[], ownVideos: Map<string, TikTokVideo>): { matched: { url: string; video: TikTokVideo }[]; unmatched: string[] }`. Uses `tiktokVideoId` from Task 4. Pure.

- [ ] **Step 1: Write the failing unit test** (`social-posts.test.ts`):
  - a canonical link whose ID is in `ownVideos` is matched;
  - the same ID in a link on another host is not matched (it isn't a TikTok link);
  - an ID absent from `ownVideos` goes to `unmatched`;
  - a short link goes to `unmatched`;
  - duplicates in `links` are matched once.

- [ ] **Step 2: Run to verify it fails.** `node --test src/lib/social-posts.test.ts` → module not found.

- [ ] **Step 3: Implement `matchPosts`.**

- [ ] **Step 4: Write the pgTAP test:**
  - `record_post_snapshots` refused for a `funded` hire, accepted for `in_progress`;
  - a snapshot cannot be updated or deleted (`reject_change`);
  - `connected_post_figures` returns the latest reading per post, and nothing to a creator who isn't on the campaign;
  - `hire_post_links` is refused to `authenticated`.

- [ ] **Step 5: Write the migration and run both tests** on the throwaway instance and `node --test src/lib/social-posts.test.ts`. → PASS.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20261211100200_post_metric_snapshots.sql supabase/tests/post_metric_snapshots.test.sql src/lib/social-posts.ts src/lib/social-posts.test.ts
git commit -m "Match a creator's submitted posts to their own TikTok videos"
```

---

### Task 11: Reading post figures for a hire

**Pre-flight rulings (these override the text below):**

- Ownership uses `queryVideos` (Task 5), not a paged list: collect the distinct video ids from the hire's links with `tiktokVideoId`, query them in batches of 20, build the map from what comes back. TikTok's docs don't say whether a foreign or deleted id is omitted or fails the batch, so if a batch request is `refused`, retry its ids one at a time and treat each refused id as unmatched. `rate_limited` or `unavailable` returns `skipped: "unavailable"` and writes nothing. There is no 200-video cap.
- Tokens come from `connectedAccessToken` (Task 8). Do not duplicate the refresh logic.
- Follow the `deps` pattern for `readHirePosts` and `runSocialReads`; keep `matchPosts` pure.
- The `after()` call goes wherever the submit and checkpoint-evidence server actions are; its errors are caught and logged without tokens.

**Files:**
- Modify: `src/lib/social-posts.ts` (add the reader)
- Modify: `src/lib/social-posts.test.ts`
- Create: `src/app/api/cron/social-reads/route.ts`
- Modify: `vercel.json` (add `{ "path": "/api/cron/social-reads", "schedule": "0 4 * * *" }`)
- Create: `src/lib/db/social-posts.ts` (service role: `hireLinks`, `hireCreator`, `recordPostSnapshots`, the hires that are due)
- Modify: `src/app/(portal)/(influencer)/jobs/[id]/` submit and checkpoint-evidence actions: call `after(() => readHirePosts(engagementId))`

**Interfaces:**
- Produces:
  - `readHirePosts(engagementId: string, now: Date): Promise<{ read: number; unmatched: number; skipped: string | null }>`: loads the hire's links (`hire_post_links`), the creator's stored connection (`readStoredConnection`); if none, returns `skipped: "not_connected"` and writes nothing; refreshes tokens as in Task 8; lists the creator's videos (same 200-video cap); calls `matchPosts`; writes snapshots for matched links through `record_post_snapshots`; a `listVideos` error for one page stops the matching with `skipped: "unavailable"`, writes nothing for that run (Review Focus 4 is about a removed video, which is simply not in the list).
  - `runSocialReads(now: Date): Promise<{ hires: number; failed: number }>`: the daily job. Selects hires in `in_progress`, `submitted` or `denied` that have a connected creator; calls `readHirePosts` for each, one at a time, catching each failure so one does not stop the rest.

- [ ] **Step 1: Write the failing test** for `runSocialReads` with the collaborators injected: one hire failing does not stop the next; `skipped: "not_connected"` counts as neither read nor failed.

- [ ] **Step 2: Run to verify it fails.**

- [ ] **Step 3: Implement** `readHirePosts` and `runSocialReads`. The cron route is thin: `authorised(request)` from `src/app/api/cron/authorised.ts`, then `runSocialReads(new Date())`, returning 500 when `failed > 0` (the same convention as the other cron routes).

- [ ] **Step 4: Add `after()` calls.** Find the submit action and the checkpoint-evidence action (`grep -rn "submit_work\|submit_checkpoint" src`) and add `after(() => readHirePosts(engagementId, new Date()))` after the successful write, inside `next/server`'s `after`. A read failure must never fail the action (the same rule as `sendEmailsAfterResponse`).

- [ ] **Step 5: Run.** `node --test src/lib/social-posts.test.ts` → PASS; `npm run lint`; `npx tsc --noEmit`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/social-posts.ts src/lib/social-posts.test.ts src/lib/db/social-posts.ts src/app/api/cron/social-reads vercel.json "src/app/(portal)/(influencer)/jobs"
git commit -m "Read a hire's submitted posts from the creator's TikTok account"
```

---

### Task 12: Notifications for a connection that needs reconnecting

**Pre-flight rulings (these override the text below):**

- `notification_kind` is a Postgres enum. Follow the repo pattern in two migrations: `20261211100300_social_notification_kinds.sql` (`alter type public.notification_kind add value 'social_needs_reconnect';`) and `20261211100400_social_notifications.sql` (`create or replace` `mark_social_needs_reconnect` with the `public.notify` call, restating its grants). Notify only when the status actually changes from `connected`.

**Files:**
- Create: `supabase/migrations/20261211100300_social_notifications.sql`
- Modify: `src/lib/notifications.ts` (`describeNotification` case for `social_needs_reconnect`)
- Modify: `src/lib/notification-email.ts` (`EMAIL_POLICY`: `always`)
- Modify: `src/lib/notification-email-copy.ts` (`describeEmail` case)
- Test: the existing tests that require a case in both files (run them; no new file needed)

**Interfaces:**
- Uses: `public.mark_social_needs_reconnect` (created in Task 3, service role only). It sets `status = 'needs_reconnect'` and `last_error = reason`; this task makes it write one notification `social_needs_reconnect` to the creator (not an admin), following the existing notify helper (find its name with `grep -rn "create or replace function public.notify" supabase/migrations`).
- Words: "Your TikTok connection needs you" with one button to `/profile#platforms`. Neutral: "Reconnect TikTok to keep your figures up to date. Your campaigns and applications are not affected."

- [ ] **Step 1: Run the existing notification tests** to see the required cases: `node --test src/lib/notification-email*.test.ts src/lib/notifications.test.ts`. Expected: pass before the change.

- [ ] **Step 2: Widen the notification kinds** in this migration's check constraint (the kinds list lives in the notifications table). `mark_social_needs_reconnect` already exists from Task 3; it can now write the `social_needs_reconnect` row.

- [ ] **Step 3: Add the two cases** and `EMAIL_POLICY` entry.

- [ ] **Step 4: Run** the same tests → PASS (the "every emailed kind has copy" test now sees its case).

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261211100300_social_notifications.sql src/lib/notifications.ts src/lib/notification-email.ts src/lib/notification-email-copy.ts
git commit -m "Tell a creator when their TikTok connection needs reconnecting"
```

---

### Task 13: Campaign results: connected figures and the CSV source column

**Pre-flight rulings (these override the text below):**

- The outline's "replace the figures for the same URL" cannot work: self-reported figures are stored **per platform per hire**, not per URL (`latestFigures` in `src/lib/campaign-results.ts`). Rule instead: a hire's TikTok links are those among its report links where `tiktokVideoId` is not null, plus any link whose host is tiktok.com. If **every** TikTok link on the hire has a connected reading, the summed latest connected views, likes, comments and shares replace the TikTok platform's self-reported values for those four figures (platform name matched case-insensitively against `tiktok`; if no TikTok self-report exists, they are added). Otherwise totals stay self-reported. Other metrics and platforms are untouched.
- `campaignResults(hires)` takes the connected readings on each `PaidHire` as `connected: {url, views, likes, comments, shares, readAt}[]`. `ResultRow` gains `source: "connected" | "self-reported" | "mixed"` and `connectedPosts`. `mixed` means connected totals were applied alongside self-reported figures. The page lists each connected post with "Connected · read <time ago>".
- CSV: add a `Source` column (capitalised like the other headers).
- Readings come from `hire_post_figures` (Task 10).

**Files:**
- Modify: `src/lib/campaign-results.ts` (the row and CSV carry a `source` per post)
- Modify: `src/lib/campaign-results.test.ts`
- Modify: `src/lib/db/campaign-results.ts` (load `connected_post_figures` for the campaign)
- Modify: `src/app/(portal)/(business)/business/campaigns/[id]/page.tsx` (the "How creators are doing" section; the results CSV route)
- Modify: the creator's hire page (find it under `src/app/(portal)/(influencer)/jobs/[id]/`): a "Read from your account" or "Not matched to your connected account" line per link

**Interfaces:**
- Produces: `ResultRow` gains `connectedPosts: { url: string; views: number; likes: number; comments: number; shares: number; readAt: string }[]`. A connected post's figures replace the self-reported figures for the same URL: the self-reported `links` list keeps the URL, but its figures come from the connected read. Refunded hires stay out of totals (existing rule).
- CSV: new `source` column with `connected` or `self-reported`.

- [ ] **Step 1: Write the failing tests** in `campaign-results.test.ts`:
  - a connected post for a URL listed by the hire replaces the self-reported figures for that URL, and the row's `source` for it is `connected`;
  - a connected post whose URL the hire never submitted is ignored;
  - a refunded hire's connected posts are not in the totals;
  - the CSV header contains `source` and the connected row says `connected`.

- [ ] **Step 2: Run to verify they fail.** `node --test src/lib/campaign-results.test.ts`.

- [ ] **Step 3: Implement** the merge in the pure function, then the loader and the page. Keep the words "Connected · read <time ago>" in the page.

- [ ] **Step 4: Run** `node --test src/lib/campaign-results.test.ts` → PASS; the existing tests still pass; `npm run lint`; `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/campaign-results.ts src/lib/campaign-results.test.ts src/lib/db/campaign-results.ts "src/app/(portal)/(business)/business/campaigns/[id]" "src/app/(portal)/(influencer)/jobs"
git commit -m "Show connected post figures on campaign results"
```

---

### Task 14: Documentation, environment names and the TODO

**Pre-flight rulings (these override the text below):**

- Also record in `docs/TODO.md`: show "Connected" as the source wording on audience figures (today a connected check reads "Checked by Pitchype on …"); TikTok photo posts are not read (docs silent); web PKCE support is undocumented and TikTok web redirect URIs must be https, so the flow can't be tested on localhost.
- PROVIDERS.md: the redirect URI to register is `https://<NEXT_PUBLIC_APP_URL host>/api/connect/tiktok/callback`; four scopes.
- Add a short "Connected accounts" paragraph to CLAUDE.md §5 (under Audience check) and the `social_needs_reconnect` kind to §8.

**Files:**
- Modify: `docs/PROVIDERS.md` (a TikTok section: what it's used for, the boundary file, the env names, the dashboard setup, how to replace it; the cron row for `social-reads`)
- Modify: `.env.example` (`SOCIAL_TOKEN_KEY=`, `TIKTOK_CLIENT_KEY=`, `TIKTOK_CLIENT_SECRET=`, names only)
- Modify: `docs/TODO.md` §18 (tick the piece 2 items as built; the owner's app-review item stays open) and §22 (the connected-results item)
- Modify: `docs/creator-directory-decisions.md` if the decision summary belongs there (the audience check design says so, §8)

- [ ] **Step 1: Update `docs/PROVIDERS.md`.** Follow the Dojah section's shape: what calls it, the file, the env vars, dashboard setup, how to replace it.

- [ ] **Step 2: Update `.env.example`** with the three names and no values.

- [ ] **Step 3: Update `docs/TODO.md`.** Leave open: TikTok app review, the privacy policy and data-deletion page, and generating `SOCIAL_TOKEN_KEY` in each environment.

- [ ] **Step 4: Check nothing was missed.** `grep -rn "SOCIAL_TOKEN_KEY\|TIKTOK_CLIENT" src supabase .env.example docs` → each name appears in the code, the example and PROVIDERS.md.

- [ ] **Step 5: Commit**

```bash
git add docs/PROVIDERS.md .env.example docs/TODO.md docs/creator-directory-decisions.md
git commit -m "Document the TikTok connection and its environment names"
```

---

### Task 15: Whole-change verification and the review

**Pre-flight rulings (these override the text below):**

- Do **not** push or open a PR; the controller asks the owner first.
- pgTAP runs on a throwaway Supabase instance (Global Constraints).

- [ ] **Step 1: Run all unit tests.** `npm test` → all pass.
- [ ] **Step 2: Run lint and type-check.** `npm run lint` and `npx tsc --noEmit` → no errors.
- [ ] **Step 3: Regenerate the database types** (`npm run db:types`) against the throwaway instance and check the diff touches only the new tables and functions.
- [ ] **Step 4: Run every pgTAP suite on the throwaway instance.** Expect the existing audience, money and submission suites to pass unchanged.
- [ ] **Step 5: Exercise the flow in the sandbox.** Connect a TikTok test account, read figures, submit a link, run `/api/cron/social-reads` with `CRON_SECRET`, and see the connected figures on the campaign results. If the sandbox or the review is not available, say so in the PR and do not claim it works.
- [ ] **Step 6: Open the PR** with the spec and this plan linked, the migrations listed in order, the money and RLS risk stated (none to money; RLS default deny on the two new tables), and the flagged decisions: the 200-video cap, `video.list` matching instead of a per-ID query if TikTok's docs differ, and the `vitest` → `node:test` change.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
