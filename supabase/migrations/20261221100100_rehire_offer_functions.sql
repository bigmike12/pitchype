-- Rehire offers, part 2: prefilling an offer from a settled hire, sending it,
-- declining, withdrawing, lapsing and listing (design in
-- docs/superpowers/specs/2026-12-20-rehire-offers-design.md). Accepting an
-- offer is the next migration. These are the rate card's direct-ask functions
-- (20261207102000_rate_card_requests, 20261207102400_rate_card_review_fixes)
-- with the same locks, limits, lapse-on-read and notices. Nothing here
-- touches money: no payment exists until the creator accepts.
--
-- Invariants:
--   * An offer comes only from a hire of the sender's own that finished with
--     the whole price released to the creator, on a fixed-price campaign.
--   * Everything the creator is asked to agree to (brief, price, date, a
--     content offer's rights terms) is checked here, so an offer that cannot
--     be accepted is never stored. A content offer's terms run through the
--     real ugc_campaign_terms CHECK constraints, not a copy of them.
--   * Contact details in an offer are refused, never a strike (a raised error
--     writes nothing).
--   * Every function that changes an offer locks its row first; sending locks
--     the business's user row first, so two offers at once can't both pass the
--     limits.

-- Which hire an offer can come from ---------------------------------------------------------------

-- The business's own earlier hire, or an error. A hire that isn't theirs reads
-- as not found, so nothing reveals that it exists. Internal: no role has a grant.
create function public.rehire_eligible_hire(engagement uuid, me uuid)
returns public.engagements
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.engagements;
begin
  select x.* into e from public.engagements x where x.id = engagement;
  if e.id is null or e.business_id is distinct from me then
    raise exception 'no_such_engagement' using errcode = 'P0001';
  end if;
  -- A full release only (the same rule as the usage licence), and a fixed price.
  if e.status not in ('accepted', 'auto_released')
     or e.released_kobo is distinct from e.agreed_price_kobo
     or not exists (
       select 1 from public.campaigns k where k.id = e.campaign_id and k.payment_model = 'fixed'
     ) then
    raise exception 'hire_not_rehireable' using errcode = 'P0001';
  end if;
  return e;
end;
$$;

-- What the "Work with them again" form starts from: the earlier job's own
-- fields, all editable by the business. Terms are the content campaign's rights
-- terms in the shape an offer stores them, without the old campaign's id.
create function public.rehire_prefill(engagement uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  e public.engagements;
  k public.campaigns;
begin
  if me is null then
    raise exception 'sign in to offer more work' using errcode = '42501';
  end if;
  e := public.rehire_eligible_hire(engagement, me);
  select c.* into k from public.campaigns c where c.id = e.campaign_id;

  return jsonb_build_object(
    'campaign_type', k.campaign_type,
    'title', k.title,
    'brief', k.brief,
    'price_kobo', e.agreed_price_kobo,
    'deliverables', coalesce(
      (select jsonb_agg(jsonb_build_object('platform', d.platform, 'kind', d.kind, 'quantity', d.quantity)
                        order by d.position)
         from public.campaign_deliverables d where d.campaign_id = k.id),
      '[]'::jsonb),
    'terms', (select to_jsonb(t) - 'campaign_id' from public.ugc_campaign_terms t where t.campaign_id = k.id),
    'creator_name', public.display_name_of(e.creator_id),
    'engagement_id', e.id);
end;
$$;

-- Lapsing -----------------------------------------------------------------------------------------

-- Marks pending offers past their expiry as lapsed and tells each business once
-- (the status change happens once, so the notice does). `who` limits it to one
-- person's offers, as business or creator; null is everyone's. Internal: called
-- by the functions below and by lapse_rehire_offers(); no role has a grant.
create function public.lapse_due_rehire_offers(who uuid default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
  lapsed integer := 0;
begin
  for r in
    with due as (
      update public.rehire_offers o
         set status = 'lapsed', decided_at = now()
       where o.status = 'pending'
         and o.expires_at <= now()
         and (who is null or o.business_id = who or o.creator_id = who)
      returning o.id, o.business_id, o.creator_id, o.title, o.price_kobo
    )
    select * from due
  loop
    perform public.notify(r.business_id, 'rehire_offer_lapsed', jsonb_build_object(
      'offer_id', r.id,
      'name', public.display_name_of(r.creator_id),
      'title', r.title,
      'price_kobo', r.price_kobo));
    lapsed := lapsed + 1;
  end loop;
  return lapsed;
end;
$$;

-- The daily job: every due offer, everywhere.
create function public.lapse_rehire_offers()
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  select public.lapse_due_rehire_offers(null)
$$;

-- Sending -------------------------------------------------------------------------------------------

-- Returns the offer's id. The creator and the business come from the hire; the
-- business supplies the rest, which is checked here and frozen on the offer.
create function public.send_rehire_offer(
  source_engagement uuid,
  offer_title text,
  offer_brief text,
  offer_price_kobo bigint,
  offer_deliver_by date,
  offer_note text,
  offer_deliverables jsonb,
  offer_terms jsonb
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
     price_kobo, deliver_by, note, expires_at)
  values
    (me, e.creator_id, e.id, hire_type, clean_title, clean_brief, clean_deliverables, clean_terms,
     offer_price_kobo, offer_deliver_by, clean_note, now() + interval '5 days')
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

-- Answering and withdrawing -----------------------------------------------------------------------

create function public.decline_rehire_offer(offer uuid, reason text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  r public.rehire_offers;
  cleaned text := nullif(btrim(reason), '');
begin
  if me is null then
    raise exception 'sign in to answer an offer' using errcode = '42501';
  end if;
  select o.* into r from public.rehire_offers o
   where o.id = offer and o.creator_id = me for update;
  if r.id is null then
    raise exception 'no_such_offer' using errcode = 'P0001';
  end if;
  -- Past its expiry counts as lapsed even if not yet written as such.
  if r.status <> 'pending' or r.expires_at <= now() then
    raise exception 'offer_closed' using errcode = 'P0001';
  end if;
  if cleaned is not null
     and (char_length(cleaned) < 2 or char_length(cleaned) > 200
          or public.contact_detail_kind(cleaned) is not null) then
    raise exception 'reason_invalid' using errcode = 'P0001';
  end if;

  update public.rehire_offers o
     set status = 'declined', decline_reason = cleaned, decided_at = now()
   where o.id = r.id;

  perform public.notify(r.business_id, 'rehire_offer_declined', jsonb_build_object(
    'offer_id', r.id,
    'name', public.display_name_of(r.creator_id),
    'title', r.title,
    'price_kobo', r.price_kobo,
    'reason', cleaned));
end;
$$;

-- The business takes back an offer nobody has answered. The creator isn't
-- told: the offer leaves their list, as with a rate-card request.
create function public.withdraw_rehire_offer(offer uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  r public.rehire_offers;
begin
  if me is null then
    raise exception 'sign in to withdraw an offer' using errcode = '42501';
  end if;
  select o.* into r from public.rehire_offers o
   where o.id = offer and o.business_id = me for update;
  if r.id is null then
    raise exception 'no_such_offer' using errcode = 'P0001';
  end if;
  if r.status <> 'pending' or r.expires_at <= now() then
    raise exception 'offer_closed' using errcode = 'P0001';
  end if;
  update public.rehire_offers o
     set status = 'withdrawn', decided_at = now()
   where o.id = r.id;
end;
$$;

-- Reading -------------------------------------------------------------------------------------------

-- The caller's offers, newest first, with the other person's name (and a
-- creator's handle and photo for a business). No email address, no user id.
-- Both sides read the terms the offer froze: the creator what they would agree
-- to, the business what it sent.
create function public.my_rehire_offers()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  result jsonb;
begin
  if me is null then
    raise exception 'sign in to see your offers' using errcode = '42501';
  end if;
  -- Written as lapsed before they are read, so what is stored never lags what
  -- the person sees.
  perform public.lapse_due_rehire_offers(me);

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id', o.id,
             'status', o.status,
             'campaignType', o.campaign_type,
             'title', o.title,
             'brief', o.brief,
             'priceKobo', o.price_kobo,
             'deliverBy', o.deliver_by,
             'note', o.note,
             'deliverables', o.deliverables,
             'terms', o.terms,
             'declineReason', o.decline_reason,
             'expiresAt', o.expires_at,
             'createdAt', o.created_at,
             'decidedAt', o.decided_at,
             'sourceEngagementId', o.source_engagement_id,
             'engagementId', o.engagement_id,
             'counterpart',
               case
                 when o.creator_id = me then
                   jsonb_build_object('name', public.display_name_of(o.business_id),
                                      'handle', null, 'photo', null)
                 else
                   (select jsonb_build_object(
                             'name', p.display_name,
                             'handle', p.slug,
                             'photo', jsonb_build_object('mediaKey', p.media_key, 'photoVersion', p.photo_version))
                      from public.influencer_profiles p
                     where p.user_id = o.creator_id)
               end)
           order by o.created_at desc, o.id),
         '[]'::jsonb)
    into result
    from public.rehire_offers o
   where o.creator_id = me or o.business_id = me;
  return result;
end;
$$;

-- Grants --------------------------------------------------------------------------------------------
-- The helpers have no grant to any role; the functions above call them as their
-- owner. The daily job is the service role's. People use the rest signed in.

revoke all on function public.rehire_eligible_hire(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.lapse_due_rehire_offers(uuid) from public, anon, authenticated, service_role;
revoke all on function public.lapse_rehire_offers() from public, anon, authenticated;
revoke all on function public.rehire_prefill(uuid) from public, anon;
revoke all on function public.send_rehire_offer(uuid, text, text, bigint, date, text, jsonb, jsonb) from public, anon;
revoke all on function public.decline_rehire_offer(uuid, text) from public, anon;
revoke all on function public.withdraw_rehire_offer(uuid) from public, anon;
revoke all on function public.my_rehire_offers() from public, anon;
grant execute on function public.lapse_rehire_offers() to service_role;
grant execute on function public.rehire_prefill(uuid) to authenticated;
grant execute on function public.send_rehire_offer(uuid, text, text, bigint, date, text, jsonb, jsonb) to authenticated;
grant execute on function public.decline_rehire_offer(uuid, text) to authenticated;
grant execute on function public.withdraw_rehire_offer(uuid) to authenticated;
grant execute on function public.my_rehire_offers() to authenticated;
