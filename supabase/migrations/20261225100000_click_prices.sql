-- Cost per click by niche (docs/superpowers/specs/2026-12-25-click-price-by-niche-design.md).
-- An admin keeps a minimum and a suggested price per click for each niche, with a
-- general one for the rest. A per-click campaign needs a niche and pays at least
-- the highest minimum among its niches. That minimum is stored when the campaign
-- leaves draft, so a later price change never alters its terms, and a creator
-- can't propose a rate under it. No money function changes: a hire still reads
-- its own agreed rate. ₦50 stays the floor in the existing check constraints.

create table public.click_prices (
  -- Null is the general price, used by every niche without its own.
  niche_slug text references public.niches (slug) on delete cascade,
  min_kobo bigint not null,
  suggested_kobo bigint not null,
  updated_by uuid references public.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint click_prices_amounts_check check (
    min_kobo >= 5000 and min_kobo % 100 = 0
    and suggested_kobo >= min_kobo and suggested_kobo % 100 = 0
    and suggested_kobo <= 10000000000)
);
create unique index click_prices_one_per_niche on public.click_prices ((coalesce(niche_slug, '')));

alter table public.click_prices enable row level security;
create policy click_prices_read on public.click_prices
  for select to authenticated
  using (public.current_user_role() in ('business', 'admin'));
revoke all on public.click_prices from public, anon, authenticated;
grant select on public.click_prices to authenticated;

-- Starting values: a judgement, not data. Changed on the admin page.
insert into public.click_prices (niche_slug, min_kobo, suggested_kobo) values
  (null, 5000, 10000),
  ('finance-and-business', 10000, 20000),
  ('tech-and-gadgets', 10000, 20000);

create function public.set_click_price(niche text, new_min_kobo bigint, new_suggested_kobo bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins can change click prices' using errcode = '42501';
  end if;
  insert into public.click_prices as p (niche_slug, min_kobo, suggested_kobo, updated_by)
  values (niche, new_min_kobo, new_suggested_kobo, public.current_user_id())
  on conflict ((coalesce(niche_slug, ''))) do update
    set min_kobo = excluded.min_kobo,
        suggested_kobo = excluded.suggested_kobo,
        updated_by = excluded.updated_by,
        updated_at = now();
end;
$$;

create function public.remove_click_price(niche text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins can change click prices' using errcode = '42501';
  end if;
  if niche is null then
    raise exception 'general_price_required' using errcode = 'P0001';
  end if;
  delete from public.click_prices where niche_slug = niche;
end;
$$;

revoke all on function public.set_click_price(text, bigint, bigint) from public, anon;
grant execute on function public.set_click_price(text, bigint, bigint) to authenticated;
revoke all on function public.remove_click_price(text) from public, anon;
grant execute on function public.remove_click_price(text) to authenticated;

-- What the campaign was held to. No client role has a grant to write it.
alter table public.campaigns add column min_cpc_kobo bigint;

create function public.campaigns_click_price_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  required bigint;
begin
  if old.status <> 'draft' or new.status not in ('pending_review', 'open') then
    return new;
  end if;
  if new.payment_model <> 'per_click' then
    new.min_cpc_kobo := null;
    return new;
  end if;
  if cardinality(new.niches) = 0 then
    raise exception 'niche_required' using errcode = 'P0001';
  end if;
  -- The highest minimum among the chosen niches; a niche without its own price
  -- counts as the general one.
  select max(coalesce(own.min_kobo, general.min_kobo)) into required
    from unnest(new.niches) as chosen (slug)
    join public.click_prices general on general.niche_slug is null
    left join public.click_prices own on own.niche_slug = chosen.slug;
  if new.cpc_kobo < required then
    raise exception 'cpc_below_minimum' using errcode = 'P0001';
  end if;
  new.min_cpc_kobo := required;
  return new;
end;
$$;
revoke all on function public.campaigns_click_price_guard() from public, anon, authenticated;

create trigger campaigns_click_price_guard
  before update on public.campaigns
  for each row execute function public.campaigns_click_price_guard();

-- Latest from 20261126100000_per_click_creator_rates, plus the campaign's minimum.
create or replace function public.set_application_rate(application uuid, rate_kobo bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  a public.applications;
  k public.campaigns;
begin
  if me is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'creators propose rates' using errcode = '42501';
  end if;
  perform public.check_standing(me);

  select * into a from public.applications x where x.id = application and x.creator_id = me for update;
  if a.id is null then
    raise exception 'no_such_application' using errcode = 'P0001';
  end if;
  if a.status not in ('submitted', 'shortlisted') then
    raise exception 'application_locked' using errcode = 'P0001';
  end if;
  select * into k from public.campaigns c where c.id = a.campaign_id;
  if k.payment_model is distinct from 'per_click' then
    raise exception 'rate_per_click_only' using errcode = 'P0001';
  end if;
  if rate_kobo is not null and (rate_kobo < 5000 or rate_kobo % 100 <> 0) then
    raise exception 'rate_invalid' using errcode = 'P0001';
  end if;
  if rate_kobo is not null and rate_kobo < coalesce(k.min_cpc_kobo, 5000) then
    raise exception 'rate_below_minimum' using errcode = 'P0001';
  end if;

  update public.applications x
     set proposed_cpc_kobo = case when rate_kobo = k.cpc_kobo then null else rate_kobo end,
         updated_at = now()
   where x.id = a.id;
end;
$$;

-- Latest from 20261223100700_campaign_card_drafts, plus min_cpc_kobo.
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
    -- The lowest rate a creator may propose; null before click prices existed.
    'min_cpc_kobo', k.min_cpc_kobo,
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

-- A creator changing their rate later needs the campaign's minimum too
-- (re-created from 20261126100000; only min_cpc_kobo is new).
create or replace function public.my_applications()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
begin
  if me is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'creators only' using errcode = '42501';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', a.id,
             'status', a.status,
             'proposed_price_kobo', a.proposed_price_kobo,
             'proposed_cpc_kobo', a.proposed_cpc_kobo,
             'note', a.note,
             'decision_note', a.decision_note,
             'created_at', a.created_at,
             'updated_at', a.updated_at,
             'engagement', public.engagement_json((select x from public.engagements x where x.application_id = a.id order by (x.status <> 'cancelled') desc, x.approved_at desc limit 1)),
             -- Only edits made while live, after this application was made.
             'brief_edited_at', (
               select max(r.created_at) from public.campaign_revisions r
                where r.campaign_id = k.id and r.while_live and r.created_at > a.created_at
             ),
             'campaign', jsonb_build_object(
               'id', k.id,
               'title', k.title,
               'status', k.status,
               'price_kobo', k.price_kobo,
               'payment_model', k.payment_model,
               'cpc_kobo', k.cpc_kobo,
               'min_cpc_kobo', k.min_cpc_kobo,
               'applications_close_on', k.applications_close_on,
               'business_id', k.business_id,
               'business_name', b.business_name
             )
           ) order by a.created_at desc), '[]'::jsonb)
      from public.applications a
      join public.campaigns k on k.id = a.campaign_id
      join public.business_profiles b on b.user_id = k.business_id
     where a.creator_id = me
  );
end;
$$;
