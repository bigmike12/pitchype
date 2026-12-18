-- Proves creator_click_rates (20261213100000): billable clicks per 1,000
-- verified followers over a creator's settled, started per-click hires.
-- Only started hires count (they have a tracked link), only settled ones, only
-- per-click campaigns, and only currently verified followers, summed across
-- platforms. The rate needs 3 hires and 1,000 followers. Only businesses and
-- admins get rows; everyone else gets none.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(18);

-- Businesses Ada and Kemi, admin Efe; creators Bayo, Dayo, Funmi, Gina, Hana, Ife, Jide.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cc001', 'cccccccc-0000-0000-0000-0000000cc001', 'ada.cr@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cc002', 'cccccccc-0000-0000-0000-0000000cc002', 'kemi.cr@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cc003', 'cccccccc-0000-0000-0000-0000000cc003', 'efe.cr@example.com', 'admin');
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000cc1' || lpad(n::text, 2, '0'))::uuid,
       ('cccccccc-0000-0000-0000-0000000cc1' || lpad(n::text, 2, '0'))::uuid,
       'c' || n || '.cr@example.com', 'influencer'
  from generate_series(1, 7) n;
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000cc001', 'Ada CR Store', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000cc002', 'Kemi CR Store', 'Kemi A', 'Lagos', 'Yaba');
insert into public.influencer_profiles (user_id, display_name, state, city)
select ('00000000-0000-0000-0000-0000000cc1' || lpad(n::text, 2, '0'))::uuid, 'CR ' || n, 'Lagos', 'Yaba'
  from generate_series(1, 7) n;

-- Creator numbers: 1 Bayo, 2 Dayo, 3 Funmi, 4 Gina, 5 Hana, 6 Ife, 7 Jide.
-- Platforms and verification: Bayo TikTok 5,000 + YouTube 5,000; Dayo 20,000;
-- Funmi self-reported only; Gina 10,000; Hana 7,000; Ife 4,000; Jide 1,000.
insert into public.influencer_platforms (user_id, platform, handle, follower_range)
select ('00000000-0000-0000-0000-0000000cc1' || lpad(p.n::text, 2, '0'))::uuid, p.platform::public.social_platform,
       'crhandle' || p.n || p.platform, '5k_10k'
  from (values (1, 'tiktok'), (1, 'youtube'), (2, 'tiktok'), (3, 'tiktok'), (4, 'tiktok'),
               (5, 'tiktok'), (6, 'tiktok'), (7, 'tiktok')) as p (n, platform);
insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
select ('00000000-0000-0000-0000-0000000cc1' || lpad(v.n::text, 2, '0'))::uuid, v.platform::public.social_platform,
       'crhandle' || v.n || v.platform, 'pitchype-CC' || v.n || case v.platform when 'tiktok' then '1' else '2' end || '00', 'verified',
       now() - interval '1 day', v.followers, '00000000-0000-0000-0000-0000000cc003', now() - interval '1 day', now()
  from (values (1, 'tiktok', 5000), (1, 'youtube', 5000), (2, 'tiktok', 20000), (4, 'tiktok', 10000),
               (5, 'tiktok', 7000), (6, 'tiktok', 4000), (7, 'tiktok', 1000)) as v (n, platform, followers);

-- One row per hire: creator, business, per-click or fixed, started (has a
-- tracked link), settled, billable clicks.
create temporary table hires (
  n integer, creator integer, business uuid, per_click boolean, started boolean, settled boolean, clicks integer
) on commit drop;
insert into hires values
  (1,  1, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 100),
  (2,  1, '00000000-0000-0000-0000-0000000cc002', true,  true,  true, 40),
  (3,  1, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 0),
  (4,  1, '00000000-0000-0000-0000-0000000cc002', true,  true,  false, 500),  -- unsettled: not counted
  (5,  1, '00000000-0000-0000-0000-0000000cc001', false, true,  true, 900),   -- fixed price: not counted
  (6,  2, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 50),
  (7,  2, '00000000-0000-0000-0000-0000000cc002', true,  true,  true, 50),
  (8,  3, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 10),
  (9,  3, '00000000-0000-0000-0000-0000000cc002', true,  true,  true, 10),
  (10, 3, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 10),
  (11, 4, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 300),
  (12, 4, '00000000-0000-0000-0000-0000000cc002', true,  true,  true, 0),
  (13, 4, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 0),
  (14, 4, '00000000-0000-0000-0000-0000000cc002', true,  false, true, 0),     -- never started: not counted
  (15, 5, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 1),
  (16, 5, '00000000-0000-0000-0000-0000000cc002', true,  true,  true, 0),
  (17, 5, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 0),
  (18, 6, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 3),
  (19, 6, '00000000-0000-0000-0000-0000000cc002', true,  true,  true, 0),
  (20, 6, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 0),
  (21, 7, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 2000000000),
  (22, 7, '00000000-0000-0000-0000-0000000cc002', true,  true,  true, 0),
  (23, 7, '00000000-0000-0000-0000-0000000cc001', true,  true,  true, 0);

insert into public.campaigns (id, business_id, status, title, brief, payment_model, cpc_kobo, price_kobo,
                              destination_url, places, applications_close_on, deliver_by,
                              published_at, submitted_at, approved_at)
select ('cc000000-0000-0000-0000-00000000c0' || lpad(h.n::text, 2, '0'))::uuid, h.business, 'open',
       'Click rates campaign ' || h.n, 'A brief that is long enough for the checks.',
       (case when h.per_click then 'per_click' else 'fixed' end)::public.payment_model,
       case when h.per_click then 5000 end, 1000000,
       case when h.per_click then 'https://shop.example.com/p' end, 5,
       public.lagos_today() + 10, public.lagos_today() + 20, now(), now(), now()
  from hires h;

insert into public.applications (id, campaign_id, creator_id, status)
select ('cc000000-0000-0000-0000-00000000a0' || lpad(h.n::text, 2, '0'))::uuid,
       ('cc000000-0000-0000-0000-00000000c0' || lpad(h.n::text, 2, '0'))::uuid,
       ('00000000-0000-0000-0000-0000000cc1' || lpad(h.creator::text, 2, '0'))::uuid, 'approved'
  from hires h;

insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by,
                                status, started_at, settled_at, settle_outcome, released_kobo, refunded_kobo)
select ('cc000000-0000-0000-0000-00000000e0' || lpad(h.n::text, 2, '0'))::uuid,
       ('cc000000-0000-0000-0000-00000000a0' || lpad(h.n::text, 2, '0'))::uuid,
       ('cc000000-0000-0000-0000-00000000c0' || lpad(h.n::text, 2, '0'))::uuid,
       h.business, ('00000000-0000-0000-0000-0000000cc1' || lpad(h.creator::text, 2, '0'))::uuid,
       1000000, now() + interval '48 hours',
       (case when h.settled then 'accepted' else 'in_progress' end)::public.engagement_status,
       case when h.started then now() - interval '5 days' end,
       case when h.settled then now() - interval '1 day' end,
       case when h.settled then 'release' end,
       case when h.settled then 1000000 end,
       case when h.settled then 0 end
  from hires h;

insert into public.tracked_links (code, engagement_id, campaign_id, business_id, creator_id, billable_clicks, total_hits)
select 'CR' || lpad(h.n::text, 5, '0'),
       ('cc000000-0000-0000-0000-00000000e0' || lpad(h.n::text, 2, '0'))::uuid,
       ('cc000000-0000-0000-0000-00000000c0' || lpad(h.n::text, 2, '0'))::uuid,
       h.business, ('00000000-0000-0000-0000-0000000cc1' || lpad(h.creator::text, 2, '0'))::uuid,
       h.clicks, h.clicks
  from hires h
 where h.started;

-- Every creator, for the calls below.
create temporary table creator_ids as
  select n, ('00000000-0000-0000-0000-0000000cc1' || lpad(n::text, 2, '0'))::uuid as id from generate_series(1, 7) n;
grant select on creator_ids to anon, authenticated, service_role;

-- Grants ----------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.creator_click_rates(uuid[])', 'execute'),
  'signed-out visitors cannot call it');
select ok(has_function_privilege('authenticated', 'public.creator_click_rates(uuid[])', 'execute'),
  'signed-in people can call it');

-- As a business (Ada) ------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000cc001"}';

select is((select row(clicks, hires, followers, rate_tenths)::text
             from public.creator_click_rates((select array_agg(id) from creator_ids)) r
            where r.user_id = (select id from creator_ids where n = 1)),
  '(140,3,10000,140)',
  'Bayo: 140 clicks over 3 settled hires, 10,000 followers across two platforms, 14.0 per 1,000 (unsettled and fixed-price hires left out)');
select is((select row(hires, rate_tenths)::text
             from public.creator_click_rates((select array_agg(id) from creator_ids)) r
            where r.user_id = (select id from creator_ids where n = 2)),
  '(2,)', 'Dayo: two hires is a row with no rate');
select is((select row(hires, followers, rate_tenths)::text
             from public.creator_click_rates((select array_agg(id) from creator_ids)) r
            where r.user_id = (select id from creator_ids where n = 3)),
  '(3,0,)', 'Funmi: a self-reported range is no followers, so no rate');
select is((select row(clicks, hires, followers, rate_tenths)::text
             from public.creator_click_rates((select array_agg(id) from creator_ids)) r
            where r.user_id = (select id from creator_ids where n = 4)),
  '(300,3,10000,300)', 'Gina: the never-started hire is not counted');
select is((select rate_tenths from public.creator_click_rates((select array_agg(id) from creator_ids)) r
            where r.user_id = (select id from creator_ids where n = 5)),
  1::bigint, 'Hana: 1 click on 7,000 followers rounds 1.43 to 1');
select is((select rate_tenths from public.creator_click_rates((select array_agg(id) from creator_ids)) r
            where r.user_id = (select id from creator_ids where n = 6)),
  8::bigint, 'Ife: 3 clicks on 4,000 followers rounds 7.5 up to 8');
select ok((select rate_tenths is not null from public.creator_click_rates((select array_agg(id) from creator_ids)) r
            where r.user_id = (select id from creator_ids where n = 7)),
  'Jide: two billion clicks does not overflow');
select is((select count(*)::int from public.creator_click_rates((select array_agg(id) from creator_ids))),
  7, 'one row per creator with a settled per-click hire');
select is((select count(*)::int from public.creator_click_rates(array[(select id from creator_ids where n = 1)])),
  1, 'only the creators asked for come back');
select is((select count(*)::int from public.creator_click_rates('{}')),
  0, 'an empty list gives nothing');
select is((select count(*)::int from public.creator_click_rates(array['00000000-0000-0000-0000-0000000cc999'::uuid])),
  0, 'an unknown creator gives nothing');

-- As an admin ---------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000cc003"}';
select is((select count(*)::int from public.creator_click_rates((select array_agg(id) from creator_ids))),
  7, 'an admin gets the rows');

-- As a creator ----------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000cc101"}';
select is((select count(*)::int from public.creator_click_rates((select array_agg(id) from creator_ids))),
  0, 'a creator, even about themselves, gets nothing');

-- Signed out and the service role ------------------------------------------------------
set local role anon;
select throws_ok($$ select * from public.creator_click_rates('{}') $$, '42501', null,
  'a signed-out visitor is refused');
set local role service_role;
set local request.jwt.claims = '';
select is((select count(*)::int from public.creator_click_rates((select array_agg(id) from creator_ids))),
  0, 'the service role gets nothing');
reset role;

-- A verification that ended stops counting ------------------------------------------------
update public.verification_requests set status = 'rejected', rejection_reason = 'Ended for the test'
 where user_id = (select id from creator_ids where n = 1) and platform = 'youtube';
set local role authenticated;
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000cc001"}';
select is((select followers from public.creator_click_rates(array[(select id from creator_ids where n = 1)])),
  5000::bigint, 'only a currently verified platform counts');
reset role;

select * from finish();
rollback;
