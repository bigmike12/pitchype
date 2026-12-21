-- Proves accepting a rehire offer (migration 20261221100200): the hidden
-- campaign, application and hire it makes for a posts offer and a content (UGC)
-- offer, that the content offer's frozen rights terms and the creator's
-- agreement arrive intact, every refusal (closed, expired, blocked, suspended,
-- hidden, out of standing, identity, dates, terms not ticked, wrong person)
-- leaving nothing behind, that the hidden campaign stays out of every list and
-- count, that the earlier hire, its campaign and the ledger are untouched, and
-- that the new hire is paid, delivered and settled by the unchanged money
-- functions. Sending, declining, withdrawing and lapsing are
-- rehire_offers_send.test.sql. Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(85);

-- People ------------------------------------------------------------------------------
-- Businesses: A main, B whose account is suspended after it sends, Admin Efua.
-- Creators c1..c20 (c19 is a stranger who owns no offer):
--   1 content hire (paid and settled below), 2 posts hire (paid and settled below),
--   3 hire that lapses unpaid, 4 content offer accepted without ticking the terms first,
--   5 double accept, 6 expires this very second, 7 withdrawn, 8 declined, 9 lapsed,
--   10 blocked, 11 suspended, 12 paused, 13 business suspended, 14 dates too close,
--   15 dates just far enough, 16 hidden, 17 identity unverified, 18 a content offer
--   whose stored terms break a table rule, 20 blocked the business.
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000ca' || lpad(n::text, 3, '0'))::uuid,
       ('fc000000-0000-0000-0000-0000000ca' || lpad(n::text, 3, '0'))::uuid,
       'biz' || n || '.rehireaccept@example.com', case when n = 9 then 'admin' else 'business' end::public.user_role
  from generate_series(1, 9) n where n in (1, 2, 9);
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000cb' || lpad((100 + n)::text, 3, '0'))::uuid,
       ('fc000000-0000-0000-0000-0000000cb' || lpad((100 + n)::text, 3, '0'))::uuid,
       'cre' || n || '.rehireaccept@example.com', 'influencer'
  from generate_series(1, 20) n;

insert into public.business_profiles (user_id, business_name, contact_name, state, city)
select u.id, 'Biz ' || right(u.id::text, 4), 'Contact ' || right(u.id::text, 4), 'Lagos', 'Ikeja'
  from public.users u where u.email like 'biz%.rehireaccept@example.com' and u.role = 'business';
update public.business_profiles set business_name = 'Ada Offers' where user_id = '00000000-0000-0000-0000-0000000ca001';
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published)
select u.id, 'Creator ' || right(u.id::text, 3), 'Oyo', 'Ibadan', 'cre-' || right(u.id::text, 3), '{fashion}', true
  from public.users u where u.email like 'cre%.rehireaccept@example.com';

-- Helpers ----------------------------------------------------------------------------------
-- A settled hire to rehire from (as in rehire_offers_send.test.sql).
create function public.rt_hire(n integer, biz uuid, cre uuid, ctype text default 'influencer')
returns uuid
language plpgsql
as $$
declare
  suffix text := lpad(n::text, 12, '0');
  camp uuid := ('ca000000-0000-0000-0000-' || suffix)::uuid;
  app uuid := ('ad000000-0000-0000-0000-' || suffix)::uuid;
  eng uuid := ('ee000000-0000-0000-0000-' || suffix)::uuid;
begin
  insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                                applications_close_on, deliver_by, published_at, submitted_at)
  values (camp, biz, 'in_progress', ctype, 'Earlier job ' || n,
          'The brief of the earlier job, long enough.', 6000000, 1,
          public.lagos_today() - 5, public.lagos_today() - 1, now(), now());
  if ctype = 'ugc' then
    insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, deliverables_per_creator,
                                           script_mode, rights_organic_social, rights_territory, rights_months)
    values (camp, 'Shea body butter', 'Show how it feels', 'video', 2, 'creator_writes', true, 'nigeria', 6);
  else
    insert into public.campaign_platforms (campaign_id, platform, min_followers) values (camp, 'instagram', '1k_5k');
    insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
    values (camp, 1, 'instagram', 'reel', 2);
  end if;
  insert into public.applications (id, campaign_id, creator_id, status) values (app, camp, cre, 'approved');
  if ctype = 'ugc' then
    insert into public.usage_agreements (application_id, campaign_id, creator_id, terms)
    select app, camp, cre, to_jsonb(t) from public.ugc_campaign_terms t where t.campaign_id = camp;
  end if;
  insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, status,
                                  agreed_price_kobo, pay_by, settled_at, settle_outcome, released_kobo, refunded_kobo)
  values (eng, app, camp, biz, cre, 'accepted', 6000000, now() + interval '48 hours',
          now() - interval '2 days', 'release', 6000000, 0);
  return eng;
end;
$$;

-- Valid UGC rights terms, as the offer stores them.
create function public.rt_terms(changes jsonb default '{}')
returns jsonb
language sql
immutable
as $$
  select '{"product":"Shea body butter","objective":"Show how it feels","content_format":"video",
           "usage_platforms":["instagram"],"max_video_seconds":60,"deliverables_per_creator":2,
           "talking_points":["Soft skin"],"dos":[],"donts":[],"script_mode":"creator_writes","script":null,
           "languages":["english"],"equipment_note":null,"samples_required":true,
           "rights_organic_social":true,"rights_paid_ads":false,"rights_website":false,
           "rights_product_pages":false,"rights_email":false,"rights_repost_by_others":false,
           "rights_portfolio":true,"rights_months":6,"rights_territory":"nigeria"}'::jsonb || changes
$$;

create function public.rt_send(
  src uuid,
  offer_title text default 'Second job',
  offer_deliverables jsonb default '[{"platform":"instagram","kind":"reel","quantity":2}]',
  offer_terms jsonb default null
)
returns uuid
language sql
as $$
  select public.send_rehire_offer(src, offer_title, 'Make us another video about the new range, please.',
                                  6000000, public.lagos_today() + 10, null, offer_deliverables, offer_terms)
$$;
grant execute on function public.rt_send(uuid, text, jsonb, jsonb) to authenticated;

create temp table offer_ids (label text primary key, id uuid not null);
grant select on offer_ids to authenticated;

-- An offer written straight into the table, for states the functions would not
-- let a person reach (a blocked pair, a lapsed offer). Its source hire is made too.
create function public.rt_put(
  label text, n integer, ctype text default 'influencer', days_out integer default 10,
  st text default 'pending', expires timestamptz default now() + interval '5 days',
  biz uuid default '00000000-0000-0000-0000-0000000ca001',
  terms jsonb default null
)
returns uuid
language plpgsql
as $$
declare
  cre uuid := ('00000000-0000-0000-0000-0000000cb' || lpad((100 + n)::text, 3, '0'))::uuid;
  eng uuid := public.rt_hire(100 + n, biz, cre, ctype);
  new_id uuid;
begin
  insert into public.rehire_offers (business_id, creator_id, source_engagement_id, campaign_type, title, brief,
                                    deliverables, terms, price_kobo, deliver_by, status, decided_at, expires_at)
  values (biz, cre, eng, ctype, 'Offer ' || label, 'The brief of an offer, long enough.',
          case when ctype = 'influencer' then '[{"platform":"instagram","kind":"reel","quantity":1}]'::jsonb
               else '[]'::jsonb end,
          case when ctype = 'ugc' then coalesce(terms, public.rt_terms()) end,
          6000000, public.lagos_today() + days_out, st::public.rehire_offer_status,
          case when st = 'pending' then null else now() end, expires)
  returning id into new_id;
  insert into offer_ids values (label, new_id);
  return new_id;
end;
$$;

-- Pays, delivers and settles a hire through the unchanged money functions, as
-- the people and the card payment would: pay, start, submit, accept.
create function public.rt_run(eng uuid, biz_sub text, cre_sub text)
returns void
language plpgsql
as $$
declare
  started jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', biz_sub)::text, true);
  started := public.start_payment(eng, true);
  perform public.record_card_payment(started ->> 'reference', (started ->> 'card_amount_kobo')::bigint,
    95406, 'evt-rehire-' || eng, '{}');
  perform set_config('request.jwt.claims', json_build_object('sub', cre_sub)::text, true);
  perform public.start_engagement(eng);
  perform public.submit_work(eng, null, array['https://x.com/p/1'], null);
  perform set_config('request.jwt.claims', json_build_object('sub', biz_sub)::text, true);
  perform public.accept_submission(eng);
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Earlier hires. A with c1 (content), c2 and c3 (posts); the rest are made by rt_put.
select public.rt_hire(1, '00000000-0000-0000-0000-0000000ca001', '00000000-0000-0000-0000-0000000cb101', 'ugc');
select public.rt_hire(2, '00000000-0000-0000-0000-0000000ca001', '00000000-0000-0000-0000-0000000cb102');
select public.rt_hire(3, '00000000-0000-0000-0000-0000000ca001', '00000000-0000-0000-0000-0000000cb103');

-- The offers, sent the real way where the real way is open --------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000ca001"}';
select public.rt_send('ee000000-0000-0000-0000-000000000001', 'Second content job', '[]', public.rt_terms());
select public.rt_send('ee000000-0000-0000-0000-000000000002', 'Rehire two reels',
  '[{"platform":"instagram","kind":"reel","quantity":2},{"platform":"tiktok","kind":"video","quantity":1},
    {"platform":"instagram","kind":"story","quantity":3}]');
select public.rt_send('ee000000-0000-0000-0000-000000000003', 'Rehire to lapse');
reset role;
insert into offer_ids select 'u1', id from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000cb101';
insert into offer_ids select 'i2', id from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000cb102';
insert into offer_ids select 'l3', id from public.rehire_offers where creator_id = '00000000-0000-0000-0000-0000000cb103';

-- Offers written directly, one per refusal.
select public.rt_put('u4', 4, 'ugc');
select public.rt_put('d5', 5);
select public.rt_put('x6', 6, expires => now());
select public.rt_put('w7', 7, st => 'withdrawn');
select public.rt_put('n8', 8, st => 'declined');
select public.rt_put('p9', 9, st => 'lapsed');
select public.rt_put('b10', 10);
select public.rt_put('s11', 11);
select public.rt_put('a12', 12);
select public.rt_put('z13', 13, biz => '00000000-0000-0000-0000-0000000ca002');
select public.rt_put('t14', 14, days_out => 2);
select public.rt_put('t15', 15, days_out => 3);
select public.rt_put('h16', 16);
select public.rt_put('v17', 17);
select public.rt_put('k20', 20);
select public.rt_put('bad18', 18, 'ugc', terms => public.rt_terms('{"rights_organic_social":false}'));

insert into public.user_blocks (blocker_id, blocked_id)
values ('00000000-0000-0000-0000-0000000ca001', '00000000-0000-0000-0000-0000000cb110');
insert into public.user_blocks (blocker_id, blocked_id)
values ('00000000-0000-0000-0000-0000000cb120', '00000000-0000-0000-0000-0000000ca001');
update public.users set suspended_at = now() where id = '00000000-0000-0000-0000-0000000cb111';
update public.users set messaging_restricted_until = now() + interval '3 days'
 where id = '00000000-0000-0000-0000-0000000cb112';
update public.influencer_profiles set hidden_at = now(), hidden_reason = 'Test'
 where user_id = '00000000-0000-0000-0000-0000000cb116';
delete from public.notifications;

-- Where the lists stand before anything is accepted (read as the people who see them).
create temp table before_counts (
  open_n integer, ugc_n integer, total integer, live integer, review integer, own_visible integer,
  campaigns integer, applications integer, engagements integer, ledger integer, notices_a integer
);
insert into before_counts
select 0, 0, 0, 0,
       (select count(*)::int from public.campaigns where status = 'pending_review'),
       (select count(*)::int from public.campaigns where business_id = '00000000-0000-0000-0000-0000000ca001'
                                                       and source = 'campaign'),
       (select count(*)::int from public.campaigns), (select count(*)::int from public.applications),
       (select count(*)::int from public.engagements), (select count(*)::int from public.ledger_entries),
       (select count(*)::int from public.notifications where user_id = '00000000-0000-0000-0000-0000000ca001');
-- (The functions read the caller from the JWT claims, so the owner can speak for each person.)
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb102"}';
update before_counts set open_n = public.open_campaign_count(), ugc_n = public.open_ugc_campaign_count();
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000ca009"}';
update before_counts set total = (public.admin_platform_overview() ->> 'campaigns_total')::int,
                         live = (public.admin_platform_overview() ->> 'campaigns_live')::int;

-- The earlier hire, its campaign, its application and the ledger, as they are before.
create temp table before_source as
  select md5(to_jsonb(e)::text) as eng, md5(to_jsonb(k)::text) as camp, md5(to_jsonb(a)::text) as app
    from public.engagements e
    join public.campaigns k on k.id = e.campaign_id
    join public.applications a on a.id = e.application_id
   where e.id = 'ee000000-0000-0000-0000-000000000002';

grant select on before_counts, before_source to authenticated;

-- Grants and shape of the function ------------------------------------------------------
select ok(
  has_function_privilege('authenticated', 'public.accept_rehire_offer(uuid, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.accept_rehire_offer(uuid, boolean)', 'execute'),
  'signed-in people can accept an offer and visitors cannot');
select ok(
  (select p.prosecdef and p.proconfig @> array['search_path=""']
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'accept_rehire_offer'),
  'accepting is security definer with an empty search path');
-- Lock order. Accepting itself locks only the offer row and never names the
-- users table. (Its inserts do take a share-style lock on the business's users
-- row through a foreign key, first at the engagement insert, which is why
-- 20261221100300 makes the lapse skip locked offers.) Structural guard: no
-- mention of the users table, and its only explicit row lock is the offer's
-- own (`for update` once).
select ok(
  (select p.prosrc !~* 'public\.users'
          and (select count(*) from regexp_matches(p.prosrc, 'for update', 'gi')) = 1
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'accept_rehire_offer'),
  'it locks only the offer row itself and never names the users table');

-- Who may accept ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000ca001"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'u1'), true) $$,
  '42501', null, 'a business cannot accept');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000ca009"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'u1'), true) $$,
  '42501', null, 'an admin cannot accept');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb119"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'u1'), true) $$,
  'P0001', 'no_such_offer', 'another creator cannot accept the offer');
select throws_ok($$ select public.accept_rehire_offer(gen_random_uuid(), true) $$,
  'P0001', 'no_such_offer', 'an offer that does not exist reads the same');
set local role anon;
set local request.jwt.claims = '{}';
select throws_ok($$ select public.accept_rehire_offer(gen_random_uuid(), true) $$, '42501', null,
  'a visitor cannot accept');

-- Refusals: nothing is created --------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb106"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'x6'), false) $$,
  'P0001', 'offer_closed', 'an offer at its expiry second is closed');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb107"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'w7'), false) $$,
  'P0001', 'offer_closed', 'a withdrawn offer cannot be accepted');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb108"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'n8'), false) $$,
  'P0001', 'offer_closed', 'a declined offer cannot be accepted');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb109"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'p9'), false) $$,
  'P0001', 'offer_closed', 'a lapsed offer cannot be accepted');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb110"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'b10'), false) $$,
  'P0001', 'offer_not_allowed', 'a creator the business has blocked cannot accept');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb120"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'k20'), false) $$,
  'P0001', 'offer_not_allowed', 'nor a creator who blocked the business');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb111"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 's11'), false) $$,
  'P0001', 'account_suspended', 'a suspended creator cannot accept');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb112"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'a12'), false) $$,
  'P0001', 'activity_paused', 'a creator out of standing cannot accept');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb116"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'h16'), false) $$,
  'P0001', 'offer_not_allowed', 'a creator an admin has hidden cannot accept');
reset role;
update public.users set suspended_at = now() where id = '00000000-0000-0000-0000-0000000ca002';
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb113"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'z13'), false) $$,
  'P0001', 'offer_not_allowed', 'an offer from a business suspended since it was sent cannot be accepted');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb114"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 't14'), false) $$,
  'P0001', 'offer_dates_passed', 'an offer whose delivery date is under three days away cannot be accepted');
reset role;
update public.identity_settings set checks_required = true;
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb117"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'v17'), false) $$,
  'P0001', 'identity_required', 'an unverified creator is refused when identity checks are on');
reset role;
update public.identity_settings set checks_required = false;
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb104"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'u4'), false) $$,
  'P0001', 'usage_terms_not_accepted', 'a content offer is refused without ticking the usage terms');
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'u4')) $$,
  'P0001', 'usage_terms_not_accepted', 'and when the terms are not mentioned at all');
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'u4'), null) $$,
  'P0001', 'usage_terms_not_accepted', 'or null');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb118"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'bad18'), true) $$,
  'P0001', 'offer_terms_invalid', 'rights terms that break a table rule are refused, not stored');
reset role;

select is(
  (select row(count(*)::int, (select count(*)::int from public.applications), (select count(*)::int from public.engagements))::text
     from public.campaigns),
  (select row(campaigns, applications, engagements)::text from before_counts),
  'none of those refusals made a campaign, an application or a hire');
select is((select count(*)::int from public.rehire_offers where status = 'accepted'), 0, 'and no offer was marked accepted');

-- Accepting twice ----------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb105"}';
select isnt(public.accept_rehire_offer((select id from offer_ids where label = 'd5'), false), null,
  'Chidi accepts a posts offer and gets the hire''s id');
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'd5'), false) $$,
  'P0001', 'offer_closed', 'accepting a second time is refused');
reset role;
select is((select count(*)::int from public.engagements e where e.creator_id = '00000000-0000-0000-0000-0000000cb105'
             and e.status = 'awaiting_payment'), 1, 'and there is still one new hire');
select is((select count(*)::int from public.campaigns k
            join public.engagements e on e.campaign_id = k.id
           where e.creator_id = '00000000-0000-0000-0000-0000000cb105' and k.source = 'rehire'), 1,
  'and one hidden campaign');

-- The date boundary: exactly three days away is far enough -------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb115"}';
select lives_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 't15'), false) $$,
  'an offer three days from delivery can still be accepted');
reset role;

-- A content offer, accepted after ticking the terms -------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb104"}';
select lives_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'u4'), true) $$,
  'a content offer is accepted once the usage terms are ticked');
reset role;
create temp table u4 as
  select e.id as eng, e.campaign_id as camp, e.application_id as app from public.engagements e
   where e.creator_id = '00000000-0000-0000-0000-0000000cb104' and e.status = 'awaiting_payment';
select is(
  (select row(k.campaign_type, k.source, k.status, k.places, k.payment_model, k.price_kobo, k.checkpoints_enabled,
              cardinality(k.final_requirements), k.destination_url is null, k.deliver_by = k.ends_on)::text
     from public.campaigns k where k.id = (select camp from u4)),
  row('ugc'::text, 'rehire'::text, 'in_progress'::public.campaign_status, 1, 'fixed'::public.payment_model, 6000000::bigint,
      false, 0, true, true)::text,
  'it makes a hidden content campaign with the shape every content campaign has');
select is(
  (select to_jsonb(t) - 'campaign_id' from public.ugc_campaign_terms t where t.campaign_id = (select camp from u4)),
  (select o.terms || '{"post_on": []}'::jsonb from public.rehire_offers o where o.id = (select id from offer_ids where label = 'u4')),
  'carrying the rights terms the offer froze (and no posting duty, which an offer frozen before post_on existed reads as)');
select is((select count(*)::int from public.campaign_platforms where campaign_id = (select camp from u4))
        + (select count(*)::int from public.campaign_deliverables where campaign_id = (select camp from u4)), 0,
  'and no platform or deliverable rows');
select is(
  (select row(u.campaign_id = (select camp from u4), u.creator_id, u.accepted_at = now())::text
     from public.usage_agreements u where u.application_id = (select app from u4)),
  row(true, '00000000-0000-0000-0000-0000000cb104'::uuid, true)::text,
  'the creator''s agreement is recorded with the application, accepted now');
select is(
  (select u.terms from public.usage_agreements u where u.application_id = (select app from u4)),
  (select to_jsonb(t) from public.ugc_campaign_terms t where t.campaign_id = (select camp from u4)),
  'its terms are exactly the new campaign''s terms row, as applying records them');
select is(
  (select a.status::text from public.applications a where a.id = (select app from u4)),
  'approved', 'the application is already approved');
set constraints all immediate;
select pass('the deferred agreement check is satisfied at commit');
set constraints all deferred;

-- A posts offer, accepted ---------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb102"}';
select isnt(public.accept_rehire_offer((select id from offer_ids where label = 'i2'), false), null,
  'Bayo accepts a posts offer (the terms box is for content offers only)');
reset role;

select is((select count(*)::int from public.campaigns where title = 'Rehire two reels'), 1, 'one hidden campaign was made');
select is(
  (select row(k.business_id, k.campaign_type, k.status, k.places, k.price_kobo, k.payment_model,
              k.applications_close_on, k.post_from, k.deliver_by, k.ends_on, k.checkpoints_enabled,
              k.approved_at is null, k.published_at is not null, k.source)::text
     from public.campaigns k where k.title = 'Rehire two reels'),
  row('00000000-0000-0000-0000-0000000ca001'::uuid, 'influencer'::text, 'in_progress'::public.campaign_status, 1, 6000000::bigint,
      'fixed'::public.payment_model, public.lagos_today(), public.lagos_today(),
      public.lagos_today() + 10, public.lagos_today() + 10, false, true, true, 'rehire'::text)::text,
  'one place at the offered price, dated from today, due on the offered date, never approved, never open');
select is(
  (select array_agg(p.platform::text order by p.platform::text) from public.campaign_platforms p
     join public.campaigns k on k.id = p.campaign_id where k.title = 'Rehire two reels'),
  array['instagram', 'tiktok'], 'one platform row for each platform named, however many posts');
select is(
  (select array_agg(row(d.position, d.platform, d.kind, d.quantity)::text order by d.position)
     from public.campaign_deliverables d join public.campaigns k on k.id = d.campaign_id
    where k.title = 'Rehire two reels'),
  array[row(1, 'instagram'::public.social_platform, 'reel'::public.deliverable_kind, 2)::text,
        row(2, 'tiktok'::public.social_platform, 'video'::public.deliverable_kind, 1)::text,
        row(3, 'instagram'::public.social_platform, 'story'::public.deliverable_kind, 3)::text],
  'and a deliverable row for each line of the offer, in order');
select is((select count(*)::int from public.usage_agreements u join public.campaigns k on k.id = u.campaign_id
            where k.title = 'Rehire two reels'), 0, 'a posts offer records no usage agreement');
select is((select count(*)::int from public.applications a join public.campaigns k on k.id = a.campaign_id
            where k.title = 'Rehire two reels' and a.creator_id = '00000000-0000-0000-0000-0000000cb102'
              and a.status = 'approved'), 1, 'Bayo has an approved application');
select is(
  (select row(e.business_id, e.creator_id, e.status, e.agreed_price_kobo, e.pay_by)::text from public.engagements e
     join public.campaigns k on k.id = e.campaign_id where k.title = 'Rehire two reels'),
  row('00000000-0000-0000-0000-0000000ca001'::uuid, '00000000-0000-0000-0000-0000000cb102'::uuid,
      'awaiting_payment'::public.engagement_status, 6000000::bigint, now() + interval '48 hours')::text,
  'and a hire waiting for payment at the offered price, with 48 hours to pay');
select is(
  (select row(o.status, o.engagement_id = e.id, o.campaign_id = e.campaign_id, o.decided_at is not null)::text
     from public.rehire_offers o join public.engagements e on e.creator_id = o.creator_id and e.status = 'awaiting_payment'
    where o.id = (select id from offer_ids where label = 'i2')),
  row('accepted'::public.rehire_offer_status, true, true, true)::text,
  'the offer records the hire and the campaign');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000ca001' and kind = 'rehire_offer_accepted'
              and data ->> 'offer_id' = (select id::text from offer_ids where label = 'i2')
              and data ->> 'name' = 'Creator 102' and data ->> 'title' = 'Rehire two reels'
              and (data ->> 'total_kobo')::bigint = 6000000
              and data ->> 'engagement_id' = (select e.id::text from public.engagements e
                                               join public.campaigns k on k.id = e.campaign_id
                                              where k.title = 'Rehire two reels')),
  1, 'Ada is told it was accepted, with the hire to pay for');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000ca001'
              and kind in ('application_received', 'application_updated', 'application_hired', 'application_withdrawn')), 0,
  'and never that someone applied');
select is((select count(*)::int from public.notifications where user_id = '00000000-0000-0000-0000-0000000cb102'), 0,
  'Bayo is told nothing about his own acceptance');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000ca001' and kind = 'rehire_offer_accepted'), 4,
  'one notice per accepted offer, never two');

set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000ca001"}';
select is(
  (select o ->> 'status' || ':' || (o ->> 'engagementId' is not null)::text
     from jsonb_array_elements(public.my_rehire_offers()) o
    where o ->> 'id' = (select id::text from offer_ids where label = 'i2')),
  'accepted:true', 'the business''s list shows it accepted, with the hire');
reset role;

-- The earlier hire, its campaign and the ledger are untouched ------------------------------------------------
select is(
  (select row(md5(to_jsonb(e)::text), md5(to_jsonb(k)::text), md5(to_jsonb(a)::text))::text
     from public.engagements e
     join public.campaigns k on k.id = e.campaign_id
     join public.applications a on a.id = e.application_id
    where e.id = 'ee000000-0000-0000-0000-000000000002'),
  (select row(eng, camp, app)::text from before_source),
  'the earlier hire, its campaign and its application are exactly as they were');
select is((select count(*)::int from public.ledger_entries), (select ledger from before_counts),
  'accepting wrote nothing to the ledger');

-- A content offer, through to the licence -------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb101"}';
select isnt(public.accept_rehire_offer((select id from offer_ids where label = 'u1'), true), null,
  'Alma accepts a content offer');
reset role;
create temp table u1 as
  select e.id as eng, e.campaign_id as camp from public.engagements e
   where e.creator_id = '00000000-0000-0000-0000-0000000cb101' and e.status = 'awaiting_payment';
grant select on u1 to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000ca001"}';
select is(public.hire_usage_agreement((select eng from u1)) -> 'licence' ->> 'state', 'pending',
  'before payment the licence is pending');
reset role;

-- Hidden from every list and count ---------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb102"}';
select is(public.open_campaign_count(), (select open_n from before_counts), 'creators'' open-campaign count is unchanged');
select is(public.open_ugc_campaign_count(), (select ugc_n from before_counts), 'and so is the content one');
select is((select count(*)::int from public.list_open_campaigns()
            where campaign ->> 'title' in ('Rehire two reels', 'Second content job', 'Offer d5', 'Offer u4', 'Offer t15')), 0,
  'creator browse never lists a rehire campaign');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000ca009"}';
select is(public.admin_platform_overview() ->> 'campaigns_total', (select total::text from before_counts),
  'the admin campaign total is unchanged');
select is(public.admin_platform_overview() ->> 'campaigns_live', (select live::text from before_counts),
  'and so is the live count');
reset role;
select is((select count(*)::int from public.campaigns where status = 'pending_review'), (select review from before_counts),
  'nothing joined the admin review queue');
select is((select count(*)::int from public.campaigns
            where business_id = '00000000-0000-0000-0000-0000000ca001' and source = 'campaign'),
  (select own_visible from before_counts), 'the business''s own campaign list (source = campaign) is unchanged');
select is((select count(*)::int from public.campaigns where source = 'rehire' and status <> 'in_progress'), 0,
  'every rehire campaign is in progress, never open');

-- The money path, unchanged ------------------------------------------------------------------------------------------
select is((select count(*)::int from public.ledger_entries), (select ledger from before_counts),
  'still nothing in the ledger before anyone pays');
select public.rt_run((select e.id from public.engagements e join public.campaigns k on k.id = e.campaign_id
                       where k.title = 'Rehire two reels'),
  'fc000000-0000-0000-0000-0000000ca001', 'fc000000-0000-0000-0000-0000000cb102');
select is((select e.status::text from public.engagements e join public.campaigns k on k.id = e.campaign_id
            where k.title = 'Rehire two reels'), 'accepted',
  'the posts hire is paid, delivered and accepted through the normal functions');
select is((select e.released_kobo from public.engagements e join public.campaigns k on k.id = e.campaign_id
            where k.title = 'Rehire two reels'), 6000000::bigint, 'with the whole price released');
select is(public.wallet_balance('00000000-0000-0000-0000-0000000cb102', 'creator_wallet'), 5700000::bigint,
  'Bayo''s wallet holds the price less our 5%');
select public.rt_run((select eng from u1), 'fc000000-0000-0000-0000-0000000ca001', 'fc000000-0000-0000-0000-0000000cb101');
select is((select e.status::text from public.engagements e where e.id = (select eng from u1)), 'accepted',
  'the content hire is paid, delivered and accepted too');
select is((select sum(amount_kobo) from public.ledger_entries), 0::numeric, 'the whole ledger still adds up to zero');
select is((select sum(amount_kobo) from public.ledger_entries
            where account = 'escrow' and engagement_id = (select eng from u1)), 0::numeric,
  'and nothing is left in escrow for the content hire');
select is((select count(*)::int from public.ledger_entries
            where engagement_id in ('ee000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000002')), 0,
  'the earlier hires still have no ledger rows of their own');

set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000ca001"}';
select is(public.hire_usage_agreement((select eng from u1)) -> 'licence' ->> 'state', 'active',
  'a settled content hire has an active licence');
select is(
  (select ((a -> 'licence' ->> 'ends_at')::timestamptz
           = (((e.settled_at at time zone 'UTC') + interval '6 months') at time zone 'UTC'))
          and ((a -> 'licence' ->> 'starts_at')::timestamptz = e.settled_at)
     from public.engagements e, public.hire_usage_agreement(e.id) a where e.id = (select eng from u1)),
  true, 'that starts when the money was released and ends six months later, as the offer''s terms say');
select is(public.hire_usage_agreement((select eng from u1)) -> 'terms' ->> 'rights_territory', 'nigeria',
  'and reads the rights the offer froze');
reset role;

-- A hire that lapses unpaid ---------------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb103"}';
select isnt(public.accept_rehire_offer((select id from offer_ids where label = 'l3'), false), null, 'Dara accepts');
reset role;
update public.engagements set pay_by = now() - interval '1 hour'
 where creator_id = '00000000-0000-0000-0000-0000000cb103' and status = 'awaiting_payment';
select is(public.expire_unpaid_engagements((select campaign_id from public.engagements
  where creator_id = '00000000-0000-0000-0000-0000000cb103' and status = 'awaiting_payment')), 1,
  'the unpaid hire lapses');
select is((select cancel_reason from public.engagements
            where creator_id = '00000000-0000-0000-0000-0000000cb103' and status = 'cancelled'),
  'payment_expired', 'because payment ran out');
select is((select count(*)::int from public.notifications
            where kind = 'hire_lapsed' and data ->> 'rate_card' = 'true'
              and user_id in ('00000000-0000-0000-0000-0000000ca001', '00000000-0000-0000-0000-0000000cb103')), 2,
  'both people''s lapse notices carry that it was a direct offer');
-- The refusal cases above left a dozen offers written straight into the table;
-- age them and close them so Ada's send limits (5 open, 10 a day) measure only
-- what she sends here.
update public.rehire_offers set created_at = now() - interval '3 days'
 where title like 'Offer %';
update public.rehire_offers set status = 'withdrawn', decided_at = now()
 where title like 'Offer %' and status = 'pending';
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb103"}';
select throws_ok($$ select public.accept_rehire_offer((select id from offer_ids where label = 'l3'), false) $$,
  'P0001', 'offer_closed', 'the creator cannot accept the old offer again');
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000ca001"}';
select lives_ok($$ select public.rt_send('ee000000-0000-0000-0000-000000000003', 'Rehire again') $$,
  'the business can send a new offer; the old accepted one does not block it');
reset role;
insert into offer_ids select 'l3b', id from public.rehire_offers where title = 'Rehire again';
set local role authenticated;
set local request.jwt.claims = '{"sub": "fc000000-0000-0000-0000-0000000cb103"}';
select isnt(public.accept_rehire_offer((select id from offer_ids where label = 'l3b'), false), null,
  'and the creator can accept the new one');
reset role;
select is((select count(*)::int from public.engagements
            where creator_id = '00000000-0000-0000-0000-0000000cb103' and campaign_id in
              (select id from public.campaigns where source = 'rehire')), 2,
  'she has two rehire hires, one lapsed and one waiting');
select is((select count(*)::int from public.engagements
            where creator_id = '00000000-0000-0000-0000-0000000cb103' and status = 'awaiting_payment'), 1,
  'and only the new one is waiting for payment');

select * from finish();
rollback;
