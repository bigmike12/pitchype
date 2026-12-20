-- Proves the per-network limit on tracked links (migration 20261220100000).
-- visitor_hash includes the User-Agent, so a creator who rotates it looks like
-- a new person every time; network_hash is the address alone, and record_click()
-- bills at most 5 clicks per link per network in 24 hours. Per-click and
-- fixed-price links follow the same rule; a missing network hash skips it.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cd001', 'cdcdcdcd-0000-0000-0000-0000000cd001', 'ada.network@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cd011', 'cdcdcdcd-0000-0000-0000-0000000cd011', 'chidi.network@example.com', 'influencer');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000cd001', 'Ada Network Ltd', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000cd011', 'Chidi Network', 'Lagos', 'Yaba', '{fashion}', true);

-- Campaign 1: pay per click, ₦50 a click, ₦5,000 budget (100 clicks). Campaign 2: fixed price.
insert into public.campaigns (id, business_id, status, title, brief, payment_model, cpc_kobo, price_kobo,
                              destination_url, blocked_channels, places, applications_close_on, deliver_by,
                              published_at, submitted_at, approved_at) values
  ('cd000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cd001', 'open', 'Network per click',
   'A brief that is long enough for the checks.', 'per_click', 5000, 500000,
   'https://shop.example.com/net', '{}', 3, public.lagos_today() + 2, public.lagos_today() + 5,
   now(), now(), now());
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places, destination_url,
                              applications_close_on, deliver_by, published_at, submitted_at, approved_at) values
  ('cd000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000cd001', 'open', 'Network fixed',
   'A brief that is long enough for the checks.', 500000, 3, 'https://shop.example.com/netfixed',
   public.lagos_today() + 2, public.lagos_today() + 5, now(), now(), now());

insert into public.applications (id, campaign_id, creator_id, status) values
  ('cd000000-0000-0000-0000-0000000000a1', 'cd000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cd011', 'approved'),
  ('cd000000-0000-0000-0000-0000000000a2', 'cd000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000cd011', 'approved');

insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, status, agreed_price_kobo,
                                cpc_kobo, pay_by, funded_at, started_at, business_fee_kobo, creator_fee_bps,
                                creator_min_fee_kobo, fee_config_id)
select ('cd000000-0000-0000-0000-0000000000e' || n)::uuid,
       ('cd000000-0000-0000-0000-0000000000a' || n)::uuid,
       ('cd000000-0000-0000-0000-00000000000' || n)::uuid,
       '00000000-0000-0000-0000-0000000cd001', '00000000-0000-0000-0000-0000000cd011',
       'in_progress', 500000, case when n = 1 then 5000 end, now() + interval '48 hours', now(), now(),
       50000, 500, 50000, (select id from public.fee_config order by created_at limit 1)
  from generate_series(1, 2) n;

insert into public.tracked_links (code, engagement_id, campaign_id, business_id, creator_id) values
  ('NETLNK1', 'cd000000-0000-0000-0000-0000000000e1', 'cd000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000cd001', '00000000-0000-0000-0000-0000000cd011'),
  ('NETLNK2', 'cd000000-0000-0000-0000-0000000000e2', 'cd000000-0000-0000-0000-000000000002',
   '00000000-0000-0000-0000-0000000cd001', '00000000-0000-0000-0000-0000000cd011');

-- Per click: five "different people" (the User-Agent changes, the address doesn't) ---------------
select is(
  (select count(*)::int from generate_series(1, 5) i
    where (public.record_click('NETLNK1', 'visitor-a' || i, 'ua' || i, null, 'unknown', 'human', 'net-a'))->>'billable' = 'true'),
  5, 'five visitors from one network are billable');
select is(
  (public.record_click('NETLNK1', 'visitor-a6', 'ua6', null, 'unknown', 'human', 'net-a'))->>'reason', 'network_limit',
  'a sixth visitor from the same network is not billable, however different they look');
select is(
  (select count(*)::int from public.link_clicks where network_hash = 'net-a'), 6,
  'every hit is stored with its network, billable or not');
select is(
  (public.record_click('NETLNK1', 'visitor-b1', 'ua', null, 'unknown', 'human', 'net-b'))->>'billable', 'true',
  'another network is billable');
select is(
  (public.record_click('NETLNK1', 'visitor-n1', 'ua', null, 'unknown', 'human'))->>'billable', 'true',
  'a click recorded without a network hash skips the limit');

-- Older billable clicks from a network don't count against it.
insert into public.link_clicks (link_id, created_at, visitor_hash, network_hash, source, is_billable, filter_reason)
select t.id, now() - interval '24 hours 1 second', 'old' || i, 'net-c', 'unknown', true, null
  from public.tracked_links t, generate_series(1, 5) i where t.code = 'NETLNK1';
select is(
  (public.record_click('NETLNK1', 'visitor-c1', 'ua', null, 'unknown', 'human', 'net-c'))->>'billable', 'true',
  'billable clicks older than 24 hours are not counted against a network');

select is(
  (select billable_clicks from public.tracked_links where code = 'NETLNK1'), 8,
  'the counter holds the clicks that were billable: five, one from another network, one without, one after 24 hours');

-- Fixed price follows the same rule ------------------------------------------------------------
select is(
  (select count(*)::int from generate_series(1, 5) i
    where (public.record_click('NETLNK2', 'fixed-a' || i, 'ua' || i, null, 'unknown', 'human', 'net-a'))->>'billable' = 'true'),
  5, 'five visitors from one network are counted on a fixed-price link');
select is(
  (public.record_click('NETLNK2', 'fixed-a6', 'ua6', null, 'unknown', 'human', 'net-a'))->>'reason', 'network_limit',
  'a sixth visitor from the same network is not counted on a fixed-price link either');

-- Grants: the redirect's service role only, and one signature -----------------------------------
select ok(has_function_privilege('service_role',
  'public.record_click(text, text, text, text, text, text, text)', 'execute'),
  'the service role can record a click');
select ok(not has_function_privilege('authenticated',
  'public.record_click(text, text, text, text, text, text, text)', 'execute')
  and not has_function_privilege('anon',
  'public.record_click(text, text, text, text, text, text, text)', 'execute'),
  'nobody else can record a click');
select hasnt_function('public', 'record_click', array['text', 'text', 'text', 'text', 'text', 'text'],
  'the old six-argument signature is gone: one record_click() to grant and to test');

select * from finish();
rollback;
