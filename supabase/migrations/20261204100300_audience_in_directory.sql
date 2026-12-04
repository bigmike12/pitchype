-- Audience check, the directory side: businesses and admins see each
-- platform's view figures and flag, and may hide creators whose views are low
-- for their audience size (design docs/superpowers/specs/2026-11-27-audience-check-design.md
-- §5.3 and §5.4).
--
-- Invariants this migration protects:
--   1. Figures and flags leave the database only for viewers who see creator
--      details (businesses and admins): creator_platforms_json() adds
--      'audience' only when with_handles, and every caller passes
--      viewer_sees_creator_details() (or true on a business's own
--      applicants). Visitors and creators get JSON null.
--   2. search_creators() refuses hide_low_views (42501) for anyone else, so
--      the filter can't be used to learn who is flagged.
--   3. The flag is the same everywhere: it is creator_platform_status's
--      audience_state, computed on read from the latest check and the
--      current cut-off.

-- Starts from 20261109133549 (the latest definition); grants are kept by
-- create or replace (none to anon or authenticated).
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
  from public.creator_platform_status s
  where s.user_id = creator
$$;

-- Starts from 20261127100200 (the latest definition), with hide_low_views last.
drop function public.search_creators(text, public.social_platform, public.follower_range, text, bigint, integer, integer, text, text);

create function public.search_creators(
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
          from public.creator_platform_status s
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
             from public.creator_platform_status s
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
             from public.creator_platform_status s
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
         select 1 from public.creator_platform_status s
          where s.user_id = c.user_id and s.verified
       ) end desc nulls last,
       c.created_at desc,
       c.user_id
     limit least(greatest(page_size, 1), 50)
    offset greatest(page_offset, 0);
end;
$$;

revoke all on function public.search_creators(text, public.social_platform, public.follower_range, text, bigint, integer, integer, text, text, boolean) from public;
grant execute on function public.search_creators(text, public.social_platform, public.follower_range, text, bigint, integer, integer, text, text, boolean) to anon, authenticated;
