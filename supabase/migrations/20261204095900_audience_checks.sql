-- Audience checks: an admin records a verified platform's follower count and
-- its recent posts' views, and the database decides whether the views are low
-- for that audience (design: docs/superpowers/specs/2026-11-27-audience-check-design.md).
--
-- Invariants this migration protects:
--   1. Checks are append-only. A recheck writes a new row and the latest one
--      counts; a trigger rejects update, delete and truncate for every role.
--   2. A check is written only by write_audience_check(), which has no grant:
--      record_audience_check() (an admin) and review_handle_verification()
--      call it. It is made only on the creator's current, verified handle.
--   3. A check belongs to (creator, platform, handle), not to one
--      verification. It applies while that handle is current and verified;
--      changing the handle stops it applying, and re-verifying the same
--      handle brings it back, so re-verifying never sheds a flag.
--   4. The state is computed on read from the latest check and the current
--      cut-off: the same figures always get the same answer. No cut-off set
--      means nothing on that platform is flagged.
--   5. The verified follower count is the newer of the latest applicable
--      check and the verification.

-- Checks ------------------------------------------------------------------------

create table public.audience_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.influencer_profiles (user_id) on delete cascade,
  platform public.social_platform not null,
  -- The handle the check was made on; the check applies only while this is
  -- the platform's current, verified handle.
  handle text not null,
  follower_count integer not null,
  -- Views of up to 10 recent posts of the platform's counted format from the
  -- last 90 days, newest first. Fewer than 5 is "not enough recent posts".
  recent_views integer[] not null,
  -- Stored so lists don't recompute it; null when no views were entered.
  median_views integer,
  -- 'connected' arrives with platform connections (piece 2 of the design).
  source text not null default 'admin',
  checked_by uuid not null references public.users (id),
  created_at timestamptz not null default now(),

  constraint audience_checks_follower_count_check
    check (follower_count >= 0),
  constraint audience_checks_recent_views_check
    check (
      cardinality(recent_views) <= 10
      and array_position(recent_views, null) is null
      and 0 <= all (recent_views)
    ),
  constraint audience_checks_median_check
    check ((median_views is null) = (cardinality(recent_views) = 0)),
  constraint audience_checks_source_check
    check (source = 'admin')
);

create index audience_checks_latest_idx
  on public.audience_checks (user_id, platform, handle, created_at desc);

create trigger audience_checks_append_only
  before update or delete on public.audience_checks
  for each row execute function public.reject_change('audience_checks_append_only');

create trigger audience_checks_no_truncate
  before truncate on public.audience_checks
  for each statement execute function public.reject_change('audience_checks_append_only');

-- Cut-offs ----------------------------------------------------------------------
-- One row per platform: the lowest median views, in basis points of
-- followers, that still fits. Null until an admin picks a value from real
-- checks, so nothing is flagged on a guess.

create table public.audience_cutoffs (
  platform public.social_platform primary key,
  min_views_bps integer,
  updated_by uuid references public.users (id),
  updated_at timestamptz not null default now(),

  constraint audience_cutoffs_min_views_bps_check
    check (min_views_bps between 1 and 10000)
);

insert into public.audience_cutoffs (platform)
select p from unnest(enum_range(null::public.social_platform)) as p;

-- The rules -----------------------------------------------------------------------

-- Median, not average: one viral post can't hide a dead account and one flop
-- can't sink a good one. An even count takes the floor of the middle two.
create function public.median_views(views integer[])
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when n = 0 then null
    when n % 2 = 1 then sorted[(n + 1) / 2]
    else floor((sorted[n / 2]::numeric + sorted[n / 2 + 1]) / 2)::integer
  end
  from (
    select coalesce(array_agg(v order by v), '{}') as sorted, count(*)::integer as n
      from unnest(views) as v
  ) as s
$$;

-- 'low_views' when median / followers is below the cut-off, compared as
-- median × 10000 < cutoff × followers in bigint so nothing rounds or
-- overflows. A follower count of 0 never flags.
create function public.audience_state(follower_count integer, views integer[], cutoff_bps integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(cardinality(views), 0) < 5 then 'not_enough_posts'
    when follower_count = 0 or cutoff_bps is null then 'fits'
    when public.median_views(views)::bigint * 10000 < cutoff_bps::bigint * follower_count then 'low_views'
    else 'fits'
  end
$$;

-- The latest check on each platform's current, verified handle. Internal:
-- read by creator_platform_status and the functions built on it.
create view public.creator_audience
with (security_invoker = true) as
  select pl.user_id,
         pl.platform,
         pl.handle,
         c.id as check_id,
         c.follower_count,
         c.median_views,
         cardinality(c.recent_views) as post_count,
         c.created_at as checked_at,
         case
           when c.id is null then 'none'
           else public.audience_state(c.follower_count, c.recent_views, cut.min_views_bps)
         end as state
    from public.influencer_platforms pl
    join public.verification_requests v
      on v.user_id = pl.user_id
     and v.platform = pl.platform
     and v.handle = pl.handle
     and v.status = 'verified'
    left join public.audience_cutoffs cut on cut.platform = pl.platform
    left join lateral (
      select ac.*
        from public.audience_checks ac
       where ac.user_id = pl.user_id
         and ac.platform = pl.platform
         and ac.handle = pl.handle
       order by ac.created_at desc
       limit 1
    ) c on true;

-- Same columns as before, in the same order, with the audience appended.
-- The verified count, its time and the range come from whichever is newer:
-- the latest applicable check or the verification. A check made after
-- verifying is the truest count; re-verifying later at a new count replaces
-- it until the next check. A tie goes to the check.
create or replace view public.creator_platform_status
with (security_invoker = true) as
  select pl.user_id,
         pl.platform,
         pl.handle,
         pl.follower_range as self_reported_range,
         pl.followers_updated_at,
         v.id is not null as verified,
         case
           when a.check_id is not null and a.checked_at >= v.reviewed_at then a.follower_count
           else v.follower_count_seen
         end as verified_follower_count,
         case
           when a.check_id is not null and a.checked_at >= v.reviewed_at then a.checked_at
           else v.reviewed_at
         end as verified_at,
         case
           when a.check_id is not null and a.checked_at >= v.reviewed_at
             then public.follower_range_for(a.follower_count)
           when v.id is not null then public.follower_range_for(v.follower_count_seen)
           else pl.follower_range
         end as effective_range,
         coalesce(a.state, 'none') as audience_state,
         a.median_views,
         a.post_count as audience_post_count,
         a.follower_count as audience_follower_count,
         a.checked_at as audience_checked_at
    from public.influencer_platforms pl
    left join public.verification_requests v
      on v.user_id = pl.user_id
     and v.platform = pl.platform
     and v.handle = pl.handle
     and v.status = 'verified'
    left join public.creator_audience a
      on a.user_id = pl.user_id
     and a.platform = pl.platform;

-- Writing a check -------------------------------------------------------------------

-- The one place a check row is written. Internal: no role may call it.
-- Validates the figures and takes the handle from the creator's current,
-- verified platform, never from the caller.
create function public.write_audience_check(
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
  verified_handle text;
  check_id uuid;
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

  select pl.handle into verified_handle
    from public.influencer_platforms pl
    join public.verification_requests v
      on v.user_id = pl.user_id
     and v.platform = pl.platform
     and v.handle = pl.handle
     and v.status = 'verified'
   where pl.user_id = creator and pl.platform = on_platform;
  if verified_handle is null then
    raise exception 'not_verified' using errcode = 'P0001';
  end if;

  insert into public.audience_checks
    (user_id, platform, handle, follower_count, recent_views, median_views, checked_by)
  values
    (creator, on_platform, verified_handle, follower_count, recent_views,
     public.median_views(recent_views), actor)
  returning id into check_id;

  return check_id;
end;
$$;

-- An admin looked at the creator's public profile and records what they saw.
create function public.record_audience_check(
  creator uuid,
  on_platform public.social_platform,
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
  admin_id uuid := public.current_user_id();
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins record audience checks' using errcode = '42501';
  end if;
  return public.write_audience_check(creator, on_platform, follower_count, recent_views, admin_id);
end;
$$;

-- Verification review gains optional recent views, so verifying and checking
-- is one visit. The follower count is entered once and serves both.
-- Recreated from 20261109133549 with the new argument.
drop function public.review_handle_verification(uuid, boolean, integer);

create function public.review_handle_verification(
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
  req public.verification_requests;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins review verifications' using errcode = '42501';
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

revoke all on function public.median_views(integer[]) from public, anon, authenticated;
revoke all on function public.audience_state(integer, integer[], integer) from public, anon, authenticated;
revoke all on function public.write_audience_check(uuid, public.social_platform, integer, integer[], uuid)
  from public, anon, authenticated, service_role;

revoke all on function public.record_audience_check(uuid, public.social_platform, integer, integer[]) from public, anon;
revoke all on function public.review_handle_verification(uuid, boolean, integer, integer[]) from public, anon;
grant execute on function public.record_audience_check(uuid, public.social_platform, integer, integer[]) to authenticated;
grant execute on function public.review_handle_verification(uuid, boolean, integer, integer[]) to authenticated;

-- Table grants and row level security -----------------------------------------------

alter table public.audience_checks enable row level security;
alter table public.audience_cutoffs enable row level security;

revoke all on table public.audience_checks from anon, authenticated;
revoke all on table public.audience_cutoffs from anon, authenticated;
revoke all on table public.creator_audience from public, anon, authenticated;
-- create or replace view keeps the old grants; restate them to be sure.
revoke all on table public.creator_platform_status from public, anon, authenticated;

grant select on table public.audience_checks to authenticated;
grant select on table public.audience_cutoffs to authenticated;

create policy "Admins can see every audience check"
  on public.audience_checks for select to authenticated
  using ((select public.current_user_role()) = 'admin');

create policy "Creators can see their own audience checks"
  on public.audience_checks for select to authenticated
  using (user_id = (select public.current_user_id()));

create policy "Admins can see the audience cut-offs"
  on public.audience_cutoffs for select to authenticated
  using ((select public.current_user_role()) = 'admin');
