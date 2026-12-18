-- Correcting a connected verification that is wrong (owner's decision
-- 2026-12-13, with 20261213300000: an approval never takes a connected badge).
--
-- Signing in proves control of an account, so a connected verification is
-- ended only by an admin, with a written reason, through this process:
--
--   1. correct_connected_verification() revokes it, writes moderation_events
--      and tells the creator. The revoked row keeps the correction on itself
--      (corrected_at, corrected_by, correction_reason); no new table.
--   2. The correction also removes the creator's connection for that platform.
--      While it stands, save_social_connection() refuses that creator and
--      handle ('connection_corrected'), review_handle_verification() refuses
--      to approve their bio-code request ('correction_in_force'), and
--      verify_by_connection() verifies nothing, so neither signing in again nor
--      a bio code can undo it. The rightful owner can connect the account, or
--      be verified by bio code.
--   3. lift_connection_correction() ends the block, with a written reason,
--      records it and tells the creator they can verify by connecting again.
--      It verifies nothing itself.
--
-- Lock order, as the other verification functions: the creator's
-- influencer_platforms row, then verification_requests rows.

alter table public.verification_requests
  add column corrected_at timestamptz,
  add column corrected_by uuid references public.users (id) on delete set null,
  add column correction_reason text,
  add column correction_lifted_at timestamptz,
  add column correction_lifted_by uuid references public.users (id) on delete set null,
  add column correction_lift_reason text;

alter table public.verification_requests
  add constraint verification_requests_correction_check
  check (
    (corrected_at is null
      and correction_reason is null
      and correction_lifted_at is null
      and correction_lift_reason is null)
    or (corrected_at is not null
      and status = 'revoked'
      and source = 'connected'
      and correction_reason is not null
      and (correction_lifted_at is null) = (correction_lift_reason is null))
  );

-- Verifying by connecting (replaces 20261212100100's: the block is new) -------------

create or replace function public.verify_by_connection(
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
  -- An admin corrected this creator's connected verification of this handle
  -- and has not lifted it: connecting verifies nothing, so signing in again
  -- cannot undo the correction. The connection itself is still saved.
  if exists (
    select 1 from public.verification_requests v
     where v.user_id = creator and v.platform = on_platform
       and v.handle = verify_by_connection.handle
       and v.corrected_at is not null and v.correction_lifted_at is null
  ) then
    return;
  end if;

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

-- Correcting ----------------------------------------------------------------------

create function public.correct_connected_verification(
  request_id uuid,
  reason text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  clean_reason text := btrim(reason);
  req_user uuid;
  req_platform public.social_platform;
  req public.verification_requests;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins correct verifications' using errcode = '42501';
  end if;
  if clean_reason is null or char_length(clean_reason) not between 2 and 200 then
    raise exception 'give a reason of 2 to 200 characters' using errcode = '22023';
  end if;

  select r.user_id, r.platform into req_user, req_platform
    from public.verification_requests r
   where r.id = request_id;
  if not found then
    raise exception 'no such verification' using errcode = 'P0002';
  end if;

  perform 1
     from public.influencer_platforms pl
    where pl.user_id = req_user and pl.platform = req_platform
      for update;

  select * into req
    from public.verification_requests r
   where r.id = request_id
     for update;
  if req.status <> 'verified' or req.source <> 'connected' then
    raise exception 'no such verification' using errcode = 'P0002';
  end if;

  update public.verification_requests r
     set status = 'revoked',
         corrected_at = now(),
         corrected_by = admin_id,
         correction_reason = clean_reason
   where r.id = request_id;

  -- The account the creator connected is, by this correction, not theirs to
  -- hold: removing the connection also frees it for its rightful owner, whom
  -- save_social_connection() would otherwise refuse as account_connected_elsewhere.
  delete from public.social_connections c
   where c.user_id = req.user_id and c.platform = req.platform;

  insert into public.moderation_events (user_id, kind, actor_id, reason)
  values (req.user_id, 'connected_verification_corrected', admin_id, clean_reason);

  perform public.notify(req.user_id, 'connected_verification_corrected',
    jsonb_build_object('platform', req.platform, 'handle', req.handle, 'note', clean_reason));
end;
$$;

-- Lifting -------------------------------------------------------------------------

create function public.lift_connection_correction(
  request_id uuid,
  reason text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  clean_reason text := btrim(reason);
  req_user uuid;
  req_platform public.social_platform;
  req public.verification_requests;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins lift corrections' using errcode = '42501';
  end if;
  if clean_reason is null or char_length(clean_reason) not between 2 and 200 then
    raise exception 'give a reason of 2 to 200 characters' using errcode = '22023';
  end if;

  select r.user_id, r.platform into req_user, req_platform
    from public.verification_requests r
   where r.id = request_id;
  if not found then
    raise exception 'no such correction' using errcode = 'P0002';
  end if;

  perform 1
     from public.influencer_platforms pl
    where pl.user_id = req_user and pl.platform = req_platform
      for update;

  select * into req
    from public.verification_requests r
   where r.id = request_id
     for update;
  if req.corrected_at is null or req.correction_lifted_at is not null then
    raise exception 'no such correction' using errcode = 'P0002';
  end if;

  update public.verification_requests r
     set correction_lifted_at = now(),
         correction_lifted_by = admin_id,
         correction_lift_reason = clean_reason
   where r.id = request_id;

  insert into public.moderation_events (user_id, kind, actor_id, reason)
  values (req.user_id, 'connected_verification_restored', admin_id, clean_reason);

  perform public.notify(req.user_id, 'connected_verification_restored',
    jsonb_build_object('platform', req.platform, 'handle', req.handle, 'note', clean_reason));
end;
$$;

-- Corrections in force, for the admin list ------------------------------------------

create function public.list_connection_corrections()
returns table (
  request_id uuid,
  user_id uuid,
  display_name text,
  slug text,
  platform public.social_platform,
  handle text,
  reason text,
  corrected_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.current_user_id() is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins list corrections' using errcode = '42501';
  end if;

  return query
    select r.id, r.user_id, p.display_name, p.slug, r.platform, r.handle,
           r.correction_reason, r.corrected_at
      from public.verification_requests r
      join public.influencer_profiles p on p.user_id = r.user_id
     where r.corrected_at is not null and r.correction_lifted_at is null
     order by r.corrected_at desc;
end;
$$;

-- Verified platforms: which verification, and where it came from ------------------------

drop function public.list_verified_platforms(integer, integer);

create function public.list_verified_platforms(
  page_size integer default 50,
  page_offset integer default 0
)
returns table (
  user_id uuid,
  display_name text,
  slug text,
  platform public.social_platform,
  handle text,
  verified_follower_count integer,
  state text,
  median_views integer,
  audience_follower_count integer,
  checked_at timestamptz,
  total_count bigint,
  verification_id uuid,
  verification_source text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.current_user_id() is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins list verified platforms' using errcode = '42501';
  end if;
  if page_size is null or page_size not between 1 and 200 then
    raise exception 'page size is from 1 to 200' using errcode = '22023';
  end if;
  if page_offset is null or page_offset < 0 then
    raise exception 'page offset is 0 or more' using errcode = '22023';
  end if;

  return query
    select s.user_id,
           p.display_name,
           p.slug,
           s.platform,
           s.handle,
           s.verified_follower_count,
           s.audience_state,
           s.median_views,
           s.audience_follower_count,
           s.audience_checked_at,
           count(*) over (),
           v.id,
           v.source
      from public.creator_platform_status s
      join public.influencer_profiles p on p.user_id = s.user_id
      join public.verification_requests v
        on v.user_id = s.user_id
       and v.platform = s.platform
       and v.handle = s.handle
       and v.status = 'verified'
     where s.verified
     order by s.audience_checked_at asc nulls first, s.verified_at, s.user_id, s.platform
     limit page_size
    offset page_offset;
end;
$$;

-- save_social_connection(): as 20261212100100, plus the refusal above -------------

create or replace function public.save_social_connection(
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

  -- An admin corrected this creator's connected verification of this handle
  -- and has not lifted it: nothing is saved, so the correction can't be
  -- undone by signing in again.
  if exists (
    select 1 from public.verification_requests v
     where v.user_id = creator and v.platform = on_platform
       and v.handle = platform_handle
       and v.corrected_at is not null and v.correction_lifted_at is null
  ) then
    raise exception 'connection_corrected' using errcode = 'P0001';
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

-- review_handle_verification(): as 20261213300000, plus the refusal above ------------

create or replace function public.review_handle_verification(
  request_id uuid,
  approve boolean,
  follower_count integer default null,
  recent_views integer[] default null,
  reject_reason text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  req_user uuid;
  req_platform public.social_platform;
  req public.verification_requests;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins review verifications' using errcode = '42501';
  end if;

  -- Which rows to lock. A request never changes creator or platform; its
  -- status is read again under the locks below.
  select r.user_id, r.platform into req_user, req_platform
    from public.verification_requests r
   where r.id = request_id;
  if not found then
    raise exception 'this request is not waiting for review' using errcode = 'P0002';
  end if;

  -- Invariant 5's order: the cut-off row, the platform row, the request.
  perform 1
     from public.audience_cutoffs c
    where c.platform = req_platform
      for share;

  perform 1
     from public.influencer_platforms pl
    where pl.user_id = req_user and pl.platform = req_platform
      for update;
  if not found then
    -- The creator removed the platform; its release trigger ended the request.
    raise exception 'this request is not waiting for review' using errcode = 'P0002';
  end if;

  select * into req
    from public.verification_requests r
   where r.id = request_id
     for update;
  if req.id is null or req.status <> 'pending' or req.submitted_at is null then
    raise exception 'this request is not waiting for review' using errcode = 'P0002';
  end if;

  if not approve then
    if reject_reason is null or char_length(btrim(reject_reason)) not between 3 and 300 then
      raise exception 'write the reason the creator will see' using errcode = '22023';
    end if;

    update public.verification_requests r
       set status = 'rejected',
           rejection_reason = btrim(reject_reason),
           reviewed_by = admin_id,
           reviewed_at = now()
     where r.id = request_id;
    return;
  end if;

  if follower_count is null or follower_count < 0 then
    raise exception 'record the follower count you saw' using errcode = '22023';
  end if;

  -- The requester's connected verification of this handle was corrected and the
  -- correction stands: a bio code is weaker proof of the same thing, so it
  -- cannot undo it. Lifting the correction is the way back.
  if exists (
    select 1 from public.verification_requests c
     where c.user_id = req.user_id and c.platform = req.platform
       and c.handle = req.handle
       and c.corrected_at is not null and c.correction_lifted_at is null
  ) then
    raise exception 'correction_in_force' using errcode = 'P0001';
  end if;

  -- A verification made by connecting the account is stronger evidence than a
  -- bio code, so an approval never takes its badge: one handle, one verified
  -- owner. If the connected owner is wrong, that is a dispute with its own
  -- record, not an approval. A connection that lands between this check and
  -- the update below is still never revoked (the update skips connected rows),
  -- and the one-verified-per-handle index then refuses the approval as a
  -- whole (23505), which the caller reads as the same refusal.
  perform 1
     from public.verification_requests r
    where r.platform = req.platform
      and r.handle = req.handle
      and r.status = 'verified'
      and r.source = 'connected'
      for update;
  if found then
    raise exception 'held_by_connection' using errcode = 'P0001';
  end if;

  update public.verification_requests r
     set status = 'revoked'
   where r.platform = req.platform
     and r.handle = req.handle
     and r.status = 'verified'
     and r.source <> 'connected';

  update public.verification_requests r
     set status = 'verified',
         follower_count_seen = follower_count,
         reviewed_by = admin_id,
         reviewed_at = now()
   where r.id = request_id;

  if recent_views is not null then
    perform public.write_audience_check(req.user_id, req.platform, follower_count, recent_views, admin_id);
  end if;
end;
$$;

-- Grants --------------------------------------------------------------------------

revoke all on function public.verify_by_connection(uuid, public.social_platform, text, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.correct_connected_verification(uuid, text) from public, anon;
revoke all on function public.lift_connection_correction(uuid, text) from public, anon;
revoke all on function public.list_connection_corrections() from public, anon;
revoke all on function public.list_verified_platforms(integer, integer) from public, anon;
grant execute on function public.correct_connected_verification(uuid, text) to authenticated;
grant execute on function public.lift_connection_correction(uuid, text) to authenticated;
grant execute on function public.list_connection_corrections() to authenticated;
grant execute on function public.list_verified_platforms(integer, integer) to authenticated;
