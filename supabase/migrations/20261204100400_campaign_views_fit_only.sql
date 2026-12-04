-- The campaign requirement from the audience check (design
-- docs/superpowers/specs/2026-11-27-audience-check-design.md §5.6): a business
-- may take only creators whose views fit their audience. Off by default.
--
-- Invariants:
--   - views_fit_only is locked once a campaign leaves draft, with the other
--     requirements (campaigns_before_write()).
--   - Only an actual low_views flag, on a platform the campaign asks for, is a
--     problem. A creator with no check, or too few posts to judge, qualifies:
--     blocking everyone without figures would empty campaigns at launch.
--   - The rule lives in campaign_problems(), so applying, the eligibility
--     message and count_qualifying_creators() all follow it.
--   - A creator flagged after applying keeps their application.

alter table public.campaigns
  add column views_fit_only boolean not null default false;

grant insert (views_fit_only) on table public.campaigns to authenticated;
grant update (views_fit_only) on table public.campaigns to authenticated;

-- Latest from 20261125100000_campaign_timeline; views_fit_only joins the
-- locked requirements.
create or replace function public.campaigns_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
       select 1 from unnest(new.niches) as chosen (slug)
       where chosen.slug not in (select n.slug from public.niches n)
     )
     or cardinality(new.niches) <> (select count(distinct n) from unnest(new.niches) as n)
     or cardinality(new.states) <> (select count(distinct s) from unnest(new.states) as s)
  then
    raise exception 'niches and states must be distinct entries from their lists'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := now();

    if new.places < old.places and new.places < public.held_places(new.id) then
      raise exception 'places_below_held' using errcode = 'P0001';
    end if;

    if old.status <> 'draft' then
      if (new.niches, new.states, new.verified_only, new.views_fit_only, new.payment_model, new.price_kobo, new.post_from,
          new.cpc_kobo, new.destination_url, new.utm_tags, new.blocked_channels,
          new.checkpoints_enabled, new.checkpoint_interval_days, new.checkpoint_evidence, new.final_requirements)
         is distinct from
         (old.niches, old.states, old.verified_only, old.views_fit_only, old.payment_model, old.price_kobo, old.post_from,
          old.cpc_kobo, old.destination_url, old.utm_tags, old.blocked_channels,
          old.checkpoints_enabled, old.checkpoint_interval_days, old.checkpoint_evidence, old.final_requirements)
      then
        raise exception 'price, requirements and posting dates are locked once a campaign is submitted'
          using errcode = '42501';
      end if;
      -- Pay per click: once clicks have stopped (the 72-hour wait has begun),
      -- the end date is final, so the settle date both sides were told holds.
      if old.payment_model = 'per_click' and new.deliver_by is distinct from old.deliver_by
         and now() >= public.click_window_end(old.deliver_by) then
        raise exception 'the click window has ended' using errcode = '42501';
      end if;
      if new.applications_close_on < old.applications_close_on or new.deliver_by < old.deliver_by then
        raise exception 'deadlines can only move later once a campaign is submitted'
          using errcode = '42501';
      end if;
      -- The end date moves later like the other dates, and may be set on a
      -- campaign that went live without one.
      if new.ends_on is distinct from old.ends_on
         and (new.ends_on is null or new.ends_on < old.ends_on) then
        raise exception 'deadlines can only move later once a campaign is submitted'
          using errcode = '42501';
      end if;
      -- Wording, deadlines and places change only while open or paused.
      if old.status not in ('open', 'paused')
         and (new.title, new.brief, new.guidelines, new.applications_close_on, new.deliver_by, new.places, new.ends_on)
             is distinct from
             (old.title, old.brief, old.guidelines, old.applications_close_on, old.deliver_by, old.places, old.ends_on)
      then
        raise exception 'a campaign can only be edited while it is a draft, open or paused'
          using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

-- Latest from 20261109162551_create_campaigns, plus low_views.
-- Why a creator doesn't qualify for a campaign, as a list of problems (empty:
-- they qualify). Each is {"code": ..., "platform": ..., "min_followers": ...}.
-- Codes: no_profile, missing_platform, followers, not_verified, low_views,
-- niche, state.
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
    -- Only an actual flag blocks: none and not_enough_posts qualify.
    select jsonb_build_object('code', 'low_views', 'platform', cp.platform)
      from public.campaign_platforms cp
      cross join k
      join public.creator_platform_status s
        on s.user_id = creator and s.platform = cp.platform
     where cp.campaign_id = campaign
       and exists (select 1 from me)
       and k.views_fit_only
       and s.audience_state = 'low_views'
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

-- Latest from 20261125100000_campaign_timeline, plus views_fit_only.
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
    'business_name', b.business_name,
    'business_city', b.city,
    'business_state', b.state,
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

-- Latest from 20261125100000_campaign_timeline, plus views_fit_only. The old
-- signature goes so a call with named arguments stays unambiguous.
drop function public.save_campaign_draft(uuid, text, text, text, text[], text[], boolean, bigint, integer, date, date, date, jsonb, jsonb, public.payment_model, bigint, text, boolean, text[], date, boolean, integer, text[], text[]);

create function public.save_campaign_draft(
  campaign_id uuid,
  title text,
  brief text,
  guidelines text,
  niches text[],
  states text[],
  verified_only boolean,
  price_kobo bigint,
  places integer,
  applications_close_on date,
  post_from date,
  deliver_by date,
  platforms jsonb,
  deliverables jsonb,
  payment_model public.payment_model default 'fixed',
  cpc_kobo bigint default null,
  destination_url text default null,
  utm_tags boolean default true,
  blocked_channels text[] default '{}',
  ends_on date default null,
  checkpoints_enabled boolean default false,
  checkpoint_interval_days integer default null,
  checkpoint_evidence text[] default null,
  final_requirements text[] default '{}',
  views_fit_only boolean default false
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
#variable_conflict use_variable
declare
  saved_id uuid := campaign_id;
begin
  if saved_id is null then
    insert into public.campaigns as c (
      business_id, title, brief, guidelines, niches, states, verified_only,
      price_kobo, places, applications_close_on, post_from, deliver_by,
      payment_model, cpc_kobo, destination_url, utm_tags, blocked_channels,
      ends_on, checkpoints_enabled, checkpoint_interval_days, checkpoint_evidence, final_requirements,
      views_fit_only
    )
    values (
      public.current_user_id(), title, brief, guidelines, niches,
      states::public.nigerian_state[], verified_only, price_kobo, places,
      applications_close_on, post_from, deliver_by,
      payment_model, cpc_kobo, destination_url, utm_tags, blocked_channels,
      ends_on, checkpoints_enabled, checkpoint_interval_days, checkpoint_evidence, final_requirements,
      views_fit_only
    )
    returning c.id into saved_id;
  else
    update public.campaigns c
       set title = save_campaign_draft.title,
           brief = save_campaign_draft.brief,
           guidelines = save_campaign_draft.guidelines,
           niches = save_campaign_draft.niches,
           states = save_campaign_draft.states::public.nigerian_state[],
           verified_only = save_campaign_draft.verified_only,
           price_kobo = save_campaign_draft.price_kobo,
           places = save_campaign_draft.places,
           applications_close_on = save_campaign_draft.applications_close_on,
           post_from = save_campaign_draft.post_from,
           deliver_by = save_campaign_draft.deliver_by,
           payment_model = save_campaign_draft.payment_model,
           cpc_kobo = save_campaign_draft.cpc_kobo,
           destination_url = save_campaign_draft.destination_url,
           utm_tags = save_campaign_draft.utm_tags,
           blocked_channels = save_campaign_draft.blocked_channels,
           ends_on = save_campaign_draft.ends_on,
           checkpoints_enabled = save_campaign_draft.checkpoints_enabled,
           checkpoint_interval_days = save_campaign_draft.checkpoint_interval_days,
           checkpoint_evidence = save_campaign_draft.checkpoint_evidence,
           final_requirements = save_campaign_draft.final_requirements,
           views_fit_only = save_campaign_draft.views_fit_only
     where c.id = saved_id and c.status = 'draft';
    if not found then
      raise exception 'no draft campaign with that id' using errcode = 'P0002';
    end if;
    delete from public.campaign_platforms cp where cp.campaign_id = saved_id;
  end if;

  insert into public.campaign_platforms (campaign_id, platform, min_followers)
  select saved_id, p.platform, p.min_followers
    from jsonb_to_recordset(platforms)
      as p (platform public.social_platform, min_followers public.follower_range);

  insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
  select saved_id, d.position, d.platform, d.kind, d.quantity
    from rows from (
           jsonb_to_recordset(deliverables)
             as (platform public.social_platform, kind public.deliverable_kind, quantity smallint)
         ) with ordinality as d (platform, kind, quantity, position);

  return saved_id;
end;
$$;

revoke all on function public.save_campaign_draft(uuid, text, text, text, text[], text[], boolean, bigint, integer, date, date, date, jsonb, jsonb, public.payment_model, bigint, text, boolean, text[], date, boolean, integer, text[], text[], boolean) from public, anon;
grant execute on function public.save_campaign_draft(uuid, text, text, text, text[], text[], boolean, bigint, integer, date, date, date, jsonb, jsonb, public.payment_model, bigint, text, boolean, text[], date, boolean, integer, text[], text[], boolean) to authenticated;
