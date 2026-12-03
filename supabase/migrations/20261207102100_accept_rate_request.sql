-- Accepting a rate-card request (design §5.2 and §6 in
-- docs/superpowers/specs/2026-12-03-rate-card-design.md). When a creator
-- accepts, the request becomes what every other hire already is: a hidden
-- one-place campaign, the creator's approved application on it and a hire
-- waiting for payment. The brand then pays through the normal pay page, and
-- start_payment, record_card_payment, settle_money, settle_engagement_internal,
-- approve_application and start_engagement are untouched.
--
-- The hidden campaign is `source = 'rate_card'`, status `in_progress`: no list
-- shows that status to creators (browse needs `open`), nothing moves it (only
-- transition_campaign changes a campaign's status, by an owner's or admin's
-- action) and no hire function reads it. The business's own campaign list and
-- the admin's counts filter by source.

alter table public.campaigns
  add column source text not null default 'campaign'
    check (source in ('campaign', 'rate_card'));

-- A rate-card order is not an application: skip the "new application" notice
-- the brand would otherwise get when the creator's application is inserted
-- approved. Everything else is 20261114100000's body.
create or replace function public.applications_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
  facts jsonb;
  from_card boolean;
begin
  select k.business_id,
         jsonb_build_object('campaign_id', k.id, 'campaign_title', k.title, 'application_id', new.id),
         k.source = 'rate_card'
    into owner, facts, from_card
    from public.campaigns k where k.id = new.campaign_id;

  if from_card then
    return null;
  end if;

  if tg_op = 'INSERT' then
    perform public.notify(owner, 'application_received',
      facts || jsonb_build_object('name', public.display_name_of(new.creator_id)));
  elsif new.status is distinct from old.status then
    case new.status
      when 'withdrawn' then
        perform public.notify(owner, 'application_withdrawn',
          facts || jsonb_build_object('name', public.display_name_of(new.creator_id)));
      when 'submitted' then
        -- A creator applying again after an unpaid hire ended (apply_to_campaign).
        perform public.notify(owner, 'application_received',
          facts || jsonb_build_object('name', public.display_name_of(new.creator_id)));
      when 'shortlisted' then
        perform public.notify(new.creator_id, 'application_shortlisted',
          facts || jsonb_build_object('name', public.display_name_of(owner)));
      when 'approved' then
        perform public.notify(new.creator_id, 'application_hired',
          facts || jsonb_build_object('name', public.display_name_of(owner)));
      when 'rejected' then
        perform public.notify(new.creator_id, 'application_passed',
          facts || jsonb_build_object('name', public.display_name_of(owner), 'note', new.decision_note));
      else
        null;
    end case;
  elsif (new.proposed_price_kobo, new.note) is distinct from (old.proposed_price_kobo, old.note) then
    perform public.notify(owner, 'application_updated',
      facts || jsonb_build_object('name', public.display_name_of(new.creator_id)),
      'application-updated:' || new.id);
  end if;
  return null;
end;
$$;

-- The admin's campaign counts are of campaigns people made, not of orders.
create or replace function public.admin_platform_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'not_an_admin' using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'businesses', (select count(*) from public.users u where u.role = 'business'),
    'creators', (select count(*) from public.users u where u.role = 'influencer'),
    'campaigns_total', (select count(*) from public.campaigns c
                         where c.status <> 'draft' and c.source = 'campaign'),
    'campaigns_live', (select count(*) from public.campaigns c
                        where c.status in ('open', 'in_progress') and c.source = 'campaign'),
    'paid_in_kobo', (
      select coalesce(sum(l.amount_kobo), 0) from public.ledger_entries l
       where l.account = 'paystack'
         and l.event_type = 'payment_received'
         and l.amount_kobo > 0
    ),
    'paid_out_kobo', (
      select coalesce(sum(p.amount_kobo - p.transfer_fee_kobo), 0) from public.payouts p
       where p.status = 'paid'
    ),
    'revenue_kobo', (
      select -coalesce(sum(l.amount_kobo), 0) from public.ledger_entries l
       where l.account = 'platform_revenue'
    ),
    'as_of', now()
  );
end;
$$;

-- Accepting ----------------------------------------------------------------------------

-- Returns the hire's id. Locks the request row first and nothing else that
-- other money functions lock, so it cannot deadlock with them: everything it
-- writes is new.
create function public.accept_rate_request(request uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  r public.rate_card_requests;
  today date := public.lagos_today();
  deliver date;
  handle text;
  price bigint;
  new_campaign uuid;
  new_application uuid;
  new_engagement uuid;
begin
  if me is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'creators accept requests' using errcode = '42501';
  end if;

  select q.* into r from public.rate_card_requests q
   where q.id = request and q.creator_id = me for update;
  if r.id is null then
    raise exception 'no_such_request' using errcode = 'P0001';
  end if;
  -- Past its expiry counts as lapsed even if the job has not written it yet.
  if r.status <> 'pending' or r.expires_at <= now() then
    raise exception 'request_closed' using errcode = 'P0001';
  end if;

  perform public.check_standing(me);
  if not public.identity_verified(me) then
    raise exception 'identity_required' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.listed_creators c where c.user_id = me) then
    raise exception 'profile_not_listed' using errcode = 'P0001';
  end if;
  if public.is_blocked_between(me, r.business_id) or public.is_suspended(r.business_id) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  select p.slug into handle from public.influencer_profiles p where p.user_id = me;
  price := r.quantity * r.unit_price_kobo;
  -- Two days to pay, then the turnaround: fixed now, so the creator is never
  -- asked to deliver sooner than the days they listed.
  deliver := today + 2 + r.turnaround_days;

  insert into public.campaigns
    (business_id, status, title, brief, payment_model, price_kobo, places,
     applications_close_on, post_from, deliver_by, ends_on, published_at, source)
  values
    (r.business_id, 'in_progress',
     public.rate_line_text(r.platform, r.kind, r.quantity) || ' for @' || coalesce(handle, 'creator'),
     r.brief, 'fixed', price, 1, today, today, deliver, deliver, now(), 'rate_card')
  returning id into new_campaign;

  insert into public.campaign_platforms (campaign_id, platform) values (new_campaign, r.platform);
  insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
  values (new_campaign, 1, r.platform, r.kind, r.quantity);

  -- Inserted approved: applications_notify stays quiet for a rate-card campaign.
  insert into public.applications (campaign_id, creator_id, status)
  values (new_campaign, me, 'approved')
  returning id into new_application;

  insert into public.engagements (application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by)
  values (new_application, new_campaign, r.business_id, me, price, now() + interval '48 hours')
  returning id into new_engagement;

  update public.rate_card_requests q
     set status = 'accepted', decided_at = now(),
         campaign_id = new_campaign, engagement_id = new_engagement
   where q.id = r.id;

  perform public.notify(r.business_id, 'rate_request_accepted', jsonb_build_object(
    'request_id', r.id,
    'name', public.display_name_of(me),
    'line', public.rate_line_text(r.platform, r.kind, r.quantity),
    'total_kobo', price,
    'engagement_id', new_engagement));
  return new_engagement;
end;
$$;

revoke all on function public.accept_rate_request(uuid) from public, anon;
grant execute on function public.accept_rate_request(uuid) to authenticated;
