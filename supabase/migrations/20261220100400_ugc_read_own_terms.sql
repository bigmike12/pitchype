-- UGC campaigns, part 5: a business reads its own UGC campaign back to edit it.
-- ugc_campaign_terms has no client grants (default deny), so the edit page reads
-- the terms through this function. It returns the same keys save_ugc_campaign_draft()
-- takes (`shared` and `terms`), plus the status. The owner and admins only; anyone
-- else, a missing id and an influencer campaign all answer null, so it says
-- nothing about campaigns the caller can't see. No money function is touched.

create function public.get_own_ugc_campaign(campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  caller uuid := public.current_user_id();
  found_campaign public.campaigns;
  found_terms public.ugc_campaign_terms;
begin
  if caller is null or public.current_user_role() not in ('business', 'admin') then
    return null;
  end if;

  select * into found_campaign from public.campaigns k
   where k.id = campaign and k.campaign_type = 'ugc';
  if found_campaign.id is null then
    return null;
  end if;
  if public.current_user_role() = 'business' and found_campaign.business_id <> caller then
    return null;
  end if;

  select * into found_terms from public.ugc_campaign_terms t where t.campaign_id = campaign;
  if found_terms.campaign_id is null then
    return null;
  end if;

  return jsonb_build_object(
    'status', found_campaign.status,
    'shared', jsonb_build_object(
      'title', found_campaign.title,
      'brief', found_campaign.brief,
      'guidelines', found_campaign.guidelines,
      'niches', to_jsonb(found_campaign.niches),
      'states', to_jsonb(found_campaign.states),
      'price_kobo', found_campaign.price_kobo,
      'places', found_campaign.places,
      'applications_close_on', found_campaign.applications_close_on,
      'deliver_by', found_campaign.deliver_by,
      'content_style', found_campaign.content_style
    ),
    'terms', to_jsonb(found_terms) - 'campaign_id'
  );
end;
$$;

revoke all on function public.get_own_ugc_campaign(uuid) from public, anon;
grant execute on function public.get_own_ugc_campaign(uuid) to authenticated;
