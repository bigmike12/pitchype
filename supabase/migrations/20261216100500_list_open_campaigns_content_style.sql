-- Adds a content style filter to the creator browse. Latest list_open_campaigns
-- (20261116100000_search_text) plus content_style_filter, the last argument, so
-- existing callers keep working. Campaigns with no style never match a filter.

drop function public.list_open_campaigns(text, public.social_platform, boolean, integer, integer, text);

create function public.list_open_campaigns(
  niche_slug text default null,
  on_platform public.social_platform default null,
  qualified_only boolean default false,
  page_size integer default 24,
  page_offset integer default 0,
  search text default null,
  content_style_filter text default null
)
returns table (campaign jsonb, total_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  viewer uuid := public.current_user_id();
  pattern text := public.search_pattern(search);
begin
  if public.current_user_role() is distinct from 'influencer'
     and public.current_user_role() is distinct from 'admin' then
    raise exception 'campaigns are for signed-in creators' using errcode = '42501';
  end if;

  return query
    select cards.card, count(*) over ()
      from (
        select public.campaign_card(k, viewer) as card, k.published_at, k.id
          from public.campaigns k
         where k.status = 'open'
           and k.applications_close_on >= public.lagos_today()
           and public.held_places(k.id) < k.places
           and not public.is_suspended(k.business_id)
           and (niche_slug is null or cardinality(k.niches) = 0 or niche_slug = any (k.niches))
           and (on_platform is null or exists (
                 select 1 from public.campaign_platforms p
                  where p.campaign_id = k.id and p.platform = on_platform))
           and (content_style_filter is null or k.content_style = content_style_filter)
           and (pattern is null
                or k.title ilike pattern
                or k.brief ilike pattern
                or exists (
                  select 1 from public.business_profiles b
                   where b.user_id = k.business_id and b.business_name ilike pattern))
      ) cards
     where not qualified_only or cards.card -> 'problems' = '[]'::jsonb
     order by cards.published_at desc, cards.id
     limit least(greatest(page_size, 1), 50)
    offset greatest(page_offset, 0);
end;
$$;
revoke all on function public.list_open_campaigns(text, public.social_platform, boolean, integer, integer, text, text) from public, anon;
grant execute on function public.list_open_campaigns(text, public.social_platform, boolean, integer, integer, text, text) to authenticated;
