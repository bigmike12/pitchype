-- Fixes from the final review of the audience check (20261204100000 to
-- 20261204100400; design: docs/superpowers/specs/2026-11-27-audience-check-design.md).
--
-- Invariants this migration protects:
--   1. One follower count everywhere: own_audience() gives the creator the
--      verified count and its date from creator_platform_status (the newer of
--      the latest check and the verification), as every other reader sees it.
--   2. A notice about the flag says what happened, never more: audience_cleared
--      carries the state after ('fits' or 'not_enough_posts'), and a flag
--      notice caused by a cut-off change carries 'reason': 'cutoff', so a
--      creator is never told we looked at their posts again when we didn't.
--      Still exactly one notice per answered recheck, and never to the person
--      who acted.
--   3. The admin's verified-platforms list gives the latest check's own
--      follower count beside the effective one, so its share is the check's.
--   4. A recheck request belongs to the verification it was made under. Once
--      that verification ends (another account verified the handle, or the
--      handle was verified again), the request is stale: the reads treat it as
--      closed, and request_audience_recheck() closes it before its checks so
--      it can't block a new request.
--   5. The lock order of 20261204100200 (invariant 5) is unchanged: the
--      platform's audience_cutoffs row, then the creator's
--      influencer_platforms row, then recheck requests. Nothing here takes a
--      new lock.

-- Whether a request is still live (invariant 4) ------------------------------------

-- Live while the creator's current handle is the request's and is verified by
-- a verification made at or before the request. Internal: read by the
-- functions below, which run as their owner.
create function public.audience_recheck_live(
  creator uuid,
  on_platform public.social_platform,
  request_handle text,
  requested_at timestamptz
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from public.influencer_platforms pl
      join public.verification_requests v
        on v.user_id = pl.user_id
       and v.platform = pl.platform
       and v.handle = pl.handle
       and v.status = 'verified'
     where pl.user_id = creator
       and pl.platform = on_platform
       and pl.handle = request_handle
       and v.reviewed_at <= requested_at
  )
$$;

-- A creator asks for a recheck, closing a stale request first ----------------------
-- Same signature, checks and errors as 20261204100200.

create or replace function public.request_audience_recheck(on_platform public.social_platform)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  creator uuid := public.current_user_id();
  platform_handle text;
  current_state text;
  request_id uuid;
begin
  if creator is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'only creators ask for a recheck' using errcode = '42501';
  end if;

  -- A check being written on this platform finishes first.
  select pl.handle into platform_handle
    from public.influencer_platforms pl
   where pl.user_id = creator and pl.platform = on_platform
     for update;

  select a.state into current_state
    from public.creator_audience a
   where a.user_id = creator and a.platform = on_platform;
  if current_state is null or current_state = 'none' then
    raise exception 'not_checked' using errcode = 'P0001';
  end if;

  -- Invariant 4: a request made under a verification that has ended is closed
  -- here, so it can't hold the one open place. Lock order (invariant 5): the
  -- platform row is held above and requests come after it. The verification
  -- rows are only read: another account's review can revoke ours without
  -- this platform row, and if it commits after this read the request simply
  -- stays open until the next request closes it; the reads already treat it
  -- as closed. No new lock, so no new wait cycle.
  update public.audience_recheck_requests r
     set status = 'closed', finished_at = now()
   where r.user_id = creator
     and r.platform = on_platform
     and r.status = 'open'
     and not public.audience_recheck_live(r.user_id, r.platform, r.handle, r.created_at);

  if exists (
    select 1 from public.audience_recheck_requests r
     where r.user_id = creator and r.platform = on_platform and r.status = 'open'
  ) then
    raise exception 'recheck_open' using errcode = 'P0001';
  end if;

  -- Measured from the last request whatever became of it, a stale one too.
  if exists (
    select 1 from public.audience_recheck_requests r
     where r.user_id = creator
       and r.platform = on_platform
       and r.created_at > now() - interval '7 days'
  ) then
    raise exception 'recheck_too_soon' using errcode = 'P0001';
  end if;

  insert into public.audience_recheck_requests (user_id, platform, handle)
  values (creator, on_platform, platform_handle)
  returning id into request_id;

  return request_id;
end;
$$;

-- Writing a check, with the state in the clearing notice (invariant 2) ------------
-- Same signature, checks, locks and answering as 20261204100200. A check
-- answers any open request on the current, verified handle: it is a real look
-- at the views, whatever verification the request was made under.

create or replace function public.write_audience_check(
  creator uuid,
  on_platform public.social_platform,
  follower_count integer,
  recent_views integer[],
  actor uuid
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
    (user_id, platform, handle, follower_count, recent_views, median_views, checked_by)
  values
    (creator, on_platform, platform_handle, follower_count, recent_views,
     public.median_views(recent_views), actor)
  returning id into new_check_id;

  state_after := public.audience_state(follower_count, recent_views, cutoff_bps);

  update public.audience_recheck_requests r
     set status = 'done', check_id = new_check_id, finished_at = now()
   where r.user_id = creator
     and r.platform = on_platform
     and r.handle = platform_handle
     and r.status = 'open'
  returning r.id into answered_id;

  if creator is distinct from actor then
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
      -- say: the words differ (invariant 2).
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

-- Setting a cut-off, saying the cut-off did it (invariant 2) ------------------------
-- Same signature, checks and locks as 20261204100100.

create or replace function public.set_audience_cutoff(
  on_platform public.social_platform,
  min_views_bps integer
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  old_bps integer;
  changed record;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins set audience cut-offs' using errcode = '42501';
  end if;
  if on_platform is null then
    raise exception 'choose a platform' using errcode = '22023';
  end if;
  if set_audience_cutoff.min_views_bps is not null
     and set_audience_cutoff.min_views_bps not between 1 and 10000
  then
    raise exception 'a cut-off is from 1 to 10000 basis points' using errcode = '22023';
  end if;

  -- Every platform has a row from 20261204100000; a platform added to the
  -- enum later gets one here.
  insert into public.audience_cutoffs (platform) values (on_platform)
  on conflict (platform) do nothing;

  -- Held until commit, so checks on this platform wait.
  select c.min_views_bps into old_bps
    from public.audience_cutoffs c
   where c.platform = on_platform
     for update;

  update public.audience_cutoffs c
     set min_views_bps = set_audience_cutoff.min_views_bps,
         updated_by = admin_id,
         updated_at = now()
   where c.platform = on_platform;

  for changed in
    select a.user_id,
           ac.median_views,
           ac.follower_count,
           public.audience_state(ac.follower_count, ac.recent_views, old_bps) as state_before,
           public.audience_state(ac.follower_count, ac.recent_views, set_audience_cutoff.min_views_bps) as state_after
      from public.creator_audience a
      join public.audience_checks ac on ac.id = a.check_id
     where a.platform = on_platform
  loop
    continue when changed.user_id = admin_id;

    if changed.state_after = 'low_views' and changed.state_before <> 'low_views' then
      perform public.notify(
        changed.user_id,
        'audience_flagged',
        jsonb_build_object(
          'platform', on_platform,
          'median_views', changed.median_views,
          'follower_count', changed.follower_count,
          'reason', 'cutoff'
        )
      );
    elsif changed.state_before = 'low_views' and changed.state_after <> 'low_views' then
      perform public.notify(
        changed.user_id,
        'audience_cleared',
        jsonb_build_object('platform', on_platform, 'state', changed.state_after, 'reason', 'cutoff')
      );
    end if;
  end loop;
end;
$$;

-- The creator's own figures, with the effective verified count (invariant 1) -------
-- The columns of 20261204100200 plus the verified count and its date; an open
-- request that has gone stale is not open (invariant 4).

drop function public.own_audience();

create function public.own_audience()
returns table (
  platform public.social_platform,
  handle text,
  state text,
  median_views integer,
  post_count integer,
  follower_count integer,
  checked_at timestamptz,
  recheck_open boolean,
  recheck_available_at timestamptz,
  verified_follower_count integer,
  verified_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  creator uuid := public.current_user_id();
begin
  if creator is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'only creators have their own audience figures' using errcode = '42501';
  end if;

  return query
    select s.platform,
           s.handle,
           s.audience_state,
           s.median_views,
           s.audience_post_count,
           s.audience_follower_count,
           s.audience_checked_at,
           exists (
             select 1 from public.audience_recheck_requests r
              where r.user_id = s.user_id
                and r.platform = s.platform
                and r.status = 'open'
                and public.audience_recheck_live(r.user_id, r.platform, r.handle, r.created_at)
           ),
           (select max(r.created_at) + interval '7 days'
              from public.audience_recheck_requests r
             where r.user_id = s.user_id and r.platform = s.platform),
           s.verified_follower_count,
           s.verified_at
      from public.creator_platform_status s
     where s.user_id = creator
     order by s.platform;
end;
$$;

-- The admin's recheck queue, without stale requests (invariant 4) -------------------
-- Same columns as 20261204100200.

create or replace function public.list_audience_rechecks()
returns table (
  request_id uuid,
  requested_at timestamptz,
  user_id uuid,
  display_name text,
  slug text,
  platform public.social_platform,
  handle text,
  follower_count integer,
  median_views integer,
  post_count integer,
  checked_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.current_user_id() is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins see the recheck queue' using errcode = '42501';
  end if;

  return query
    select r.id,
           r.created_at,
           r.user_id,
           p.display_name,
           p.slug,
           r.platform,
           r.handle,
           a.follower_count,
           a.median_views,
           a.post_count,
           a.checked_at
      from public.audience_recheck_requests r
      join public.influencer_profiles p on p.user_id = r.user_id
      left join public.creator_audience a
        on a.user_id = r.user_id and a.platform = r.platform and a.handle = r.handle
     where r.status = 'open'
       and public.audience_recheck_live(r.user_id, r.platform, r.handle, r.created_at)
     order by r.created_at, r.id;
end;
$$;

-- Verified platforms, with the check's own follower count (invariant 3) -------------
-- The columns of 20261204100200 plus audience_follower_count.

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
  total_count bigint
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
           count(*) over ()
      from public.creator_platform_status s
      join public.influencer_profiles p on p.user_id = s.user_id
     where s.verified
     order by s.audience_checked_at asc nulls first, s.verified_at, s.user_id, s.platform
     limit page_size
    offset page_offset;
end;
$$;

-- Function grants -------------------------------------------------------------------

revoke all on function public.audience_recheck_live(uuid, public.social_platform, text, timestamptz)
  from public, anon, authenticated, service_role;
-- write_audience_check keeps no grant to any role (20261204100000); restate it.
revoke all on function public.write_audience_check(uuid, public.social_platform, integer, integer[], uuid)
  from public, anon, authenticated, service_role;

-- create or replace keeps grants and drop loses them; restate every one.
revoke all on function public.request_audience_recheck(public.social_platform) from public, anon;
revoke all on function public.set_audience_cutoff(public.social_platform, integer) from public, anon;
revoke all on function public.own_audience() from public, anon;
revoke all on function public.list_audience_rechecks() from public, anon;
revoke all on function public.list_verified_platforms(integer, integer) from public, anon;
grant execute on function public.request_audience_recheck(public.social_platform) to authenticated;
grant execute on function public.set_audience_cutoff(public.social_platform, integer) to authenticated;
grant execute on function public.own_audience() to authenticated;
grant execute on function public.list_audience_rechecks() to authenticated;
grant execute on function public.list_verified_platforms(integer, integer) to authenticated;
