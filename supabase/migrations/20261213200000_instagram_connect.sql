-- Instagram may be connected (design: docs/superpowers/plans/2026-12-13-instagram-connect.md).
-- The only platform-specific rule in the database is the connection table's
-- platform check; the figure functions and save_social_connection() take the
-- platform as an argument and name no platform, so they are unchanged.
--
-- Invariants this migration keeps, from 20261211100000 and 20261212100000:
--   1. One connection per creator and platform, and one creator per external
--      account (the existing keys); nothing here relaxes them.
--   2. A found post figure has its views; a miss has no counts; hidden counts
--      are null, never zero (post_metric_snapshots checks, untouched).
--   3. Nothing here touches the ledger, an engagement or a wallet.

alter table public.social_connections
  drop constraint social_connections_platform_check,
  add constraint social_connections_platform_check
    check (platform in ('tiktok', 'youtube', 'instagram'));
