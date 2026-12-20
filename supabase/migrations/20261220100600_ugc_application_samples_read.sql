-- UGC campaigns, part 7: reading the sample links applicants sent.
-- application_samples has no client grants (default deny, migration 20261220100300),
-- so the business's applications screen and the creator's own application read
-- them through this function. For one UGC campaign it returns an object keyed by
-- application id, each value the application's links in order:
--   { "<application id>": [ {"url": "...", "caption": "..." | null}, ... ] }
-- The campaign's business and admins get every application's links; a creator gets
-- only their own; anyone else, a missing campaign and an influencer campaign all
-- get an empty object, so it says nothing about campaigns the caller can't see.
-- Read only: no money function and no existing function is touched.

create function public.application_sample_links(campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  caller uuid := public.current_user_id();
  caller_role text := public.current_user_role()::text;
  found_campaign public.campaigns;
  result jsonb;
begin
  if caller is null then
    return '{}'::jsonb;
  end if;

  select * into found_campaign from public.campaigns k
   where k.id = campaign and k.campaign_type = 'ugc';
  if found_campaign.id is null then
    return '{}'::jsonb;
  end if;
  if not (
    caller_role = 'admin'
    or (caller_role = 'business' and found_campaign.business_id = caller)
    or caller_role = 'influencer'
  ) then
    return '{}'::jsonb;
  end if;

  select coalesce(jsonb_object_agg(x.application_id::text, x.links), '{}'::jsonb)
    into result
    from (
      select s.application_id,
             jsonb_agg(
               jsonb_build_object('url', s.url, 'caption', s.caption)
               order by s.position
             ) as links
        from public.application_samples s
        join public.applications a on a.id = s.application_id
       where a.campaign_id = campaign
         and (caller_role <> 'influencer' or a.creator_id = caller)
       group by s.application_id
    ) x;
  return result;
end;
$$;

revoke all on function public.application_sample_links(uuid) from public, anon;
grant execute on function public.application_sample_links(uuid) to authenticated;
