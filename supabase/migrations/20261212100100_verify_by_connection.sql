-- Verification by connecting (design:
-- docs/superpowers/specs/2026-12-12-youtube-connect-design.md §5.6, decided by
-- the owner 2026-12-12).
--
-- Signing in with the platform proves the creator controls the account, so a
-- connection whose handle matches the profile's handle for that platform
-- verifies the handle: the same verification_requests row an admin's approval
-- writes, with the follower count the platform reported and source
-- 'connected'. Every reader of "verified" (the directory, "verified creators
-- only", audience checks) is unchanged.
--
-- Invariants this migration protects:
--   1. One verified account per platform and handle, as before: another
--      creator's verified handle refuses the connection, it never moves the
--      badge. The unique index is the backstop, and a unique_violation is
--      read as the same refusal.
--   2. A refused connection leaves no verification behind. Verifying happens
--      inside save_social_connection(), in the same call, so any raise rolls
--      back both.
--   3. Nothing but save_social_connection() can verify: verify_by_connection()
--      is granted to no role at all.
--   4. An existing verification for the handle is never replaced or touched,
--      so a bio-code verification keeps its admin and its count.
--   5. Lock order. The order is the creator's influencer_platforms row, then
--      verification_requests rows: a subsequence of review_handle_verification()'s
--      order (cut-off row, platform row, request), so the two cannot deadlock.
--      Nothing here takes the cut-off row, and the users row is never locked.

-- Where a verification came from -----------------------------------------------

alter table public.verification_requests
  add column source text not null default 'bio_code',
  add constraint verification_requests_source_check
    check (source in ('bio_code', 'connected'));

-- A verification still needs its count and its time. It also needs the admin
-- who made it, unless the platform's own sign-in did.
alter table public.verification_requests
  drop constraint verification_requests_verified_check;
alter table public.verification_requests
  add constraint verification_requests_verified_check
  check (status <> 'verified' or (
    follower_count_seen is not null
    and reviewed_at is not null
    and (reviewed_by is not null or source = 'connected')
  ));

-- Verifying -----------------------------------------------------------------------

-- Internal: called only by save_social_connection(), under its lock on the
-- creator's platform row. `handle` is the profile's handle, already matched
-- against the account's.
create function public.verify_by_connection(
  creator uuid,
  on_platform public.social_platform,
  handle text,
  followers integer
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  new_code text;
begin
  -- A verification for this handle already stands: leave it as it is, whoever
  -- made it and whatever is waiting.
  if exists (
    select 1 from public.verification_requests v
     where v.user_id = creator and v.platform = on_platform
       and v.handle = verify_by_connection.handle and v.status = 'verified'
  ) then
    return;
  end if;

  if exists (
    select 1 from public.verification_requests v
     where v.platform = on_platform
       and v.handle = verify_by_connection.handle and v.status = 'verified'
       and v.user_id <> creator
  ) then
    raise exception 'handle_verified_elsewhere' using errcode = 'P0001';
  end if;

  -- The code they were asked to put in their bio is no longer needed.
  update public.verification_requests v
     set status = 'expired'
   where v.user_id = creator and v.platform = on_platform and v.status = 'pending';

  loop
    new_code := public.new_verification_code();
    exit when not exists (select 1 from public.verification_requests v where v.code = new_code);
  end loop;

  begin
    -- No reviewer and no "approved" notice: verification_notify() fires only
    -- when a pending request is updated, and this row is never pending.
    insert into public.verification_requests
      (user_id, platform, handle, code, status, source, submitted_at,
       follower_count_seen, reviewed_at, expires_at)
    values
      (creator, on_platform, verify_by_connection.handle, new_code, 'verified', 'connected', now(),
       followers, now(), now());
  exception when unique_violation then
    -- Another creator was verified for this handle after the check above.
    raise exception 'handle_verified_elsewhere' using errcode = 'P0001';
  end;
end;
$$;

-- Connecting ------------------------------------------------------------------------

-- Replaces the nine-argument version (20261211100000): same checks and lock
-- order, no longer needing an admin-verified handle, and with the follower
-- count the platform reported (null when it didn't share one).
drop function public.save_social_connection(
  uuid, public.social_platform, text, text, text[], text, text, timestamptz, timestamptz);

create function public.save_social_connection(
  creator uuid,
  on_platform public.social_platform,
  account_id text,
  account_handle text,
  granted_scopes text[],
  access_enc text,
  refresh_enc text,
  access_expires timestamptz,
  refresh_expires timestamptz,
  account_followers integer
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  platform_handle text;
begin
  select pl.handle into platform_handle
    from public.influencer_platforms pl
   where pl.user_id = creator and pl.platform = on_platform
     for update;

  if platform_handle is null
     or lower(account_handle) is distinct from lower(platform_handle)
  then
    raise exception 'handle_mismatch' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.social_connections c
     where c.platform = on_platform
       and c.external_id = account_id
       and c.user_id <> creator
  ) then
    raise exception 'account_connected_elsewhere' using errcode = 'P0001';
  end if;

  -- A verification records the count the platform gave, so without one there
  -- is nothing to record: the connection is kept and the handle stays as it is.
  if account_followers is not null then
    perform public.verify_by_connection(creator, on_platform, platform_handle, account_followers);
  end if;

  -- Two creators saving the same account at once both pass the check above (they
  -- lock different rows); the unique key stops the second one here.
  begin
    insert into public.social_connections
      (user_id, platform, external_id, handle, scopes,
       access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at)
    values
      (creator, on_platform, account_id, platform_handle, coalesce(granted_scopes, '{}'),
       access_enc, refresh_enc, access_expires, refresh_expires)
    on conflict (user_id, platform) do update
      set external_id = excluded.external_id,
          handle = excluded.handle,
          scopes = excluded.scopes,
          status = 'connected',
          access_token_enc = excluded.access_token_enc,
          refresh_token_enc = excluded.refresh_token_enc,
          access_expires_at = excluded.access_expires_at,
          refresh_expires_at = excluded.refresh_expires_at,
          connected_at = now(),
          last_error = null;
  exception when unique_violation then
    raise exception 'account_connected_elsewhere' using errcode = 'P0001';
  end;
end;
$$;

-- Grants --------------------------------------------------------------------------------

revoke all on function public.verify_by_connection(uuid, public.social_platform, text, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.save_social_connection(
  uuid, public.social_platform, text, text, text[], text, text, timestamptz, timestamptz, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.save_social_connection(
  uuid, public.social_platform, text, text, text[], text, text, timestamptz, timestamptz, integer)
  to service_role;
