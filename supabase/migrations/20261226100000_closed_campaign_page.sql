-- The campaign page once a campaign stops taking applications. get_campaign()
-- returned nothing to every creator then, so someone who had applied, or been
-- hired, was told the page didn't exist (their notices link to it). A creator
-- with an application on a published campaign keeps reading it, unless an admin
-- took it down; anyone else can only learn that it has stopped. Drafts, and the
-- hidden campaigns behind rate-card requests and rehire offers, stay unfindable.
-- Changing an application on such a campaign is refused by the app.

-- Re-created from 20261119100000; only the applicant's branch is new.
create or replace function public.get_campaign(campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  viewer_role public.user_role := public.current_user_role();
  k public.campaigns;
begin
  select * into k from public.campaigns c where c.id = campaign;
  if k.id is null
     or not (
       viewer_role = 'admin'
       or (viewer_role = 'influencer' and k.status = 'open' and k.applications_close_on >= public.lagos_today())
       or (viewer_role = 'influencer' and k.source = 'campaign' and k.published_at is not null
           and k.removed_reason is null
           and exists (select 1 from public.applications a
                        where a.campaign_id = k.id and a.creator_id = public.current_user_id()))
     )
  then
    return null;
  end if;

  return public.campaign_card(k, public.current_user_id()) || jsonb_build_object(
    'brief', k.brief,
    'guidelines', k.guidelines,
    'removed_reason', k.removed_reason,
    -- Only edits made while live: creators never saw earlier versions.
    'revised_at', (
      select max(r.created_at) from public.campaign_revisions r
       where r.campaign_id = k.id and r.while_live
    )
  ) || case
    when viewer_role = 'admin' then jsonb_build_object('destination_url', k.destination_url)
    else '{}'::jsonb
  end;
end;
$$;

-- Whether a creator's link leads to a campaign that was listed and has stopped
-- taking applications, so the page can say so instead of "not found". It gives
-- away nothing else about the campaign.
create function public.campaign_no_longer_open(campaign uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_user_role() = 'influencer' and exists (
    select 1 from public.campaigns k
     where k.id = campaign
       and k.source = 'campaign'
       and k.published_at is not null
       and not (k.status = 'open' and k.applications_close_on >= public.lagos_today())
  )
$$;

revoke all on function public.campaign_no_longer_open(uuid) from public, anon;
grant execute on function public.campaign_no_longer_open(uuid) to authenticated;
