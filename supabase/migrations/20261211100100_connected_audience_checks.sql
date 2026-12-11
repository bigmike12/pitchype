-- Audience checks read from a connected account (design:
-- docs/superpowers/specs/2026-12-11-social-connect-design.md §5.3).
--
-- Invariants this migration protects:
--   1. Rows are still written only by write_audience_check(), which no role may
--      call. A check says 'connected' only when it came through
--      record_connected_audience_check(), which only the server may call.
--   2. Nothing is written once the creator has disconnected, even for a read
--      that started before they did: the connection row is locked and checked
--      in the same transaction as the write.
--   3. The handle TikTok gave must be the creator's platform handle, and that
--      handle must be verified (write_audience_check()'s rule).
--   4. A flag change or an answered recheck tells the creator although they are
--      the actor. An admin's own checks behave as before.
--   5. Lock order: the platform's audience_cutoffs row, the creator's
--      influencer_platforms row, the social_connections row, then recheck
--      requests. It extends the orders of 20261204100200 (cut-off, platform,
--      requests) and 20261211100000 (platform, connection). The users row is
--      never locked.
--   6. A connected read with fewer than 5 posts never replaces a low-views
--      flag: the creator chooses when it runs and which videos are public, so
--      it would be a way to shed the flag. Nothing is written and an open
--      recheck stays open for an admin. Admin checks are not limited.

-- A second source ----------------------------------------------------------------

alter table public.audience_checks
  drop constraint audience_checks_source_check,
  add constraint audience_checks_source_check check (source in ('admin', 'connected'));

-- The writer, told where the figures came from ------------------------------------
-- 20261204100500's function with check_source added. Dropped first: replacing
-- cannot add a parameter, and two versions would make a five-argument call
-- ambiguous. The default keeps record_audience_check() and
-- review_handle_verification() as they are.

drop function public.write_audience_check(uuid, public.social_platform, integer, integer[], uuid);

create function public.write_audience_check(
  creator uuid,
  on_platform public.social_platform,
  follower_count integer,
  recent_views integer[],
  actor uuid,
  check_source text default 'admin'
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  platform_handle text;
  new_check_id uuid;
  cutoff_bps integer;
  state_before text;
  state_after text;
  answered_id uuid;
  flag_changed boolean := false;
begin
  if follower_count is null or follower_count < 0 then
    raise exception 'follower count must be 0 or more' using errcode = '22023';
  end if;
  if recent_views is null
     or cardinality(recent_views) > 10
     or array_position(recent_views, null) is not null
     or not (0 <= all (recent_views))
  then
    raise exception 'enter up to 10 view counts, each 0 or more' using errcode = '22023';
  end if;

  -- Lock order (invariant 5): the cut-off row first, held until commit so a
  -- cut-off change waits for this check; then the creator's platform row.
  select c.min_views_bps into cutoff_bps
    from public.audience_cutoffs c
   where c.platform = on_platform
     for share;

  select pl.handle into platform_handle
    from public.influencer_platforms pl
   where pl.user_id = creator and pl.platform = on_platform
     for update;

  if platform_handle is null or not exists (
    select 1 from public.verification_requests v
     where v.user_id = creator
       and v.platform = on_platform
       and v.handle = platform_handle
       and v.status = 'verified'
  ) then
    raise exception 'not_verified' using errcode = 'P0001';
  end if;

  select a.state into state_before
    from public.creator_audience a
   where a.user_id = creator and a.platform = on_platform;

  insert into public.audience_checks
    (user_id, platform, handle, follower_count, recent_views, median_views, source, checked_by)
  values
    (creator, on_platform, platform_handle, follower_count, recent_views,
     public.median_views(recent_views), check_source, actor)
  returning id into new_check_id;

  state_after := public.audience_state(follower_count, recent_views, cutoff_bps);

  update public.audience_recheck_requests r
     set status = 'done', check_id = new_check_id, finished_at = now()
   where r.user_id = creator
     and r.platform = on_platform
     and r.handle = platform_handle
     and r.status = 'open'
  returning r.id into answered_id;

  -- On a connected read the creator is the actor, and still has to hear that a
  -- flag changed (design 2026-11-27 §5.7).
  if check_source = 'connected' or creator is distinct from actor then
    if state_after = 'low_views' and state_before is distinct from 'low_views' then
      flag_changed := true;
      perform public.notify(
        creator,
        'audience_flagged',
        jsonb_build_object(
          'platform', on_platform,
          'median_views', public.median_views(recent_views),
          'follower_count', follower_count
        )
      );
    elsif state_before = 'low_views' and state_after <> 'low_views' then
      flag_changed := true;
      -- 'fits', or 'not_enough_posts' when this check had too few posts to
      -- say: the words differ (invariant 2 of 20261204100500).
      perform public.notify(
        creator,
        'audience_cleared',
        jsonb_build_object('platform', on_platform, 'state', state_after)
      );
    end if;

    -- One notice per answered recheck: the flag notice already says it.
    if answered_id is not null and not flag_changed then
      perform public.notify(
        creator,
        'audience_recheck_done',
        jsonb_build_object('platform', on_platform, 'state', state_after)
      );
    end if;
  end if;

  return new_check_id;
end;
$$;

-- Recording a connected read ------------------------------------------------------

create function public.record_connected_audience_check(
  creator uuid,
  on_platform public.social_platform,
  account_handle text,
  follower_count integer,
  recent_views integer[]
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  platform_handle text;
begin
  -- Invariant 5. The writer takes the first two again, which it already holds.
  perform 1 from public.audience_cutoffs c
    where c.platform = on_platform
      for share;

  select pl.handle into platform_handle
    from public.influencer_platforms pl
   where pl.user_id = creator and pl.platform = on_platform
     for update;

  perform 1 from public.social_connections c
    where c.user_id = creator and c.platform = on_platform
      for update;
  if not found then
    raise exception 'no_connection' using errcode = 'P0001';
  end if;

  if platform_handle is null
     or lower(account_handle) is distinct from lower(platform_handle)
  then
    raise exception 'handle_changed' using errcode = 'P0001';
  end if;

  -- Invariant 6. The locks above hold the state still until the write.
  if cardinality(recent_views) < 5 and exists (
    select 1 from public.creator_audience a
     where a.user_id = creator and a.platform = on_platform and a.state = 'low_views'
  ) then
    raise exception 'too_few_to_clear' using errcode = 'P0001';
  end if;

  return public.write_audience_check(
    creator, on_platform, follower_count, recent_views, creator, 'connected');
end;
$$;

-- Function grants -----------------------------------------------------------------

-- No grant to any role: only other functions call the writer.
revoke all on function public.write_audience_check(
  uuid, public.social_platform, integer, integer[], uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.record_connected_audience_check(
  uuid, public.social_platform, text, integer, integer[])
  from public, anon, authenticated, service_role;
grant execute on function public.record_connected_audience_check(
  uuid, public.social_platform, text, integer, integer[])
  to service_role;
