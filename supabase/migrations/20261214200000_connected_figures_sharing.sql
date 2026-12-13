-- Who may see what a platform's API gave us (docs/app-review-audit.md §6 and
-- §9.1; owner's decision 2026-12-13).
--
-- Invariants this migration protects:
--   1. Figures read through a platform's API (a connected audience check, a
--      follower count recorded by a connection, a post's counts) reach a
--      business only when the platform allows it and the creator has said yes:
--        - YouTube: never. Google allows its data to be shown only to the
--          creator (and agents they approve), so a business sees none of it.
--        - TikTok and Instagram: only to a business that has an application or
--          hire with the creator, and only when the creator turned on
--          sharing for that connection (sharing_consent_at, set by the creator
--          on the Platforms tab, gone when they disconnect).
--      The creator and admins always see their own and all figures.
--      Figures an admin recorded from a public profile are not API data and
--      are untouched.
--   2. The mask lives in one place per output: creator_platform_status_shown
--      for what a business reads about a creator, hire_post_figures() for post
--      counts. Notices, eligibility and the creator's own page keep reading the
--      unmasked data.
--   3. A low-views flag is information for a business, never a gate:
--      campaign_problems() no longer returns low_views. The views_fit_only
--      column stays (it is on hosted databases) but nothing reads it.
--   4. A rate per 1,000 followers is never shown from a partial follower count:
--      if any verified platform's count is hidden from the viewer, there is no
--      rate.

-- The creator's say ------------------------------------------------------------------

alter table public.social_connections
  add column sharing_consent_at timestamptz;

create function public.set_social_sharing(
  creator uuid,
  on_platform public.social_platform,
  allow boolean
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.social_connections c
     set sharing_consent_at = case when allow then coalesce(c.sharing_consent_at, now()) end
   where c.user_id = creator and c.platform = on_platform;
  return found;
end;
$$;

revoke all on function public.set_social_sharing(uuid, public.social_platform, boolean)
  from public, anon, authenticated;
grant execute on function public.set_social_sharing(uuid, public.social_platform, boolean)
  to service_role;

drop function public.own_social_connections();

create function public.own_social_connections()
returns table (
  platform public.social_platform,
  handle text,
  scopes text[],
  status text,
  connected_at timestamptz,
  last_read_at timestamptz,
  last_error text,
  sharing boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.platform, c.handle, c.scopes, c.status, c.connected_at, c.last_read_at, c.last_error,
         c.sharing_consent_at is not null
    from public.social_connections c
   where c.user_id = public.current_user_id()
   order by c.platform
$$;

revoke all on function public.own_social_connections()
  from public, anon, authenticated, service_role;
grant execute on function public.own_social_connections() to authenticated;

-- Who may see a connection's API figures ----------------------------------------------

create function public.api_figures_visible(creator uuid, on_platform public.social_platform)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (select public.current_user_id()) = creator
      or (select public.current_user_role()) = 'admin' then true
    when on_platform = 'youtube' then false
    when (select public.current_user_role()) is distinct from 'business' then false
    else exists (
           select 1 from public.social_connections c
            where c.user_id = creator
              and c.platform = on_platform
              and c.sharing_consent_at is not null)
         and exists (
           select 1
             from public.applications a
             join public.campaigns k on k.id = a.campaign_id
            where a.creator_id = creator
              and k.business_id = (select public.current_user_id())
              and a.status in ('submitted', 'shortlisted', 'approved'))
  end
$$;

revoke all on function public.api_figures_visible(uuid, public.social_platform)
  from public, anon, authenticated;

-- Which figures came from a connection ---------------------------------------------------

create or replace view public.creator_audience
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
         end as state,
         c.source as check_source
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
         a.checked_at as audience_checked_at,
         -- Whether the count and range above came from a connection's API read.
         case
           when a.check_id is not null and a.checked_at >= v.reviewed_at
             then a.check_source = 'connected'
           else coalesce(v.source = 'connected', false)
         end as figures_from_connection,
         coalesce(a.check_source = 'connected', false) as audience_from_connection
    from public.influencer_platforms pl
    left join public.verification_requests v
      on v.user_id = pl.user_id
     and v.platform = pl.platform
     and v.handle = pl.handle
     and v.status = 'verified'
    left join public.creator_audience a
      on a.user_id = pl.user_id
     and a.platform = pl.platform;

-- What a business reads about a creator: the same columns, with API figures masked
-- unless the viewer may see them. A hidden count falls back to the creator's own
-- range, and a hidden audience reads as "no check".
create view public.creator_platform_status_shown
with (security_invoker = true) as
  select s.user_id,
         s.platform,
         s.handle,
         s.self_reported_range,
         s.followers_updated_at,
         s.verified,
         case when m.figures_hidden then null else s.verified_follower_count end as verified_follower_count,
         case when m.figures_hidden then null else s.verified_at end as verified_at,
         case when m.figures_hidden then s.self_reported_range else s.effective_range end as effective_range,
         case when m.audience_hidden then 'none' else s.audience_state end as audience_state,
         case when m.audience_hidden then null else s.median_views end as median_views,
         case when m.audience_hidden then null else s.audience_post_count end as audience_post_count,
         case when m.audience_hidden then null else s.audience_follower_count end as audience_follower_count,
         case when m.audience_hidden then null else s.audience_checked_at end as audience_checked_at
    from public.creator_platform_status s
    cross join lateral (
      select not public.api_figures_visible(s.user_id, s.platform) as hidden
    ) vis
    cross join lateral (
      select s.figures_from_connection and vis.hidden as figures_hidden,
             s.audience_from_connection and vis.hidden as audience_hidden
    ) m;

revoke all on table public.creator_platform_status_shown from public, anon, authenticated;

-- What businesses read ---------------------------------------------------------------------

create or replace function public.creator_platforms_json(creator uuid, with_handles boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'platform', s.platform,
        'handle', case when with_handles then s.handle end,
        'follower_range', s.effective_range,
        'followers_updated_at', s.followers_updated_at,
        'verified', s.verified,
        'verified_follower_count', s.verified_follower_count,
        'verified_at', s.verified_at,
        'audience', case
          when not with_handles then null
          when s.audience_state = 'none' then jsonb_build_object('state', s.audience_state)
          else jsonb_build_object(
            'state', s.audience_state,
            'median_views', s.median_views,
            'post_count', s.audience_post_count,
            'follower_count', s.audience_follower_count,
            'checked_at', s.audience_checked_at
          )
        end
      )
      order by s.platform
    ),
    '[]'::jsonb
  )
  from public.creator_platform_status_shown s
  where s.user_id = creator
$$;

-- Search reads the same masked figures, so a business can not filter by a figure it can not see.
create or replace function public.search_creators(
  niche_slug text default null,
  on_platform public.social_platform default null,
  min_followers public.follower_range default null,
  in_state text default null,
  max_rate_kobo bigint default null,
  page_size integer default 24,
  page_offset integer default 0,
  search text default null,
  sort text default 'newest',
  hide_low_views boolean default false
)
returns table (
  media_key uuid,
  slug text,
  display_name text,
  photo_version integer,
  cover_version integer,
  state text,
  city text,
  niches text[],
  bio text,
  platforms jsonb,
  starting_rate_kobo bigint,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  details boolean := public.viewer_sees_creator_details();
  pattern text := public.search_pattern(search);
  -- "@bayo.cooks" finds the handle bayo.cooks; only used for businesses and admins.
  handle_pattern text := public.search_pattern(ltrim(btrim(coalesce(search, '')), '@'));
begin
  -- Filtering by rate would reveal rates to people who can't see them.
  if max_rate_kobo is not null and not details then
    raise exception 'only businesses can filter by rate' using errcode = '42501';
  end if;
  -- So would filtering by views reveal flags.
  if hide_low_views and not details then
    raise exception 'only businesses can filter by views' using errcode = '42501';
  end if;
  if sort is null or sort not in ('newest', 'followers', 'verified') then
    raise exception 'unknown sort' using errcode = '22023';
  end if;

  return query
    select c.media_key,
           c.slug,
           c.display_name,
           c.photo_version,
           c.cover_version,
           c.state::text,
           c.city,
           c.niches,
           c.bio,
           public.creator_platforms_json(c.user_id, details),
           case when details then c.starting_rate_kobo end,
           count(*) over ()
      from public.listed_creators c
      -- The creator's biggest platform: the highest range, and at the same
      -- range a verified count before a self-reported one.
      left join lateral (
        select s.effective_range as top_range, s.verified as top_verified
          from public.creator_platform_status_shown s
         where s.user_id = c.user_id
         order by s.effective_range desc nulls last, s.verified desc
         limit 1
      ) best on true
     where (niche_slug is null or niche_slug = any (c.niches))
       and (in_state is null or c.state = in_state)
       and (max_rate_kobo is null or c.starting_rate_kobo <= max_rate_kobo)
       and (
         (on_platform is null and min_followers is null)
         or exists (
           select 1
             from public.creator_platform_status_shown s
            where s.user_id = c.user_id
              and (on_platform is null or s.platform = on_platform)
              and (min_followers is null or s.effective_range >= min_followers)
         )
       )
       -- A creator is hidden if any platform is flagged, or with a platform
       -- chosen, if that one is. No figures (none, not enough posts) never hides.
       and (
         not coalesce(hide_low_views, false)
         or not exists (
           select 1
             from public.creator_platform_status_shown s
            where s.user_id = c.user_id
              and s.audience_state = 'low_views'
              and (on_platform is null or s.platform = on_platform)
         )
       )
       and (
         pattern is null
         or c.display_name ilike pattern
         or c.city ilike pattern
         or c.state::text ilike pattern
         or exists (
           select 1 from public.niches n
            where n.slug = any (c.niches) and n.name ilike pattern
         )
         or (
           details
           and handle_pattern is not null
           and exists (
             select 1 from public.influencer_platforms pl
              where pl.user_id = c.user_id and pl.handle ilike handle_pattern
           )
         )
       )
     order by
       case when sort = 'followers' then best.top_range end desc nulls last,
       case when sort = 'followers' then best.top_verified end desc nulls last,
       case when sort = 'verified' then exists (
         select 1 from public.creator_platform_status_shown s
          where s.user_id = c.user_id and s.verified
       ) end desc nulls last,
       c.created_at desc,
       c.user_id
     limit least(greatest(page_size, 1), 50)
    offset greatest(page_offset, 0);
end;
$$;

-- Post counts: the creator and admins see every row; the hire's business sees
-- TikTok and Instagram rows only while the creator's sharing is on, and never
-- YouTube rows.
create or replace function public.hire_post_figures(hires uuid[])
returns setof public.post_metric_snapshots
language sql
stable
security definer
set search_path = ''
as $$
  select latest.*
    from (
      select distinct on (s.engagement_id, s.platform, s.post_id) s.*
        from public.post_metric_snapshots s
        join public.engagements g on g.id = s.engagement_id
       where s.engagement_id = any (hires)
         and (
           (select public.current_user_id()) = g.creator_id
           or (select public.current_user_role()) = 'admin'
           or (
             (select public.current_user_id()) = g.business_id
             and s.platform <> 'youtube'
             and exists (
               select 1 from public.social_connections c
                where c.user_id = g.creator_id
                  and c.platform = s.platform
                  and c.sharing_consent_at is not null)
           )
         )
       order by s.engagement_id, s.platform, s.post_id, s.read_at desc
    ) as latest
   where latest.found
$$;

-- Clicks per 1,000 followers: from the viewer's own follower counts, and never from
-- a partial sum (a hidden count would make the rate look higher than it is).
create or replace function public.creator_click_rates(creators uuid[])
returns table (user_id uuid, clicks bigint, hires bigint, followers bigint, rate_tenths bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with hire_counts as (
    select t.creator_id,
           sum(t.billable_clicks)::bigint as clicks,
           count(*)::bigint as hires
      from public.tracked_links t
      join public.engagements e on e.id = t.engagement_id and e.settled_at is not null
      join public.campaigns c on c.id = t.campaign_id and c.payment_model = 'per_click'
     where t.creator_id = any (creators)
     group by t.creator_id
  ),
  verified as (
    select s.user_id,
           sum(s.verified_follower_count)::bigint as followers,
           bool_or(s.verified_follower_count is null) as some_hidden
      from public.creator_platform_status_shown s
     where s.verified and s.user_id = any (creators)
     group by s.user_id
  )
  select h.creator_id,
         h.clicks,
         h.hires,
         coalesce(v.followers, 0)::bigint,
         case
           when h.hires >= 3 and coalesce(v.followers, 0) >= 1000 and not v.some_hidden
             then (h.clicks * 20000 + v.followers) / (2 * v.followers)
         end
    from hire_counts h
    left join verified v on v.user_id = h.creator_id
   where public.viewer_sees_creator_details()
$$;

-- A low-views flag no longer decides who may apply. Everything else is as in
-- 20261204100400.
create or replace function public.campaign_problems(campaign uuid, creator uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with k as (select * from public.campaigns where id = campaign),
       me as (select * from public.influencer_profiles where user_id = creator)
  select coalesce(jsonb_agg(problem), '[]'::jsonb)
  from (
    select jsonb_build_object('code', 'no_profile') as problem
     where not exists (select 1 from me)
    union all
    select jsonb_build_object(
             'code',
             case
               when s.user_id is null then 'missing_platform'
               when cp.min_followers is not null
                    and (s.effective_range is null or s.effective_range < cp.min_followers) then 'followers'
               else 'not_verified'
             end,
             'platform', cp.platform,
             'min_followers', cp.min_followers
           )
      from public.campaign_platforms cp
      cross join k
      left join public.creator_platform_status s
        on s.user_id = creator and s.platform = cp.platform
     where cp.campaign_id = campaign
       and exists (select 1 from me)
       and (
         s.user_id is null
         or (cp.min_followers is not null and (s.effective_range is null or s.effective_range < cp.min_followers))
         or (k.verified_only and not s.verified)
       )
    union all
    select jsonb_build_object('code', 'niche')
      from k, me
     where cardinality(k.niches) > 0 and not (k.niches && me.niches)
    union all
    select jsonb_build_object('code', 'state')
      from k, me
     where cardinality(k.states) > 0 and not (me.state = any (k.states))
  ) problems
$$;

comment on column public.campaigns.views_fit_only is
  'No longer read: the low-views flag is information for businesses, not a gate (20261214200000). Drop in a later cleanup.';
