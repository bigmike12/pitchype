-- Every campaign says what kind of content it wants (storytelling, a product
-- demo, ...). Required before a campaign leaves draft, and fixed once it does.
-- Older campaigns keep null: they left draft before this rule existed.
alter table public.campaigns add column content_style text
  check (content_style in (
    'storytelling', 'product_demo', 'tutorial', 'review', 'behind_the_scenes', 'reaction', 'creator_decides'
  ));

create or replace function public.campaigns_content_style_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status <> 'draft' and new.content_style is distinct from old.content_style then
    raise exception 'the content style is locked once a campaign is submitted' using errcode = '42501';
  end if;
  if old.status = 'draft' and new.status <> 'draft' and new.content_style is null then
    raise exception 'content_style_required' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger campaigns_content_style_guard
  before update on public.campaigns
  for each row execute function public.campaigns_content_style_guard();

-- Businesses write their own drafts' content style (column grants, as in 20261119100050).
grant insert (content_style) on table public.campaigns to authenticated;
grant update (content_style) on table public.campaigns to authenticated;

-- The draft save takes the content style too. The old 25-argument signature goes,
-- so a call with named arguments stays unambiguous.
drop function public.save_campaign_draft(uuid, text, text, text, text[], text[], boolean, bigint, integer, date, date, date, jsonb, jsonb, public.payment_model, bigint, text, boolean, text[], date, boolean, integer, text[], text[], boolean);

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
  views_fit_only boolean default false,
  content_style text default null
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
      views_fit_only, content_style
    )
    values (
      public.current_user_id(), title, brief, guidelines, niches,
      states::public.nigerian_state[], verified_only, price_kobo, places,
      applications_close_on, post_from, deliver_by,
      payment_model, cpc_kobo, destination_url, utm_tags, blocked_channels,
      ends_on, checkpoints_enabled, checkpoint_interval_days, checkpoint_evidence, final_requirements,
      views_fit_only, content_style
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
           views_fit_only = save_campaign_draft.views_fit_only,
           content_style = save_campaign_draft.content_style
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
revoke all on function public.save_campaign_draft(uuid, text, text, text, text[], text[], boolean, bigint, integer, date, date, date, jsonb, jsonb, public.payment_model, bigint, text, boolean, text[], date, boolean, integer, text[], text[], boolean, text) from public, anon;
grant execute on function public.save_campaign_draft(uuid, text, text, text, text[], text[], boolean, bigint, integer, date, date, date, jsonb, jsonb, public.payment_model, bigint, text, boolean, text[], date, boolean, integer, text[], text[], boolean, text) to authenticated;
