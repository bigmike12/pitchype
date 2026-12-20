-- Rehire offers, part 3: the creator accepts an offer (design in
-- docs/superpowers/specs/2026-12-20-rehire-offers-design.md). Accepting makes a
-- hire waiting for payment exactly as accepting a rate-card request does
-- (20261207102100_accept_rate_request.sql): a hidden campaign, the creator's
-- already-approved application and the hire. A content (UGC) offer also gets
-- its rights terms and the creator's recorded agreement, the same rows
-- apply_to_ugc_campaign() writes (20261220100300_ugc_applications.sql). After
-- this the business pays from the hire's normal pay page and everything is the
-- ordinary escrow flow. No money, payment, approval, start, submission or
-- settlement function is changed or called.
--
-- Invariants protected:
--   * One offer makes at most one hire. The offer row is locked first and
--     decided from the locked row, so a second accept, an accept racing a
--     withdrawal, a decline or the daily lapse is a clean `offer_closed`.
--   * Everything written is new: the earlier hire, its campaign, its
--     application and the ledger are never read for update or changed.
--   * Nothing is created for a refusal (every check raises before the first
--     insert, and a raise rolls the whole call back).
--   * The hidden campaign is never `open`, so no creator browse lists it, and
--     its application is inserted already approved, so the business gets no
--     "someone applied" notice (applications_notify is quiet for any campaign
--     whose source is not 'campaign').
--   * A content offer commits only with its agreement: the campaign and its
--     terms exist before the application, and the agreement is written
--     straight after it, so the deferred applications_ugc_agreement_required
--     trigger is satisfied at commit unchanged.
--
-- Lock order and why it cannot deadlock with send_rehire_offer(): this
-- function locks ONE existing row, the offer's (`for update`), and takes no
-- lock on the business's `users` row itself. send_rehire_offer() locks the
-- business's `users` row first and then, through lapse_due_rehire_offers(), may
-- update that business's offers whose time has run out. Two sessions wait on
-- each other only if one holds an offer and wants the business row while the
-- other holds the business row and wants that same offer. Accepting holds the
-- offer only for an offer it found open (`expires_at > now()`), and sending
-- touches only offers with `expires_at <= now()` of its own, later, transaction
-- start; the one overlap is an accept that began a moment before the offer's
-- expiry and is still running when a send begins just after it. Then the
-- foreign keys of this function's inserts (a share-style lock on the business's
-- `users` row, which the send's `for update` conflicts with) and the send's
-- update of the offer could wait on each other. The database detects that wait
-- within deadlock_timeout and aborts one of the two statements: no row of
-- either has been committed, so the outcome is an error and a retry, never a
-- double hire or a half-made one. Everything else this function writes is a new
-- row that no other transaction can reference yet.
--
-- Errors (P0001 unless noted): no_such_offer, offer_closed, account_suspended /
-- activity_paused (check_standing), identity_required, offer_not_allowed,
-- offer_dates_passed, usage_terms_not_accepted, offer_terms_invalid; 42501 for
-- anyone but a creator.

create function public.accept_rehire_offer(offer uuid, accept_usage_terms boolean default false)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  r public.rehire_offers;
  today date := public.lagos_today();
  rec public.ugc_campaign_terms;
  new_campaign uuid;
  new_application uuid;
  new_engagement uuid;
begin
  if me is null or public.current_user_role() is distinct from 'influencer' then
    raise exception 'creators accept offers' using errcode = '42501';
  end if;

  -- The offer row, first and alone. A person who is not its creator finds
  -- nothing, so nothing reveals that the offer exists.
  select o.* into r from public.rehire_offers o
   where o.id = offer and o.creator_id = me for update;
  if r.id is null then
    raise exception 'no_such_offer' using errcode = 'P0001';
  end if;
  -- Past its expiry counts as lapsed even if the daily job has not written it yet.
  if r.status <> 'pending' or r.expires_at <= now() then
    raise exception 'offer_closed' using errcode = 'P0001';
  end if;

  perform public.check_standing(me);
  if not public.identity_verified(me) then
    raise exception 'identity_required' using errcode = 'P0001';
  end if;
  -- The creator needs no marketplace listing (the earlier hire is the
  -- relationship), but not a hidden, suspended or blocked one, nor a business
  -- that has been suspended since it sent the offer.
  if public.is_blocked_between(me, r.business_id)
     or public.is_suspended(r.business_id)
     or exists (select 1 from public.influencer_profiles p
                 where p.user_id = me and p.hidden_at is not null) then
    raise exception 'offer_not_allowed' using errcode = 'P0001';
  end if;
  -- Time to pay (48 hours) and still to deliver: the date was far enough away
  -- when it was sent, and is checked again now.
  if r.deliver_by < today + 3 then
    raise exception 'offer_dates_passed' using errcode = 'P0001';
  end if;
  -- A content offer grants usage rights, so the creator ticks them, as when
  -- applying to a content campaign.
  if r.campaign_type = 'ugc' and accept_usage_terms is distinct from true then
    raise exception 'usage_terms_not_accepted' using errcode = 'P0001';
  end if;
  if r.campaign_type = 'influencer' and jsonb_array_length(r.deliverables) = 0 then
    -- send_rehire_offer never stores this; a hire without posts would be unreviewable.
    raise exception 'offer_terms_invalid' using errcode = 'P0001';
  end if;

  insert into public.campaigns
    (business_id, status, campaign_type, title, brief, payment_model, price_kobo, places,
     applications_close_on, post_from, deliver_by, ends_on, published_at, source)
  values
    (r.business_id, 'in_progress', r.campaign_type, r.title, r.brief, 'fixed', r.price_kobo, 1,
     today, today, r.deliver_by, r.deliver_by, now(), 'rehire')
  returning id into new_campaign;

  if r.campaign_type = 'influencer' then
    insert into public.campaign_platforms (campaign_id, platform)
    select distinct new_campaign, (item ->> 'platform')::public.social_platform
      from jsonb_array_elements(r.deliverables) item;
    insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
    select new_campaign, pos::smallint, (item ->> 'platform')::public.social_platform,
           (item ->> 'kind')::public.deliverable_kind, (item ->> 'quantity')::smallint
      from jsonb_array_elements(r.deliverables) with ordinality as lines (item, pos);
  else
    -- The frozen terms become the campaign's terms row. They were run through
    -- the table's own CHECK constraints when the offer was sent; this insert
    -- runs them again, and a refusal here is reported as an invalid offer.
    begin
      rec := jsonb_populate_record(null::public.ugc_campaign_terms, r.terms);
      rec.campaign_id := new_campaign;
      insert into public.ugc_campaign_terms select (rec).*;
    exception when check_violation or not_null_violation or data_exception then
      raise exception 'offer_terms_invalid' using errcode = 'P0001';
    end;
  end if;

  -- Inserted approved: applications_notify stays quiet for a hidden campaign.
  insert into public.applications (campaign_id, creator_id, status)
  values (new_campaign, me, 'approved')
  returning id into new_application;

  if r.campaign_type = 'ugc' then
    -- What the creator agreed to, in the shape apply_to_ugc_campaign() stores:
    -- the campaign's own terms row, frozen as it is now.
    insert into public.usage_agreements (application_id, campaign_id, creator_id, terms)
    select new_application, new_campaign, me, to_jsonb(t)
      from public.ugc_campaign_terms t where t.campaign_id = new_campaign
    on conflict (application_id) do nothing;
  end if;

  insert into public.engagements (application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by)
  values (new_application, new_campaign, r.business_id, me, r.price_kobo, now() + interval '48 hours')
  returning id into new_engagement;

  update public.rehire_offers o
     set status = 'accepted', decided_at = now(),
         campaign_id = new_campaign, engagement_id = new_engagement
   where o.id = r.id;

  perform public.notify(r.business_id, 'rehire_offer_accepted', jsonb_build_object(
    'offer_id', r.id,
    'name', public.display_name_of(me),
    'title', r.title,
    'total_kobo', r.price_kobo,
    'engagement_id', new_engagement));
  return new_engagement;
end;
$$;

revoke all on function public.accept_rehire_offer(uuid, boolean) from public, anon;
grant execute on function public.accept_rehire_offer(uuid, boolean) to authenticated;
