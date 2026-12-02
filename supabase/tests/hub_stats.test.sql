-- Proves hub views and link clicks are counted once per visitor per Lagos day
-- and read only by the creator (migration 20261207100500_hub_stats).
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

-- Bayo has a published hub with two links; Chidi's hub is hidden by an admin.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000b0001', 'cccccccc-0000-0000-0000-000000000001', 'bayo-stats@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b0002', 'cccccccc-0000-0000-0000-000000000002', 'chidi-stats@example.com', 'influencer');
insert into public.influencer_profiles (user_id, display_name, state, city, slug) values
  ('00000000-0000-0000-0000-0000000b0001', 'Bayo', 'Oyo', 'Ibadan', 'bayo-stats'),
  ('00000000-0000-0000-0000-0000000b0002', 'Chidi', 'Lagos', 'Yaba', 'chidi-stats');
update public.influencer_profiles set hub_published = true
 where user_id in ('00000000-0000-0000-0000-0000000b0001', '00000000-0000-0000-0000-0000000b0002');
update public.influencer_profiles set hidden_at = now(), hidden_reason = 'Test'
 where user_id = '00000000-0000-0000-0000-0000000b0002';
insert into public.hub_links (id, user_id, title, url, position) values
  ('33333333-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000b0001', 'Recipes', 'https://example.com/recipes', 1),
  ('33333333-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000b0001', 'Shop', 'https://example.com/shop', 2),
  ('33333333-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000b0002', 'Hidden', 'https://example.com/hidden', 1);

-- Visits and clicks, as the server (service role) records them.
set local role service_role;
select public.record_hub_view('bayo-stats', 'visitor-a');
select public.record_hub_view('bayo-stats', 'visitor-a');
select public.record_hub_view('bayo-stats', 'visitor-b');
select public.record_hub_view('chidi-stats', 'visitor-a');
select public.record_hub_view('nobody-here', 'visitor-a');

select is(public.record_hub_link_click('33333333-0000-0000-0000-000000000001', 'visitor-a'),
  'https://example.com/recipes', 'a click answers the link''s address');
select public.record_hub_link_click('33333333-0000-0000-0000-000000000001', 'visitor-a');
select is(public.record_hub_link_click('33333333-0000-0000-0000-000000000001', null),
  'https://example.com/recipes', 'with no visitor it only looks the link up');
select is(public.record_hub_link_click('33333333-0000-0000-0000-000000000003', 'visitor-a'), null,
  'a link on a hidden hub answers nothing');
select is(public.record_hub_link_click('33333333-0000-0000-0000-000000000009', 'visitor-a'), null,
  'an unknown link answers nothing');
reset role;

select is((select count(*)::int from public.hub_daily_visits
            where user_id = '00000000-0000-0000-0000-0000000b0001'), 2,
  'a second view by the same visitor the same Lagos day doesn''t count');
select is((select count(*)::int from public.hub_daily_visits
            where user_id = '00000000-0000-0000-0000-0000000b0002'), 0,
  'a hidden hub''s views are not recorded');
select is((select count(*)::int from public.hub_link_clicks where link_id::text like '33333333-%'), 1,
  'one click per visitor per link per day; a look-up and a hidden hub record nothing');
select is((select day from public.hub_daily_visits limit 1), (now() at time zone 'Africa/Lagos')::date,
  'the day is the Lagos day');

-- Reading the numbers.
set local role authenticated;
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-000000000001"}';
select is(public.hub_stats() -> 'views7', '2'::jsonb, 'Bayo sees 2 views in 7 days');
select is(public.hub_stats() -> 'links' -> 0 ->> 'clicks7', '1', 'and 1 click on his first link');
select is(jsonb_array_length(public.hub_stats() -> 'links'), 2, 'every one of his links is listed');

set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-000000000002"}';
select is(public.hub_stats() -> 'views7', '0'::jsonb, 'Chidi sees only his own numbers');

select throws_ok($$ select * from public.hub_daily_visits $$, '42501', null,
  'signed-in people cannot read the visits table');
set local role anon;
select throws_ok($$ select * from public.hub_link_clicks $$, '42501', null,
  'visitors cannot read the clicks table');

select * from finish();
rollback;
