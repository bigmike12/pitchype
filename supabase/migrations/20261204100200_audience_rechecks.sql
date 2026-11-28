-- Recheck requests for audience checks (20261204100000, 20261204100100;
-- design: docs/superpowers/specs/2026-11-27-audience-check-design.md §5.1, §5.5).
--
-- Invariants this migration protects:
--   1. A creator asks for a recheck only on a platform that has a check, with
--      at most one open request per platform (a unique index) and one request
--      per platform per 7 days, measured from the last request whatever
--      became of it.
--   2. Requests are written only by request_audience_recheck(),
--      write_audience_check() and the handle trigger; nobody writes the table
--      directly.
--   3. The next check on the request's handle answers it (status 'done', with
--      the check), and the creator is told exactly once: the flag notice when
--      the flag appeared or cleared, otherwise "recheck done" with the state.
--   4. A request belongs to its handle: changing or removing the handle
--      closes it, as it does the handle's verification.
--   5. Two checks on the same creator platform, or a check and a request,
--      can't interleave: each takes the creator's influencer_platforms row
--      for update. One lock order for every path: the platform's
--      audience_cutoffs row, then the creator's influencer_platforms row,
--      then recheck requests and verification requests. Each path takes a
--      leading part of that order or skips a step, never goes back:
--      set_audience_cutoff takes only the cut-off row; write_audience_check
--      and review_handle_verification take all three; request_audience_recheck
--      and a handle change (its triggers) take the platform row, then
--      requests. Because nobody holds a later lock while waiting for an
--      earlier one, no wait cycle can form, whatever the lock modes.

-- Requests --------------------------------------------------------------------------

create table public.audience_recheck_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.influencer_profiles (user_id) on delete cascade,
  platform public.social_platform not null,
  -- The handle the request was made on; the request ends if it changes.
  handle text not null,
  -- open: waiting for an admin. done: a check answered it. closed: the
  -- handle changed or the platform was removed first.
  status text not null default 'open',
  check_id uuid references public.audience_checks (id),
  created_at timestamptz not null default now(),
  finished_at timestamptz,

  constraint audience_recheck_requests_status_check
    check (status in ('open', 'done', 'closed')),
  constraint audience_recheck_requests_done_check
    check ((status = 'done') = (check_id is not null)),
  constraint audience_recheck_requests_finished_check
    check ((status = 'open') = (finished_at is null))
);

create unique index audience_recheck_requests_one_open
  on public.audience_recheck_requests (user_id, platform) where status = 'open';

create index audience_recheck_requests_latest_idx
  on public.audience_recheck_requests (user_id, platform, created_at desc);

-- The admin queue reads open requests oldest first.
create index audience_recheck_requests_open_idx
  on public.audience_recheck_requests (created_at) where status = 'open';

-- A creator asks for a recheck --------------------------------------------------------

create function public.request_audience_recheck(on_platform public.social_platform)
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

  -- Invariant 5: a check being written on this platform finishes first.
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

  if exists (
    select 1 from public.audience_recheck_requests r
     where r.user_id = creator and r.platform = on_platform and r.status = 'open'
  ) then
    raise exception 'recheck_open' using errcode = 'P0001';
  end if;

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

-- Writing a check, now answering a recheck ----------------------------------------
-- Same signature and checks as 20261204100100, with the platform row locked
-- (invariant 5) and the open request on the handle answered (invariant 3).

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
      perform public.notify(creator, 'audience_cleared', jsonb_build_object('platform', on_platform));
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

-- Changing or removing a handle closes its open request -------------------------------
-- Security definer: creators change their handles directly but can't write
-- requests.

create function public.influencer_platforms_close_rechecks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.audience_recheck_requests r
     set status = 'closed', finished_at = now()
   where r.user_id = old.user_id
     and r.platform = old.platform
     and r.handle = old.handle
     and r.status = 'open';
  return null;
end;
$$;

create trigger influencer_platforms_close_rechecks_on_handle_change
  after update of handle on public.influencer_platforms
  for each row when (old.handle is distinct from new.handle)
  execute function public.influencer_platforms_close_rechecks();

create trigger influencer_platforms_close_rechecks_on_delete
  after delete on public.influencer_platforms
  for each row execute function public.influencer_platforms_close_rechecks();

-- Reads -------------------------------------------------------------------------------

-- The calling creator's figures and flag on each of their platforms, with
-- whether a recheck is open and when they may ask again. 'none' when the
-- platform isn't verified or hasn't been checked.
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
  recheck_available_at timestamptz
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
    select pl.platform,
           pl.handle,
           coalesce(a.state, 'none'),
           a.median_views,
           a.post_count,
           a.follower_count,
           a.checked_at,
           exists (
             select 1 from public.audience_recheck_requests r
              where r.user_id = pl.user_id and r.platform = pl.platform and r.status = 'open'
           ),
           (select max(r.created_at) + interval '7 days'
              from public.audience_recheck_requests r
             where r.user_id = pl.user_id and r.platform = pl.platform)
      from public.influencer_platforms pl
      left join public.creator_audience a
        on a.user_id = pl.user_id and a.platform = pl.platform
     where pl.user_id = creator
     order by pl.platform;
end;
$$;

-- The admin's recheck queue: open requests, oldest first, with the latest
-- check's figures.
create function public.list_audience_rechecks()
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
     order by r.created_at, r.id;
end;
$$;

-- Every verified platform for admins to check, never-checked first, then the
-- oldest check first.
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

-- Reviewing a verification, now in the one lock order -------------------------------
-- Same signature, checks, errors and behaviour as 20261204100000. It takes
-- the locks in invariant 5's order: the cut-off row (for share), the
-- creator's platform row, then the verification request. Inside
-- write_audience_check the cut-off and platform rows are already this
-- transaction's, so taking them again waits for nobody.
create or replace function public.review_handle_verification(
  request_id uuid,
  approve boolean,
  follower_count integer default null,
  recent_views integer[] default null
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
    update public.verification_requests r
       set status = 'rejected', reviewed_by = admin_id, reviewed_at = now()
     where r.id = request_id;
    return;
  end if;

  if follower_count is null or follower_count < 0 then
    raise exception 'record the follower count you saw' using errcode = '22023';
  end if;

  update public.verification_requests r
     set status = 'revoked'
   where r.platform = req.platform
     and r.handle = req.handle
     and r.status = 'verified';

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

-- Function grants -------------------------------------------------------------------

-- write_audience_check keeps no grant to any role (20261204100000); restate it.
revoke all on function public.write_audience_check(uuid, public.social_platform, integer, integer[], uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.influencer_platforms_close_rechecks() from public, anon, authenticated;

revoke all on function public.request_audience_recheck(public.social_platform) from public, anon;
revoke all on function public.own_audience() from public, anon;
revoke all on function public.list_audience_rechecks() from public, anon;
revoke all on function public.list_verified_platforms(integer, integer) from public, anon;
-- create or replace keeps review_handle_verification's grants; restate them.
revoke all on function public.review_handle_verification(uuid, boolean, integer, integer[]) from public, anon;
grant execute on function public.review_handle_verification(uuid, boolean, integer, integer[]) to authenticated;
grant execute on function public.request_audience_recheck(public.social_platform) to authenticated;
grant execute on function public.own_audience() to authenticated;
grant execute on function public.list_audience_rechecks() to authenticated;
grant execute on function public.list_verified_platforms(integer, integer) to authenticated;

-- Table grants and row level security -----------------------------------------------

alter table public.audience_recheck_requests enable row level security;

revoke all on table public.audience_recheck_requests from anon, authenticated;
grant select on table public.audience_recheck_requests to authenticated;

create policy "Admins can see every recheck request"
  on public.audience_recheck_requests for select to authenticated
  using ((select public.current_user_role()) = 'admin');

create policy "Creators can see their own recheck requests"
  on public.audience_recheck_requests for select to authenticated
  using (user_id = (select public.current_user_id()));
