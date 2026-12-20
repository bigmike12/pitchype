-- UGC campaigns, part 3: keep UGC and influencer campaigns apart in lists
-- (design docs/superpowers/specs/2026-12-19-ugc-campaigns-design.md).
-- Browse takes a campaign type and shows influencer campaigns unless asked for
-- UGC; the open count stays an influencer count and a UGC count sits beside it;
-- the card carries the type and, for UGC, the terms. campaign_problems() needs
-- no change: a UGC campaign has no platform rows, so it gives no platform
-- problem, and it still reports a niche or state mismatch.

-- The one list_open_campaigns signature (7 arguments, 20261216100500) is replaced
-- by one with campaign_type_filter, the last argument.
drop function public.list_open_campaigns(text, public.social_platform, boolean, integer, integer, text, text);

create function public.list_open_campaigns(
  niche_slug text default null,
  on_platform public.social_platform default null,
  qualified_only boolean default false,
  page_size integer default 24,
  page_offset integer default 0,
  search text default null,
  content_style_filter text default null,
  campaign_type_filter text default 'influencer'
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
           and k.campaign_type = campaign_type_filter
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
revoke all on function public.list_open_campaigns(text, public.social_platform, boolean, integer, integer, text, text, text) from public, anon;
grant execute on function public.list_open_campaigns(text, public.social_platform, boolean, integer, integer, text, text, text) to authenticated;

-- Latest from 20261110100100_create_applications, influencer campaigns only
-- (it feeds the marketing page and the creators' counts).
create or replace function public.open_campaign_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
    from public.campaigns k
   where k.status = 'open'
     and k.campaign_type = 'influencer'
     and k.applications_close_on >= public.lagos_today()
     and public.held_places(k.id) < k.places
     and not public.is_suspended(k.business_id)
$$;

create function public.open_ugc_campaign_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
    from public.campaigns k
   where k.status = 'open'
     and k.campaign_type = 'ugc'
     and k.applications_close_on >= public.lagos_today()
     and public.held_places(k.id) < k.places
     and not public.is_suspended(k.business_id)
$$;
revoke all on function public.open_ugc_campaign_count() from public;
grant execute on function public.open_ugc_campaign_count() to anon, authenticated;

-- Latest from 20261216100400_campaign_card_content_style, plus campaign_type and ugc.
create or replace function public.campaign_card(k public.campaigns, viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', k.id,
    'title', k.title,
    'status', k.status,
    'content_style', k.content_style,
    'campaign_type', k.campaign_type,
    -- The UGC terms a creator reads; JSON null for an influencer campaign.
    'ugc', case when k.campaign_type = 'ugc' then (
      select to_jsonb(t) - 'campaign_id'
        from public.ugc_campaign_terms t where t.campaign_id = k.id
    ) end,
    'business_name', b.business_name,
    'business_city', b.city,
    'business_state', b.state,
    'business_rating', case
      when public.current_user_role() in ('influencer', 'admin') or viewer = k.business_id
        then public.rating_summary(k.business_id)
    end,
    'niches', k.niches,
    'states', k.states,
    'verified_only', k.verified_only,
    'views_fit_only', k.views_fit_only,
    'payment_model', k.payment_model,
    'price_kobo', k.price_kobo,
    'cpc_kobo', k.cpc_kobo,
    'destination_host', public.destination_host(k.destination_url),
    'utm_tags', k.utm_tags,
    'blocked_channels', to_jsonb(k.blocked_channels),
    'places', k.places,
    'places_taken', public.held_places(k.id),
    'applications_close_on', k.applications_close_on,
    'post_from', k.post_from,
    'deliver_by', k.deliver_by,
    'ends_on', k.ends_on,
    'checkpoints_enabled', k.checkpoints_enabled,
    'checkpoint_interval_days', k.checkpoint_interval_days,
    'checkpoint_evidence', coalesce(to_jsonb(k.checkpoint_evidence), '[]'::jsonb),
    'checkpoint_dates', (
      select coalesce(jsonb_agg(cc.due_on order by cc.seq), '[]'::jsonb)
        from public.campaign_checkpoints cc where cc.campaign_id = k.id
    ),
    'final_requirements', to_jsonb(k.final_requirements),
    'published_at', k.published_at,
    'platforms', (
      select coalesce(jsonb_agg(jsonb_build_object('platform', p.platform, 'min_followers', p.min_followers)
                                order by p.platform), '[]'::jsonb)
        from public.campaign_platforms p where p.campaign_id = k.id
    ),
    'deliverables', (
      select coalesce(jsonb_agg(jsonb_build_object('platform', d.platform, 'kind', d.kind, 'quantity', d.quantity)
                                order by d.position), '[]'::jsonb)
        from public.campaign_deliverables d where d.campaign_id = k.id
    ),
    'problems', case
      when public.current_user_role() = 'influencer' then public.campaign_problems(k.id, viewer)
      else '[]'::jsonb
    end
  )
  from public.business_profiles b
  where b.user_id = k.business_id
$$;
