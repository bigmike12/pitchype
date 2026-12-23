-- Approval before posting on the two ways of hiring that skip a campaign
-- (design: docs/superpowers/specs/2026-12-20-post-approval-design.md): a rate-card
-- request and a rehire offer can carry the business's "creators send a draft
-- for approval before they post" switch. It is frozen on the request or offer
-- when it is sent and copied to the hidden campaign the creator's acceptance
-- makes, where the gate on submissions (20261223100100) already reads it.
--
-- Also fixes the rehire carry-over of ugc_campaign_terms.post_on (added
-- 20261223100400, not null): a UGC offer whose terms leave post_on out used to
-- come out of jsonb_populate_record as null and be refused as offer_terms_invalid.
-- Now a missing post_on reads as none, and a post_on the source campaign had
-- is copied into the frozen terms and, on acceptance, onto the hidden campaign's
-- terms row.
--
-- Invariants:
--   * No money function changes, and none is called here: start_payment,
--     record_card_payment, settle_money, settle_engagement_internal,
--     approve_application, start_engagement, submit_work, accept_submission,
--     decide_dispute and record_click are untouched. A request, an offer and
--     their acceptance still move no money; only the hire's later payment does.
--   * The switch is fixed when the request or offer is sent. No function updates
--     the column, and the roles that read these tables (authenticated) hold
--     SELECT only, so a sent request or offer cannot be edited into asking for
--     more or less than the creator saw. The server role writes both tables only
--     through the functions below.
--   * Both ways hire at a fixed price, so campaigns_drafts_fixed_check holds for
--     the hidden campaign by construction. Default false: every request and
--     offer from before this change reads false, and behaves as it did.
--   * Each of the four functions is the newest definition of it, with only the
--     lines for the new column (and the post_on default) added. The locks, checks,
--     limits, notices and error codes are the ones already there.

alter table public.rate_card_requests
  add column drafts_required boolean not null default false;
alter table public.rehire_offers
  add column drafts_required boolean not null default false;

-- Sending a rate-card request ------------------------------------------------------------
-- 20261207102400's body (itself 20261207102000's plus the 24-hour limits), plus
-- the frozen switch. The old signature is dropped so the new, defaulted one is the only one.
drop function public.send_rate_request(uuid, integer, text);

create or replace function public.send_rate_request(line uuid, qty integer, brief text, require_draft boolean default false)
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
     turnaround_days, brief, expires_at, drafts_required)
  values
    (me, ln.user_id, ln.id, ln.platform, ln.kind, qty, ln.price_kobo,
     ln.turnaround_days, cleaned, now() + interval '5 days', coalesce(require_draft, false))
  returning id into new_id;

  perform public.notify(ln.user_id, 'rate_request_received', jsonb_build_object(
    'request_id', new_id,
    'name', public.display_name_of(me),
    'line', public.rate_line_text(ln.platform, ln.kind, qty),
    'total_kobo', qty * ln.price_kobo));
  return new_id;
end;
$$;

revoke all on function public.send_rate_request(uuid, integer, text, boolean) from public, anon;
grant execute on function public.send_rate_request(uuid, integer, text, boolean) to authenticated;

-- Accepting a rate-card request ----------------------------------------------------------
-- 20261207102100's body, plus the frozen switch written onto the hidden campaign. Same
-- signature, so the grants stand.
create or replace function public.accept_rate_request(request uuid)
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
     applications_close_on, post_from, deliver_by, ends_on, published_at, source, drafts_required)
  values
    (r.business_id, 'in_progress',
     public.rate_line_text(r.platform, r.kind, r.quantity) || ' for @' || coalesce(handle, 'creator'),
     r.brief, 'fixed', price, 1, today, today, deliver, deliver, now(), 'rate_card', r.drafts_required)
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

-- Sending a rehire offer -----------------------------------------------------------------
-- 20261221100100's body, plus the frozen switch and the post_on default.
drop function public.send_rehire_offer(uuid, text, text, bigint, date, text, jsonb, jsonb);

create function public.send_rehire_offer(
  source_engagement uuid,
  offer_title text,
  offer_brief text,
  offer_price_kobo bigint,
  offer_deliver_by date,
  offer_note text,
  offer_deliverables jsonb,
  offer_terms jsonb,
  offer_require_draft boolean default false
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  today date := public.lagos_today();
  e public.engagements;
  hire_type text;
  clean_title text := btrim(offer_title);
  clean_brief text := btrim(offer_brief);
  clean_note text := nullif(btrim(offer_note), '');
  clean_deliverables jsonb := '[]'::jsonb;
  clean_terms jsonb;
  rec public.ugc_campaign_terms;
  new_id uuid;
begin
  if me is null or public.current_user_role() is distinct from 'business' then
    raise exception 'businesses offer more work' using errcode = '42501';
  end if;
  perform public.check_standing(me);
  if not public.identity_verified(me) then
    raise exception 'identity_required' using errcode = 'P0001';
  end if;

  -- The business's row first, so two offers at once can't both pass the limits.
  perform 1 from public.users u where u.id = me for update;
  -- An offer that ran out frees its place before the limits are counted.
  perform public.lapse_due_rehire_offers(me);

  e := public.rehire_eligible_hire(source_engagement, me);
  select k.campaign_type into hire_type from public.campaigns k where k.id = e.campaign_id;

  -- The creator needs no marketplace listing (the earlier hire is the
  -- relationship), but not a hidden, suspended or blocked one.
  if public.is_blocked_between(me, e.creator_id)
     or public.is_suspended(e.creator_id)
     or exists (select 1 from public.influencer_profiles p
                 where p.user_id = e.creator_id and p.hidden_at is not null) then
    raise exception 'offer_not_allowed' using errcode = 'P0001';
  end if;

  -- What the creator reads. The words say "brief" for all of these, as the
  -- rate card's do; the brief, the title and the note are all free text.
  if clean_title is null or char_length(clean_title) < 5 or char_length(clean_title) > 100
     or clean_brief is null or char_length(clean_brief) < 20 or char_length(clean_brief) > 2000
     or (clean_note is not null and char_length(clean_note) > 500)
     or public.contact_detail_kind(clean_title) is not null
     or public.contact_detail_kind(clean_brief) is not null
     or (clean_note is not null and public.contact_detail_kind(clean_note) is not null) then
    raise exception 'brief_invalid' using errcode = 'P0001';
  end if;
  -- Whole naira, as for a campaign (campaigns_fixed_price_check).
  if offer_price_kobo is null or offer_price_kobo < 500000 or offer_price_kobo > 10000000000
     or offer_price_kobo % 100 <> 0 then
    raise exception 'price_invalid' using errcode = 'P0001';
  end if;
  -- Time for them to answer (up to 5 days) and still to make it.
  if offer_deliver_by is null or offer_deliver_by < today + 8 then
    raise exception 'offer_dates_passed' using errcode = 'P0001';
  end if;

  if hire_type = 'influencer' then
    -- Posts on named platforms; no rights terms.
    if offer_terms is not null and jsonb_typeof(offer_terms) <> 'null' then
      raise exception 'offer_terms_invalid' using errcode = 'P0001';
    end if;
    if offer_deliverables is null or jsonb_typeof(offer_deliverables) <> 'array'
       or jsonb_array_length(offer_deliverables) not between 1 and 6 then
      raise exception 'offer_terms_invalid' using errcode = 'P0001';
    end if;
    begin
      select jsonb_agg(jsonb_build_object('platform', d.platform, 'kind', d.kind, 'quantity', d.quantity)
                       order by d.position)
        into clean_deliverables
        from rows from (
               jsonb_to_recordset(offer_deliverables)
                 as (platform public.social_platform, kind public.deliverable_kind, quantity smallint)
             ) with ordinality as d (platform, kind, quantity, position);
    exception when data_exception then
      -- An unknown platform or kind, a number that isn't one, a line that isn't an object.
      raise exception 'offer_terms_invalid' using errcode = 'P0001';
    end;
    -- The same pairs and quantities a campaign's deliverables allow.
    if exists (
      select 1 from jsonb_to_recordset(clean_deliverables)
               as d (platform public.social_platform, kind public.deliverable_kind, quantity smallint)
       where d.platform is null or d.kind is null or d.quantity is null
          or d.quantity not between 1 and 20
          or not public.deliverable_kind_allowed(d.platform, d.kind)
    ) then
      raise exception 'offer_terms_invalid' using errcode = 'P0001';
    end if;
  else
    -- Content (UGC): the rights terms, and no list of posts.
    if offer_deliverables is not null and jsonb_typeof(offer_deliverables) <> 'null'
       and offer_deliverables <> '[]'::jsonb then
      raise exception 'offer_terms_invalid' using errcode = 'P0001';
    end if;
    if offer_terms is null or jsonb_typeof(offer_terms) <> 'object' then
      raise exception 'offer_terms_invalid' using errcode = 'P0001';
    end if;
    begin
      -- Read the terms into the table's own row type, then insert that row into
      -- a throwaway copy of ugc_campaign_terms that carries its CHECK
      -- constraints and NOT NULLs, so the table's rules are the rules and no
      -- copy of them lives here. A subtransaction undoes the failed insert.
      rec := jsonb_populate_record(null::public.ugc_campaign_terms, offer_terms);
      -- Terms written before post_on existed, or by a caller that leaves it out,
      -- mean no posting duty (the column is not null).
      rec.post_on := coalesce(rec.post_on, '{}');
      -- Every key must be a column (and not the old campaign's id); a typo is
      -- refused, not silently dropped.
      if exists (select 1 from jsonb_object_keys(offer_terms) key
                  where key = 'campaign_id' or not (to_jsonb(rec) ? key)) then
        raise exception 'offer_terms_invalid' using errcode = 'P0001';
      end if;
      clean_terms := to_jsonb(rec) - 'campaign_id';
      rec.campaign_id := gen_random_uuid();
      if to_regclass('pg_temp.rehire_terms_trial') is not null then
        drop table pg_temp.rehire_terms_trial;
      end if;
      create temporary table rehire_terms_trial (like public.ugc_campaign_terms including constraints)
        on commit drop;
      execute 'insert into pg_temp.rehire_terms_trial select ($1).*' using rec;
    exception when check_violation or not_null_violation or data_exception then
      raise exception 'offer_terms_invalid' using errcode = 'P0001';
    end;
    -- Frozen words are stored as they were typed, so untidy ones are refused
    -- rather than quietly changed: no blank text, no spaces at either end.
    if jsonb_path_exists(clean_terms,
         'strict $.** ? (@.type() == "string" && (@ == "" || @ like_regex "^\\s" || @ like_regex "\\s$"))') then
      raise exception 'offer_terms_invalid' using errcode = 'P0001';
    end if;
    -- The creator reads these words too: no contact details in any of them.
    if public.contact_detail_kind(
         (select string_agg(v #>> '{}', ' ')
            from jsonb_path_query(clean_terms, 'strict $.** ? (@.type() == "string")') v)
       ) is not null then
      raise exception 'brief_invalid' using errcode = 'P0001';
    end if;
  end if;

  if exists (
    select 1 from public.rehire_offers o
     where o.business_id = me and o.creator_id = e.creator_id and o.status = 'pending'
  ) then
    raise exception 'open_offer_exists' using errcode = 'P0001';
  end if;
  if (select count(*) from public.rehire_offers o
       where o.business_id = me and o.status = 'pending') >= 5 then
    raise exception 'offer_limit_reached' using errcode = 'P0001';
  end if;
  -- Sent, not open: taking an offer back or having it declined does not hand
  -- the business another one. A day later the count has moved on.
  if (select count(*) from public.rehire_offers o
       where o.business_id = me and o.creator_id = e.creator_id
         and o.created_at > now() - interval '24 hours') >= 3
     or (select count(*) from public.rehire_offers o
          where o.business_id = me and o.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'offer_limit_reached' using errcode = 'P0001';
  end if;

  insert into public.rehire_offers
    (business_id, creator_id, source_engagement_id, campaign_type, title, brief, deliverables, terms,
     price_kobo, deliver_by, note, expires_at, drafts_required)
  values
    (me, e.creator_id, e.id, hire_type, clean_title, clean_brief, clean_deliverables, clean_terms,
     offer_price_kobo, offer_deliver_by, clean_note, now() + interval '5 days', coalesce(offer_require_draft, false))
  returning id into new_id;

  perform public.notify(e.creator_id, 'rehire_offer_received', jsonb_build_object(
    'offer_id', new_id,
    'name', public.display_name_of(me),
    'title', clean_title,
    'price_kobo', offer_price_kobo,
    'deliver_by', offer_deliver_by));
  return new_id;
end;
$$;

revoke all on function public.send_rehire_offer(uuid, text, text, bigint, date, text, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.send_rehire_offer(uuid, text, text, bigint, date, text, jsonb, jsonb, boolean) to authenticated;

-- Accepting a rehire offer ---------------------------------------------------------------
-- 20261221100200's body, plus the frozen switch and the post_on default. Same signature.
create or replace function public.accept_rehire_offer(offer uuid, accept_usage_terms boolean default false)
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
     applications_close_on, post_from, deliver_by, ends_on, published_at, source, drafts_required)
  values
    (r.business_id, 'in_progress', r.campaign_type, r.title, r.brief, 'fixed', r.price_kobo, 1,
     today, today, r.deliver_by, r.deliver_by, now(), 'rehire', r.drafts_required)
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
      -- An offer frozen before post_on existed carries none.
      rec.post_on := coalesce(rec.post_on, '{}');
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
