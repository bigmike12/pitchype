-- Fixes from the final review of the rate card (design §2, §5.4 and §5.5 in
-- docs/superpowers/specs/2026-12-03-rate-card-design.md).
--
-- 1. A brand could send, withdraw and send again without end, and every send
--    emails the creator (an `always` email). A brand may now send one creator
--    at most 3 requests in any 24 hours, and ask at most 10 in all.
-- 2. The hire notices said "the place is open again" and sent creators to a
--    campaign page they can't open. They now carry `rate_card`, whether the
--    hire is a rate-card order, so the words can be right for each. The two
--    trigger functions are as they were (20261113100400, 20261117100500) plus
--    that one fact.

-- Sending: 20261207102000's body plus the two 24-hour limits --------------------------
create or replace function public.send_rate_request(line uuid, qty integer, brief text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  ln public.rate_card_lines;
  cleaned text := btrim(brief);
  new_id uuid;
begin
  if me is null or public.current_user_role() is distinct from 'business' then
    raise exception 'businesses request rate card lines' using errcode = '42501';
  end if;
  perform public.check_standing(me);
  if not public.identity_verified(me) then
    raise exception 'identity_required' using errcode = 'P0001';
  end if;

  -- The brand's row first, so two requests at once can't both pass the limits.
  perform 1 from public.users u where u.id = me for update;
  -- A request that ran out frees its place before the limits are counted.
  perform public.lapse_due_rate_requests(me);

  -- Only an active line of a listed creator. An unknown line, an inactive one
  -- and one of an unlisted, hidden or suspended creator all read the same.
  select l.* into ln
    from public.rate_card_lines l
    join public.listed_creators c on c.user_id = l.user_id
   where l.id = line and l.active;
  if ln.id is null then
    raise exception 'line_unavailable' using errcode = 'P0001';
  end if;
  if public.is_blocked_between(me, ln.user_id) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if qty is null or qty < 1 or qty > 5 then
    raise exception 'quantity_invalid' using errcode = 'P0001';
  end if;
  if cleaned is null or char_length(cleaned) < 20 or char_length(cleaned) > 2000
     or public.contact_detail_kind(cleaned) is not null then
    raise exception 'brief_invalid' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.rate_card_requests r
     where r.business_id = me and r.creator_id = ln.user_id and r.status = 'pending'
  ) then
    raise exception 'request_open' using errcode = 'P0001';
  end if;
  if (select count(*) from public.rate_card_requests r
       where r.business_id = me and r.status = 'pending') >= 5 then
    raise exception 'too_many_requests' using errcode = 'P0001';
  end if;
  -- Sent, not open: taking a request back or having it declined does not
  -- hand the brand another one. A day later the count has moved on.
  if (select count(*) from public.rate_card_requests r
       where r.business_id = me and r.creator_id = ln.user_id
         and r.created_at > now() - interval '24 hours') >= 3
     or (select count(*) from public.rate_card_requests r
          where r.business_id = me and r.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'request_limit_reached' using errcode = 'P0001';
  end if;

  insert into public.rate_card_requests
    (business_id, creator_id, line_id, platform, kind, quantity, unit_price_kobo,
     turnaround_days, brief, expires_at)
  values
    (me, ln.user_id, ln.id, ln.platform, ln.kind, qty, ln.price_kobo,
     ln.turnaround_days, cleaned, now() + interval '5 days')
  returning id into new_id;

  perform public.notify(ln.user_id, 'rate_request_received', jsonb_build_object(
    'request_id', new_id,
    'name', public.display_name_of(me),
    'line', public.rate_line_text(ln.platform, ln.kind, qty),
    'total_kobo', qty * ln.price_kobo));
  return new_id;
end;
$$;

-- Hire notices carry whether the order came from a rate card -----------------------------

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
         'rate_card', k.source = 'rate_card')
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

-- Money events on a hire: paid and work started (the other side is told),
-- and settled.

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
         'rate_card', k.source = 'rate_card')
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
