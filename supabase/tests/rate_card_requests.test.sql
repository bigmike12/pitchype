-- Proves the rate-card request rules (migration 20261207102000): sending,
-- the frozen terms, declining, withdrawing and lapsing, and who can see what.
-- Accepting is rate_card_accept.test.sql. Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(75);

-- Setup, as the database owner ------------------------------------------------
-- Brands: Ada, Bola, Cora (suspended), Dike (blocked Bayo), Admin Efua.
-- Creators: Bayo, Chidi, Dayo, Efe, Femi, Gina are listed; Hana is hidden,
-- Ife is unpublished, Jide is suspended.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000a6001', 'f6000000-0000-0000-0000-000000000001', 'ada.rates@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000a6002', 'f6000000-0000-0000-0000-000000000002', 'bola.rates@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000a6003', 'f6000000-0000-0000-0000-000000000003', 'cora.rates@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000a6004', 'f6000000-0000-0000-0000-000000000004', 'dike.rates@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000a6009', 'f6000000-0000-0000-0000-000000000009', 'efua.rates@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000b6001', 'f6000000-0000-0000-0000-000000000011', 'bayo.rates@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b6002', 'f6000000-0000-0000-0000-000000000012', 'chidi.rates@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b6003', 'f6000000-0000-0000-0000-000000000013', 'dayo.rates@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b6004', 'f6000000-0000-0000-0000-000000000014', 'efe.rates@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b6005', 'f6000000-0000-0000-0000-000000000015', 'femi.rates@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b6006', 'f6000000-0000-0000-0000-000000000016', 'gina.rates@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b6007', 'f6000000-0000-0000-0000-000000000017', 'hana.rates@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b6008', 'f6000000-0000-0000-0000-000000000018', 'ife.rates@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b6009', 'f6000000-0000-0000-0000-000000000019', 'jide.rates@example.com', 'influencer');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000a6001', 'Ada Rates', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000a6002', 'Bola Rates', 'Bola A', 'Oyo', 'Ibadan'),
  ('00000000-0000-0000-0000-0000000a6003', 'Cora Rates', 'Cora C', 'Lagos', 'Yaba'),
  ('00000000-0000-0000-0000-0000000a6004', 'Dike Rates', 'Dike D', 'Enugu', 'Enugu');

insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published) values
  ('00000000-0000-0000-0000-0000000b6001', 'Bayo Rates', 'Oyo', 'Ibadan', 'bayo-rates', '{food-and-drinks}', true),
  ('00000000-0000-0000-0000-0000000b6002', 'Chidi Rates', 'Lagos', 'Yaba', 'chidi-rates', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b6003', 'Dayo Rates', 'Oyo', 'Ibadan', 'dayo-rates', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b6004', 'Efe Rates', 'Edo', 'Benin', 'efe-rates', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b6005', 'Femi Rates', 'Oyo', 'Ibadan', 'femi-rates', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b6006', 'Gina Rates', 'Kano', 'Kano', 'gina-rates', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b6007', 'Hana Rates', 'Kano', 'Kano', 'hana-rates', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b6008', 'Ife Rates', 'Kano', 'Kano', 'ife-rates', '{fashion}', false),
  ('00000000-0000-0000-0000-0000000b6009', 'Jide Rates', 'Kano', 'Kano', 'jide-rates', '{fashion}', true);

insert into public.influencer_platforms (user_id, platform, handle, follower_range)
select user_id, 'instagram', 'rates' || right(user_id::text, 4), '1k_5k'
  from public.influencer_profiles where slug like '%-rates';

update public.influencer_profiles set hidden_at = now(), hidden_reason = 'Test'
 where slug = 'hana-rates';
update public.users set suspended_at = now()
 where id in ('00000000-0000-0000-0000-0000000a6003', '00000000-0000-0000-0000-0000000b6009');

insert into public.rate_card_lines (id, user_id, platform, kind, price_kobo, turnaround_days, position, active) values
  ('e1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b6001', 'instagram', 'reel', 4000000, 7, 1, true),
  ('e1000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000b6001', 'instagram', 'story', 1500000, 7, 2, false),
  ('e1000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000b6002', 'instagram', 'reel', 4000000, 7, 1, true),
  ('e1000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000b6002', 'instagram', 'story', 1500000, 3, 2, true),
  ('e1000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000b6003', 'instagram', 'reel', 4000000, 7, 1, true),
  ('e1000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000b6004', 'instagram', 'reel', 4000000, 7, 1, true),
  ('e1000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000b6005', 'instagram', 'reel', 4000000, 7, 1, true),
  ('e1000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-0000000b6006', 'instagram', 'reel', 4000000, 7, 1, true),
  ('e1000000-0000-0000-0000-000000000008', '00000000-0000-0000-0000-0000000b6007', 'instagram', 'reel', 4000000, 7, 1, true),
  ('e1000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000b6008', 'instagram', 'reel', 4000000, 7, 1, true),
  ('e1000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-0000000b6009', 'instagram', 'reel', 4000000, 7, 1, true);

insert into public.user_blocks (blocker_id, blocked_id) values
  ('00000000-0000-0000-0000-0000000a6004', '00000000-0000-0000-0000-0000000b6001'),
  ('00000000-0000-0000-0000-0000000b6006', '00000000-0000-0000-0000-0000000a6002');

-- Ada asks Bayo for two reels ---------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000001"}';

select lives_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000001', 2,
  'Show our new sandwich range in a fun video for lunchtime.') $$,
  'Ada requests two Instagram reels from Bayo');

reset role;
select is((select count(*)::int from public.rate_card_requests), 1, 'one request exists');
select is(
  (select row(r.business_id, r.creator_id, r.platform, r.kind, r.quantity, r.unit_price_kobo,
              r.turnaround_days, r.status, r.expires_at)::text
     from public.rate_card_requests r),
  row('00000000-0000-0000-0000-0000000a6001'::uuid, '00000000-0000-0000-0000-0000000b6001'::uuid,
      'instagram'::public.social_platform, 'reel'::public.deliverable_kind, 2::smallint, 4000000::bigint,
      7::smallint, 'pending'::public.rate_request_status, now() + interval '5 days')::text,
  'it freezes the line, the quantity and the five-day expiry');
select is((select brief from public.rate_card_requests),
  'Show our new sandwich range in a fun video for lunchtime.', 'and the brief');
select is(
  (select count(*)::int from public.notifications
    where user_id = '00000000-0000-0000-0000-0000000b6001' and kind = 'rate_request_received'
      and data ->> 'name' = 'Ada Rates' and data ->> 'line' = '2 Instagram reels'
      and (data ->> 'total_kobo')::bigint = 8000000
      and data ->> 'request_id' = (select id::text from public.rate_card_requests)),
  1, 'Bayo is told once, with the brand, the line and what he would earn');
select ok(not exists (select 1 from public.notifications where kind = 'rate_request_received'
                       and data::text like '%@%'), 'the notification carries no email address');

-- Bola asks Chidi; the card then changes under the request
set local role authenticated;
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000002"}';
select lives_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000003', 1,
  'A single reel about our new collection, please.') $$, 'Bola requests a reel from Chidi');
reset role;
update public.rate_card_lines set price_kobo = 9000000, turnaround_days = 20
 where id = 'e1000000-0000-0000-0000-000000000003';
select is((select unit_price_kobo from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6002'),
  4000000::bigint, 'raising the line''s price leaves the request''s price alone');
select is((select turnaround_days from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6002'),
  7::smallint, 'and its turnaround');
delete from public.rate_card_lines where id = 'e1000000-0000-0000-0000-000000000003';
select is((select unit_price_kobo from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6002'),
  4000000::bigint, 'deleting the line leaves the request intact');
select is((select line_id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6002'),
  null::uuid, 'with no line to point to');

-- Limits and refusals, as Ada -----------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000001"}';

select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000001', 1,
  'Another request for the same creator, please.') $$,
  'P0001', 'request_open', 'a second request to the same creator while one waits is refused');

select lives_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000004', 1, 'A reel for Dayo, about our new range.') $$, 'Ada asks Dayo');
select lives_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000005', 1, 'A reel for Efe, about our new range.') $$, 'Ada asks Efe');
select lives_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000006', 1, 'A reel for Femi, about our new range.') $$, 'Ada asks Femi');
select lives_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000007', 1, 'A reel for Gina, about our new range.') $$, 'Ada asks Gina: five open');
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000011', 1,
  'A sixth request, to Chidi, about our new range.') $$,
  'P0001', 'too_many_requests', 'a sixth open request is refused');

set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000002"}';
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000004', 0,
  'A reel for Dayo, about our new range.') $$, 'P0001', 'quantity_invalid', 'quantity 0 is refused');
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000004', 6,
  'A reel for Dayo, about our new range.') $$, 'P0001', 'quantity_invalid', 'quantity 6 is refused');
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000004', 1,
  'Nineteen chars here') $$, 'P0001', 'brief_invalid', 'a brief of 19 characters is refused');
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000004', 1,
  'Write to me on ada@example.com about the reel') $$, 'P0001', 'brief_invalid', 'a brief with an email address is refused');
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000004', 1,
  repeat('a', 2001)) $$, 'P0001', 'brief_invalid', 'a brief over 2,000 characters is refused');

-- Lines that cannot be requested all read the same
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000002', 1, 'A reel for Bayo, about our new range.') $$,
  'P0001', 'line_unavailable', 'an inactive line is unavailable');
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000008', 1, 'A reel for Hana, about our new range.') $$,
  'P0001', 'line_unavailable', 'a hidden creator''s line is unavailable');
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000009', 1, 'A reel for Ife, about our new range.') $$,
  'P0001', 'line_unavailable', 'an unpublished creator''s line is unavailable');
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000010', 1, 'A reel for Jide, about our new range.') $$,
  'P0001', 'line_unavailable', 'a suspended creator''s line is unavailable');
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-0000000000ff', 1, 'A reel for nobody, about our new range.') $$,
  'P0001', 'line_unavailable', 'an unknown line reads exactly the same');
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000007', 1, 'A reel for Gina, about our new range.') $$,
  'P0001', 'not_allowed', 'a creator who blocked the brand cannot be asked');

-- Who may send
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000003"}';
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000004', 1, 'A reel for Dayo, about our new range.') $$,
  'P0001', 'account_suspended', 'a suspended brand cannot send');
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000004"}';
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000001', 1, 'A reel for Bayo, about our new range.') $$,
  'P0001', 'not_allowed', 'a brand the creator is blocked from cannot ask them');
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000011"}';
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000004', 1, 'A reel for Dayo, about our new range.') $$,
  '42501', null, 'a creator cannot send a request');
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000009"}';
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000004', 1, 'A reel for Dayo, about our new range.') $$,
  '42501', null, 'an admin cannot send a request');

-- Declining -------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000011"}';
select throws_ok($$ select public.decline_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6003'), 'Not for me') $$,
  'P0001', 'no_such_request', 'a creator cannot decline a request made to someone else');
select lives_ok($$ select public.decline_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6001'), 'Fully booked this month') $$,
  'Bayo declines with a reason');
select throws_ok($$ select public.decline_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6001'), null) $$,
  'P0001', 'request_closed', 'declining twice is refused');
select throws_ok($$ select public.decline_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6001'), null) $$,
  'P0001', 'request_closed', 'and so is declining a decided request again');
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000013"}';
select lives_ok($$ select public.decline_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6003'), null) $$,
  'Dayo declines without a reason');
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000014"}';
select throws_ok($$ select public.decline_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6004'),
  'Call me on 0803 123 4567') $$, 'P0001', 'reason_invalid', 'a reason with a phone number is refused');

reset role;
select is((select status::text || ':' || coalesce(decline_reason, '-') || ':' || (decided_at is not null)::text
             from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6001'),
  'declined:Fully booked this month:true', 'a decline records the reason and when');
select is((select status::text || ':' || coalesce(decline_reason, '-')
             from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6003'),
  'declined:-', 'a decline needs no reason');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a6001' and kind = 'rate_request_declined'
              and data ->> 'reason' = 'Fully booked this month' and data ->> 'name' = 'Bayo Rates'), 1,
  'Ada is told once, with the reason');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a6001' and kind = 'rate_request_declined'), 2,
  'and again for Dayo');

-- Withdrawing -------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000002"}';
select throws_ok($$ select public.withdraw_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6004')) $$,
  'P0001', 'no_such_request', 'a brand cannot withdraw another brand''s request');
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000001"}';
select lives_ok($$ select public.withdraw_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6004')) $$,
  'Ada withdraws her request to Efe');
select throws_ok($$ select public.withdraw_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6004')) $$,
  'P0001', 'request_closed', 'withdrawing twice is refused');
select throws_ok($$ select public.withdraw_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6001')) $$,
  'P0001', 'request_closed', 'a decided request cannot be withdrawn');
reset role;
select is((select status::text from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6004'),
  'withdrawn', 'it is withdrawn');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000b6004'), 1,
  'Efe was told about it once, when it arrived, and not again');

-- Lapsing -----------------------------------------------------------------------------------------
update public.rate_card_requests set expires_at = now() - interval '1 minute', created_at = now() - interval '6 days'
 where creator_id = '00000000-0000-0000-0000-0000000b6005';
set local role authenticated;
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000015"}';
select throws_ok($$ select public.decline_rate_request(
  (select id from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6005'), null) $$,
  'P0001', 'request_closed', 'a request past its expiry cannot be declined');
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000001"}';
select is(
  (select r ->> 'status' from jsonb_array_elements(public.my_rate_requests()) r
    where r -> 'counterpart' ->> 'name' = 'Femi Rates'),
  'lapsed', 'it reads as lapsed through my_rate_requests()');
reset role;
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a6001' and kind = 'rate_request_lapsed'
              and data ->> 'name' = 'Femi Rates'), 1, 'Ada is told it lapsed, once');
select is((select status::text from public.rate_card_requests where creator_id = '00000000-0000-0000-0000-0000000b6005'),
  'lapsed', 'and it is stored as lapsed');

update public.rate_card_requests set expires_at = now() - interval '1 second', created_at = now() - interval '6 days'
 where creator_id = '00000000-0000-0000-0000-0000000b6006';
set local role service_role;
select is(public.lapse_rate_requests(), 1, 'the daily job lapses exactly the due request');
select is(public.lapse_rate_requests(), 0, 'running it again finds nothing');
reset role;
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a6001' and kind = 'rate_request_lapsed'), 2,
  'and tells Ada once for each, never twice');

-- Older than the one about to be sent, so "newest first" is not a tie.
update public.rate_card_requests set created_at = now() - interval '1 day'
 where business_id = '00000000-0000-0000-0000-0000000a6001' and status in ('declined', 'withdrawn');
set local role authenticated;
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000001"}';
select lives_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000006', 1,
  'A second try for Femi, about our new range.') $$, 'a lapsed request frees the slot for that creator');
select throws_ok($$ select public.lapse_rate_requests() $$, '42501', null, 'only the service role lapses in bulk');

-- Nobody writes the table directly ------------------------------------------------------------------
select throws_ok($$ insert into public.rate_card_requests (business_id, creator_id, platform, kind, quantity,
    unit_price_kobo, turnaround_days, brief, expires_at)
  values ('00000000-0000-0000-0000-0000000a6001', '00000000-0000-0000-0000-0000000b6001', 'instagram', 'reel', 1,
    4000000, 7, 'A brief that is long enough to pass.', now() + interval '5 days') $$,
  '42501', null, 'a brand cannot insert a request directly');
select throws_ok($$ update public.rate_card_requests set status = 'accepted' $$, '42501', null,
  'nor update one');
select throws_ok($$ delete from public.rate_card_requests $$, '42501', null, 'nor delete one');

-- Who sees what ----------------------------------------------------------------------------------------
select is((select count(*)::int from public.rate_card_requests), 6,
  'Ada sees her six requests and no one else''s');
select is(jsonb_array_length(public.my_rate_requests()), 6, 'my_rate_requests() lists the same six');
select is(public.my_rate_requests() -> 0 ->> 'status', 'pending', 'newest first');
select ok(not (public.my_rate_requests()::text like '%@%'), 'it carries no email address');
select is((public.my_rate_requests() -> 0 -> 'counterpart') ->> 'handle', 'femi-rates',
  'a brand sees the creator''s handle');

set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000011"}';
select is((select count(*)::int from public.rate_card_requests), 1, 'Bayo sees only the request made to him');
select is((public.my_rate_requests() -> 0 -> 'counterpart') ->> 'name', 'Ada Rates', 'with the brand''s name');
select ok(not (public.my_rate_requests()::text like '%a6001%' or public.my_rate_requests()::text like '%@%'),
  'and neither a user id nor an email');
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000012"}';
select is((select count(*)::int from public.rate_card_requests), 1, 'Chidi sees only Bola''s request');
set local request.jwt.claims = '{"sub": "f6000000-0000-0000-0000-000000000009"}';
select is((select count(*)::int from public.rate_card_requests), 7, 'an admin sees every request');

-- Visitors ----------------------------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{}';
select throws_ok($$ select public.send_rate_request('e1000000-0000-0000-0000-000000000001', 1, 'A reel for Bayo, about our new range.') $$,
  '42501', null, 'a visitor cannot send');
select throws_ok($$ select public.decline_rate_request(gen_random_uuid(), null) $$, '42501', null, 'cannot decline');
select throws_ok($$ select public.withdraw_rate_request(gen_random_uuid()) $$, '42501', null, 'cannot withdraw');
select throws_ok($$ select public.my_rate_requests() $$, '42501', null, 'cannot list');
select throws_ok($$ select * from public.rate_card_requests $$, '42501', null, 'cannot read the table');

select * from finish();
rollback;
