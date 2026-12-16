-- Adds the engagement id to each creator in fixed_price_clicks, so results can
-- match a hire's tracked clicks to its row. Copy of 20261216100100 plus that key.

create or replace function public.fixed_price_clicks(campaign uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not exists (
      select 1 from public.campaigns k
       where k.id = campaign and k.payment_model = 'fixed'
         and (k.business_id = public.current_user_id() or public.current_user_role() = 'admin')
    ) then null
    else jsonb_build_object(
      'totals', jsonb_build_object(
        'counted', coalesce(sum(t.billable_clicks), 0),
        'totalHits', coalesce(sum(t.total_hits), 0)
      ),
      'creators', coalesce(jsonb_agg(jsonb_build_object(
        'engagementId', t.engagement_id,
        'code', t.code,
        'creatorName', (select p.display_name from public.influencer_profiles p where p.user_id = t.creator_id),
        'counted', t.billable_clicks,
        'totalHits', t.total_hits,
        'sources', (
          select coalesce(jsonb_object_agg(s.source, s.n), '{}'::jsonb)
            from (select l.source, count(*) as n from public.link_clicks l
                   where l.link_id = t.id and l.is_billable group by l.source) s
        ),
        'days', (
          select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'counted', d.counted)
                                    order by d.day), '[]'::jsonb)
            from (select (l.created_at at time zone 'Africa/Lagos')::date as day,
                         count(*) filter (where l.is_billable) as counted
                    from public.link_clicks l where l.link_id = t.id group by 1) d
        )
      ) order by t.created_at), '[]'::jsonb)
    )
  end
  from public.tracked_links t
  where t.campaign_id = campaign
$$;
