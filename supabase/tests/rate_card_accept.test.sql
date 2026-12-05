-- Proves accepting a rate-card request (migration 20261207102100): the hire it
-- creates, that the order stays out of every campaign list and count, that the
-- request's frozen terms survive edits to the card, that accepting cannot
-- double up, and that the existing money path then works on it unchanged.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(46);

-- Setup, as the database owner ------------------------------------------------
-- Brands Ada and Bola. Creators: Bayo (two reels), Chidi (price changes before
-- he accepts), Dayo (blocked by Ada), Efe (unpublishes), Femi (suspended),
-- Gina (strangers try her request, then she accepts and withdraws), Hana
-- (request withdrawn), Ivy (declined), Jo (lapsed). Efua is an admin.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000a7001', 'f7000000-0000-0000-0000-000000000001', 'ada.accept@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000a7002', 'f7000000-0000-0000-0000-000000000002', 'bola.accept@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000a7009', 'f7000000-0000-0000-0000-000000000009', 'efua.accept@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000b7001', 'f7000000-0000-0000-0000-000000000011', 'bayo.accept@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b7002', 'f7000000-0000-0000-0000-000000000012', 'chidi.accept@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b7003', 'f7000000-0000-0000-0000-000000000013', 'dayo.accept@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b7004', 'f7000000-0000-0000-0000-000000000014', 'efe.accept@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b7005', 'f7000000-0000-0000-0000-000000000015', 'femi.accept@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b7006', 'f7000000-0000-0000-0000-000000000016', 'gina.accept@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b7007', 'f7000000-0000-0000-0000-000000000017', 'hana.accept@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b7008', 'f7000000-0000-0000-0000-000000000018', 'ivy.accept@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b7009', 'f7000000-0000-0000-0000-000000000019', 'jo.accept@example.com', 'influencer');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000a7001', 'Ada Accept', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000a7002', 'Bola Accept', 'Bola A', 'Oyo', 'Ibadan');

insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published) values
  ('00000000-0000-0000-0000-0000000b7001', 'Bayo Accept', 'Oyo', 'Ibadan', 'bayo-accept', '{food-and-drinks}', true),
  ('00000000-0000-0000-0000-0000000b7002', 'Chidi Accept', 'Lagos', 'Yaba', 'chidi-accept', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b7003', 'Dayo Accept', 'Oyo', 'Ibadan', 'dayo-accept', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b7004', 'Efe Accept', 'Edo', 'Benin', 'efe-accept', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b7005', 'Femi Accept', 'Oyo', 'Ibadan', 'femi-accept', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b7006', 'Gina Accept', 'Kano', 'Kano', 'gina-accept', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b7007', 'Hana Accept', 'Kano', 'Kano', 'hana-accept', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b7008', 'Ivy Accept', 'Kano', 'Kano', 'ivy-accept', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b7009', 'Jo Accept', 'Kano', 'Kano', 'jo-accept', '{fashion}', true);

insert into public.influencer_platforms (user_id, platform, handle, follower_range)
select user_id, 'instagram', 'accept' || right(user_id::text, 4), '1k_5k'
  from public.influencer_profiles where slug like '%-accept';

insert into public.rate_card_lines (id, user_id, platform, kind, price_kobo, turnaround_days, position)
select ('e2000000-0000-0000-0000-00000000000' || right(user_id::text, 1))::uuid,
       user_id, 'instagram', 'reel', 4000000, 7, 1
  from public.influencer_profiles where slug like '%-accept';

-- The requests ------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000001"}';
select public.send_rate_request('e2000000-0000-0000-0000-000000000001', 2, 'Two reels about our new range, please.');
select public.send_rate_request('e2000000-0000-0000-0000-000000000002', 1, 'One reel about our new range, please.');
select public.send_rate_request('e2000000-0000-0000-0000-000000000003', 1, 'One reel about our new range, please.');
select public.send_rate_request('e2000000-0000-0000-0000-000000000004', 1, 'One reel about our new range, please.');
select public.send_rate_request('e2000000-0000-0000-0000-000000000005', 1, 'One reel about our new range, please.');
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000002"}';
select public.send_rate_request('e2000000-0000-0000-0000-000000000006', 1, 'One reel about our new range, please.');
select public.send_rate_request('e2000000-0000-0000-0000-000000000007', 1, 'One reel about our new range, please.');
select public.send_rate_request('e2000000-0000-0000-0000-000000000008', 1, 'One reel about our new range, please.');
select public.send_rate_request('e2000000-0000-0000-0000-000000000009', 1, 'One reel about our new range, please.');
-- Hana's request is withdrawn, Ivy's declined, Jo's runs out.
select public.withdraw_rate_request((select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7007'));
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000018"}';
select public.decline_rate_request((select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7008'), 'Not this time');
reset role;
update public.rate_card_requests set expires_at = now() - interval '1 minute', created_at = now() - interval '6 days'
 where creator_id = '00000000-0000-0000-0000-0000000b7009';

-- Before accepting: what the lists show (read as the people who see them)
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000009"}';
create temp table before_counts on commit drop as
  select (public.admin_platform_overview() ->> 'campaigns_total')::int as total,
         (public.admin_platform_overview() ->> 'campaigns_live')::int as live;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000011"}';
create temp table before_open on commit drop as select public.open_campaign_count() as n;
grant select on before_counts, before_open to authenticated;

-- Bayo accepts ---------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000011"}';
select isnt(public.accept_rate_request((select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7001')),
  null, 'Bayo accepts and gets the hire''s id');
reset role;

select is((select count(*)::int from public.campaigns where source = 'rate_card'), 1, 'one hidden campaign was made');
select is(
  (select row(k.business_id, k.status, k.places, k.price_kobo, k.payment_model, k.applications_close_on,
              k.post_from, k.deliver_by, k.ends_on, k.checkpoints_enabled, k.approved_at is null)::text
     from public.campaigns k where k.source = 'rate_card'),
  row('00000000-0000-0000-0000-0000000a7001'::uuid, 'in_progress'::public.campaign_status, 1, 8000000::bigint,
      'fixed'::public.payment_model, public.lagos_today(), public.lagos_today(),
      public.lagos_today() + 9, public.lagos_today() + 9, false, true)::text,
  'one place at 2 × ₦40,000, dated from today, delivered 2 + 7 days on, never approved');
select is((select title from public.campaigns where source = 'rate_card'), '2 Instagram reels for @bayo-accept',
  'titled with what was asked for and from whom');
select is((select count(*)::int from public.campaign_platforms p join public.campaigns k on k.id = p.campaign_id
            where k.source = 'rate_card'), 1, 'one platform row');
select is(
  (select row(d.platform, d.kind, d.quantity)::text from public.campaign_deliverables d
     join public.campaigns k on k.id = d.campaign_id where k.source = 'rate_card'),
  row('instagram'::public.social_platform, 'reel'::public.deliverable_kind, 2::smallint)::text,
  'and one deliverable: two Instagram reels');
select is((select count(*)::int from public.applications a join public.campaigns k on k.id = a.campaign_id
            where k.source = 'rate_card' and a.creator_id = '00000000-0000-0000-0000-0000000b7001' and a.status = 'approved'),
  1, 'Bayo has an approved application');
select is(
  (select row(e.business_id, e.creator_id, e.status, e.agreed_price_kobo, e.pay_by)::text from public.engagements e
     where e.creator_id = '00000000-0000-0000-0000-0000000b7001'),
  row('00000000-0000-0000-0000-0000000a7001'::uuid, '00000000-0000-0000-0000-0000000b7001'::uuid,
      'awaiting_payment'::public.engagement_status, 8000000::bigint, now() + interval '48 hours')::text,
  'and a hire waiting for payment at the agreed ₦80,000, with 48 hours to pay');
select is(
  (select row(r.status, r.engagement_id = e.id, r.campaign_id = e.campaign_id, r.decided_at is not null)::text
     from public.rate_card_requests r join public.engagements e on e.creator_id = r.creator_id
    where r.creator_id = '00000000-0000-0000-0000-0000000b7001'),
  row('accepted'::public.rate_request_status, true, true, true)::text,
  'the request records the hire and the campaign');

select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a7001' and kind = 'rate_request_accepted'
              and data ->> 'name' = 'Bayo Accept' and data ->> 'line' = '2 Instagram reels'
              and (data ->> 'total_kobo')::bigint = 8000000
              and data ->> 'engagement_id' = (select id::text from public.engagements
                                               where creator_id = '00000000-0000-0000-0000-0000000b7001')),
  1, 'Ada is told it was accepted, with the hire to pay for');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a7001'
              and kind in ('application_received', 'application_updated', 'application_hired')), 0,
  'and never that someone applied');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000b7001'), 1,
  'Bayo gets nothing from his own acceptance: only the request that arrived');

-- The order stays out of every list ----------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000011"}';
select is(public.open_campaign_count(), (select n from before_open), 'creators'' open-campaign count is unchanged');
select is((select count(*)::int from public.list_open_campaigns()
            where campaign ->> 'title' like '%@bayo-accept'), 0, 'creator browse never lists it');
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000009"}';
select is(public.admin_platform_overview() ->> 'campaigns_total', (select total::text from before_counts),
  'the admin campaign total is unchanged');
select is(public.admin_platform_overview() ->> 'campaigns_live', (select live::text from before_counts),
  'and so is the live count');
reset role;
select is((select count(*)::int from public.campaigns where source = 'rate_card' and status = 'pending_review'), 0,
  'it is never in the review queue');

-- Frozen terms survive a card edit ---------------------------------------------------------
update public.rate_card_lines set price_kobo = 9000000, turnaround_days = 20
 where id = 'e2000000-0000-0000-0000-000000000002';
delete from public.rate_card_lines where id = 'e2000000-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000012"}';
select lives_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7002')) $$,
  'Chidi accepts after his line was repriced and deleted');
reset role;
select is(
  (select row(e.agreed_price_kobo, k.deliver_by)::text from public.engagements e
     join public.campaigns k on k.id = e.campaign_id where e.creator_id = '00000000-0000-0000-0000-0000000b7002'),
  row(4000000::bigint, public.lagos_today() + 9)::text,
  'the hire is at the price and turnaround frozen when it was sent');

-- Accepting twice, and what cannot be accepted -----------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000011"}';
select throws_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7001')) $$,
  'P0001', 'request_closed', 'accepting twice is refused');
reset role;
select is((select count(*)::int from public.engagements where creator_id = '00000000-0000-0000-0000-0000000b7001'), 1,
  'and there is still one hire');
set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000017"}';
select throws_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7007')) $$,
  'P0001', 'request_closed', 'a withdrawn request cannot be accepted');
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000018"}';
select throws_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7008')) $$,
  'P0001', 'request_closed', 'a declined request cannot be accepted');
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000019"}';
select throws_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7009')) $$,
  'P0001', 'request_closed', 'a request past its expiry cannot be accepted');
reset role;
select is((select count(*)::int from public.engagements where creator_id = '00000000-0000-0000-0000-0000000b7009'), 0,
  'and made no hire');
set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000017"}';
select throws_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7006')) $$,
  'P0001', 'no_such_request', 'another creator cannot accept Gina''s request');
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000001"}';
select throws_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7003')) $$,
  '42501', null, 'a brand cannot accept');
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000009"}';
select throws_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7003')) $$,
  '42501', null, 'an admin cannot accept');

-- Standing and listing at the moment of accepting ---------------------------------------------
reset role;
insert into public.user_blocks (blocker_id, blocked_id)
values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000b7003');
update public.influencer_profiles set published = false where slug = 'efe-accept';
update public.users set suspended_at = now() where id = '00000000-0000-0000-0000-0000000b7005';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000013"}';
select throws_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7003')) $$,
  'P0001', 'not_allowed', 'a creator the brand has blocked cannot accept');
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000014"}';
select throws_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7004')) $$,
  'P0001', 'profile_not_listed', 'a creator who unpublished cannot accept');
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000015"}';
select throws_ok($$ select public.accept_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b7005')) $$,
  'P0001', 'account_suspended', 'a suspended creator cannot accept');
reset role;
select is((select count(*)::int from public.engagements), 2, 'none of those made a hire: only Bayo''s and Chidi''s exist');

-- The money path, unchanged, on an accepted order ---------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000001"}';
select is(public.start_payment((select id from public.engagements where creator_id = '00000000-0000-0000-0000-0000000b7001'), true) ->> 'card_amount_kobo',
  '8400000', 'paying the ₦80,000 hire asks the card for ₦84,000: price plus the 5% fee');
select is(public.start_payment((select id from public.engagements where creator_id = '00000000-0000-0000-0000-0000000b7002'), true) ->> 'card_amount_kobo',
  '4200000', 'and the ₦40,000 hire for ₦42,000');
reset role;

set local role service_role;
select is(public.record_card_payment(
    (select reference from public.payments p join public.engagements e on e.id = p.engagement_id
      where e.creator_id = '00000000-0000-0000-0000-0000000b7001' and p.status = 'initiated'),
    8400000, 150000, 'evt-accept-bayo', '{}'), 'funded', 'the card payment funds the order');
select is(public.record_card_payment(
    (select reference from public.payments p join public.engagements e on e.id = p.engagement_id
      where e.creator_id = '00000000-0000-0000-0000-0000000b7002' and p.status = 'initiated'),
    4200000, 95406, 'evt-accept-chidi', '{}'), 'funded', 'and so does the second');
reset role;
select is((select sum(amount_kobo) from public.ledger_entries
            where account = 'escrow' and engagement_id = (select id from public.engagements
                                                           where creator_id = '00000000-0000-0000-0000-0000000b7001')),
  -8000000::numeric, 'escrow holds the ₦80,000');

set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000011"}';
select lives_ok($$ select public.start_engagement((select id from public.engagements where creator_id = '00000000-0000-0000-0000-0000000b7001')) $$,
  'Bayo starts the work');
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000012"}';
select lives_ok($$ select public.start_engagement((select id from public.engagements where creator_id = '00000000-0000-0000-0000-0000000b7002')) $$,
  'Chidi starts too');
select lives_ok($$ select public.withdraw_from_engagement((select id from public.engagements where creator_id = '00000000-0000-0000-0000-0000000b7002')) $$,
  'then withdraws, at fault');
reset role;
select is((select status::text from public.engagements where creator_id = '00000000-0000-0000-0000-0000000b7001'), 'in_progress',
  'Bayo''s hire is in progress');
select is((select status::text from public.engagements where creator_id = '00000000-0000-0000-0000-0000000b7002'), 'refunded',
  'Chidi''s is refunded');
select ok(public.wallet_balance('00000000-0000-0000-0000-0000000a7001', 'business_wallet') >= 4000000,
  'Ada''s wallet got back at least the ₦40,000 price');
select is((select sum(amount_kobo) from public.ledger_entries
            where account = 'escrow' and engagement_id = (select id from public.engagements
                                                           where creator_id = '00000000-0000-0000-0000-0000000b7002')),
  0::numeric, 'and nothing is left in escrow for it');
select is((select sum(amount_kobo) from public.ledger_entries), 0::numeric, 'the whole ledger still adds up to zero');

-- Visitors ------------------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{}';
select throws_ok($$ select public.accept_rate_request(gen_random_uuid()) $$, '42501', null, 'a visitor cannot accept');

select * from finish();
rollback;
