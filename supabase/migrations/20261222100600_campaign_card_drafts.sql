-- Approval before posting, part 6: the campaign card tells a creator, before they
-- apply, that they will send a draft for approval before they post.
-- campaign_card() is re-created from its latest definition (20261220100200_ugc_browse)
-- with one addition: the key `drafts_required`. Every other key and the function's
-- attributes (language sql, stable, security definer, search_path '') are unchanged;
-- create or replace keeps its grants (none for anon, authenticated or public: it is
-- reached only through list_open_campaigns() and get_campaign(), which authorise
-- the viewer first). Nothing here writes data or touches money.

-- Latest from 20261220100200_ugc_browse, plus drafts_required.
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
    -- Whether a hired creator sends a draft for approval before posting; shown in
    -- the campaign's terms before applying. False on every campaign made before drafts.
    'drafts_required', k.drafts_required,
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
