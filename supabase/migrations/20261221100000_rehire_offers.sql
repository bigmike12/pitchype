-- Rehire offers ("Work with them again"; design in
-- docs/superpowers/specs/2026-12-20-rehire-offers-design.md): a business offers
-- a creator it already worked with a new fixed-price job; accepting makes a
-- normal hire waiting for payment, exactly as accepting a rate-card request
-- does (20261207102000_rate_card_requests, 20261207102100_accept_rate_request).
-- This migration is the table and the flags only. The functions that send,
-- answer and accept an offer come in the next migrations; nothing here touches
-- money, and no payment, escrow or settlement function is changed.
--
-- An offer freezes everything the creator is asked to agree to (the brief, the
-- price, the dates, a UGC offer's rights terms), so editing the earlier hire or
-- the business's profile afterwards changes nothing about it. Nobody writes the
-- table directly: every change is one of the functions that follow. An offer is
-- open for 5 days.

create type public.rehire_offer_status
  as enum ('pending', 'accepted', 'declined', 'lapsed', 'withdrawn');

create table public.rehire_offers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.users (id) on delete restrict,
  creator_id uuid not null references public.users (id) on delete restrict,
  -- The settled hire that makes this a rehire. Kept for the record.
  source_engagement_id uuid not null references public.engagements (id) on delete restrict,
  campaign_type text not null,
  title text not null,
  brief text not null,
  -- An influencer offer: [{platform, kind, quantity}]. A UGC offer has none.
  deliverables jsonb not null default '[]'::jsonb,
  -- A UGC offer: the rights terms, in the shape of ugc_campaign_terms. Null otherwise.
  terms jsonb,
  price_kobo bigint not null,
  deliver_by date not null,
  note text,
  status public.rehire_offer_status not null default 'pending',
  decline_reason text,
  expires_at timestamptz not null,
  decided_at timestamptz,
  -- Set when the creator accepts.
  campaign_id uuid references public.campaigns (id) on delete restrict,
  engagement_id uuid references public.engagements (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint rehire_offers_type_check check (campaign_type in ('influencer', 'ugc')),
  constraint rehire_offers_title_check
    check (title = btrim(title) and char_length(title) between 3 and 120),
  constraint rehire_offers_brief_check
    check (brief = btrim(brief) and char_length(brief) between 20 and 2000),
  constraint rehire_offers_note_check
    check (note is null or (note = btrim(note) and char_length(note) between 1 and 500)),
  constraint rehire_offers_reason_check
    check (decline_reason is null
           or (decline_reason = btrim(decline_reason) and char_length(decline_reason) between 2 and 200)),
  constraint rehire_offers_deliverables_check check (jsonb_typeof(deliverables) = 'array'),
  constraint rehire_offers_price_check check (price_kobo >= 500000),
  constraint rehire_offers_terms_check check ((campaign_type = 'ugc') = (terms is not null)),
  constraint rehire_offers_accepted_check
    check ((status = 'accepted') = (engagement_id is not null)),
  constraint rehire_offers_not_self check (business_id <> creator_id)
);

-- One waiting offer per business and creator. An accepted offer whose hire
-- lapsed unpaid is no longer pending, so the business can offer again.
create unique index rehire_offers_one_pending
  on public.rehire_offers (business_id, creator_id) where status = 'pending';
create index rehire_offers_creator_idx on public.rehire_offers (creator_id, status);
create index rehire_offers_business_idx on public.rehire_offers (business_id, status);
create index rehire_offers_due_idx on public.rehire_offers (expires_at) where status = 'pending';

create trigger rehire_offers_set_updated_at
  before update on public.rehire_offers
  for each row execute function public.set_updated_at();

alter table public.rehire_offers enable row level security;
revoke all on table public.rehire_offers from anon, authenticated;
grant select on table public.rehire_offers to authenticated;

create policy "People see offers they sent or received, admins see all"
  on public.rehire_offers for select to authenticated
  using (
    creator_id = (select public.current_user_id())
    or business_id = (select public.current_user_id())
    or (select public.current_user_role()) = 'admin'
  );

-- The hidden campaign an accepted offer makes ---------------------------------------------

alter table public.campaigns drop constraint campaigns_source_check;
alter table public.campaigns
  add constraint campaigns_source_check check (source in ('campaign', 'rate_card', 'rehire'));

-- Notices stay quiet for hidden campaigns ---------------------------------------------------
-- Each function below is its latest definition with one change: the test for a
-- campaign made by a direct order was `source = 'rate_card'` and is now
-- `source <> 'campaign'`, so a rehire campaign behaves like a rate-card one.
-- The fact keeps its name `rate_card`; it now means "came from a direct offer
-- or request".

-- Was 20261207102100_accept_rate_request.sql (lines 22-74).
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
         k.source <> 'campaign'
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

-- Was 20261207102400_rate_card_review_fixes.sql (lines 101-133).
create or replace function public.engagements_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  facts jsonb;
begin
  if new.status <> 'cancelled' or old.status = 'cancelled' then
    return null;
  end if;
  select jsonb_build_object('campaign_id', k.id, 'campaign_title', k.title, 'engagement_id', new.id,
         'rate_card', k.source <> 'campaign')
    into facts
    from public.campaigns k where k.id = new.campaign_id;

  if new.cancel_reason = 'payment_expired' then
    perform public.notify(new.business_id, 'hire_lapsed',
      facts || jsonb_build_object('name', public.display_name_of(new.creator_id)));
    perform public.notify(new.creator_id, 'hire_lapsed',
      facts || jsonb_build_object('name', public.display_name_of(new.business_id)));
  elsif new.cancel_reason = 'cancelled_by_business' then
    perform public.notify(new.creator_id,
      case when new.funded_at is null then 'hire_cancelled' else 'funded_hire_cancelled' end::public.notification_kind,
      facts || jsonb_build_object('name', public.display_name_of(new.business_id)));
  elsif new.cancel_reason = 'cancelled_by_creator' and new.funded_at is not null then
    perform public.notify(new.business_id, 'funded_hire_cancelled',
      facts || jsonb_build_object('name', public.display_name_of(new.creator_id)));
  end if;
  return null;
end;
$$;

-- Was 20261207102400_rate_card_review_fixes.sql (lines 138-199).
create or replace function public.engagements_money_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  facts jsonb;
  net bigint;
  actor uuid;
  actor_role text;
begin
  select jsonb_build_object('campaign_id', k.id, 'campaign_title', k.title, 'engagement_id', new.id,
         'rate_card', k.source <> 'campaign')
    into facts
    from public.campaigns k where k.id = new.campaign_id;

  if old.status = 'awaiting_payment' and new.status = 'funded' then
    -- The business paid, so only the creator hears.
    perform public.notify(new.creator_id, 'hire_funded',
      facts || jsonb_build_object('name', public.display_name_of(new.business_id)));
  elsif old.status = 'funded' and new.status = 'in_progress' then
    -- Starting is the creator's action, so only the business hears.
    perform public.notify(new.business_id, 'work_started',
      facts || jsonb_build_object('name', public.display_name_of(new.creator_id)));
  end if;

  -- A cancellation also sets settled_at, but it is announced as
  -- funded_hire_cancelled to the side that didn't cancel, not as a settlement.
  if old.settled_at is null and new.settled_at is not null and new.cancel_reason is null then
    select coalesce(sum(-l.amount_kobo), 0) into net
      from public.ledger_entries l
     where l.engagement_id = new.id
       and l.event_type = 'hire_settled'
       and l.account = 'creator_wallet';
    -- One settlement group per hire, and every row of it carries the actor.
    select l.actor_user_id into actor
      from public.ledger_entries l
     where l.engagement_id = new.id and l.event_type = 'hire_settled'
     limit 1;
    select u.role::text into actor_role from public.users u where u.id = actor;
    facts := facts || jsonb_build_object(
      'outcome', new.settle_outcome,
      'status', new.status,
      'settled_by', actor_role,
      'released_kobo', new.released_kobo,
      'refunded_kobo', new.refunded_kobo);
    if actor is distinct from new.business_id then
      perform public.notify(new.business_id, 'engagement_settled',
        facts || jsonb_build_object('name', public.display_name_of(new.creator_id)));
    end if;
    if actor is distinct from new.creator_id then
      perform public.notify(new.creator_id, 'engagement_settled',
        facts || jsonb_build_object(
          'name', public.display_name_of(new.business_id),
          'creator_net_kobo', net,
          'creator_fee_kobo', coalesce(new.released_kobo, 0) - net));
    end if;
  end if;
  return null;
end;
$$;

-- Notification kinds ------------------------------------------------------------------------------
-- Sent by the offer functions in the next migrations (a new enum value can't be
-- used in the transaction that adds it). The facts never carry an email address.
--   rehire_offer_received  to the creator when a business makes an offer
--   rehire_offer_accepted  to the business, with the hire to pay for
--   rehire_offer_declined  to the business, with the creator's reason if given
--   rehire_offer_lapsed    to the business when five days pass unanswered

alter type public.notification_kind add value if not exists 'rehire_offer_received';
alter type public.notification_kind add value if not exists 'rehire_offer_accepted';
alter type public.notification_kind add value if not exists 'rehire_offer_declined';
alter type public.notification_kind add value if not exists 'rehire_offer_lapsed';
