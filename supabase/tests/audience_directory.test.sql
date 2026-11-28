-- Proves the directory side of the audience check (20261204100300): view
-- figures and flags reach businesses and admins only, through
-- creator_platforms_json in search_creators and get_listed_creator, and only
-- they may hide creators whose views are low for their audience size.
-- Counts are limited to this test's people: the local database may hold others.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(23);

-- Setup, as the database owner ------------------------------------------------
-- Ada is a business, Bayo and Chidi are listed creators, Dayo is an admin.
-- Bayo's TikTok is verified at 7,394 and checked at a median of 260 views
-- (3.5%), so TikTok's 400 bps cut-off flags it; his Instagram is
-- self-reported and never checked. Chidi's TikTok is self-reported, so it has
-- no figures (state none).

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ae001', 'aaaaaaaa-0000-0000-0000-0000000ae001', 'ada.ad@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ae002', 'aaaaaaaa-0000-0000-0000-0000000ae002', 'bayo.ad@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ae003', 'aaaaaaaa-0000-0000-0000-0000000ae003', 'chidi.ad@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ae004', 'aaaaaaaa-0000-0000-0000-0000000ae004', 'dayo.ad@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values ('00000000-0000-0000-0000-0000000ae001', 'Brightside Juice', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000ae002', 'Bayo Viewcheck', 'Oyo', 'Ibadan', '{food-and-drinks}', true),
  ('00000000-0000-0000-0000-0000000ae003', 'Chidi Viewcheck', 'Lagos', 'Yaba', '{fashion}', true);

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000ae002', 'tiktok', 'bayoviewcheck', '5k_10k'),
  ('00000000-0000-0000-0000-0000000ae002', 'instagram', 'bayoviewcheck', '5k_10k'),
  ('00000000-0000-0000-0000-0000000ae003', 'tiktok', 'chidiviewcheck', '1k_5k');

insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000ae002', 'tiktok', 'bayoviewcheck', 'pitchype-AE0001', 'verified',
   now() - interval '1 day', 7394, '00000000-0000-0000-0000-0000000ae004', now() - interval '1 day', now());

insert into public.audience_checks
  (user_id, platform, handle, follower_count, recent_views, median_views, checked_by, created_at)
values
  ('00000000-0000-0000-0000-0000000ae002', 'tiktok', 'bayoviewcheck', 7394, '{250,300,200,280,260}', 260,
   '00000000-0000-0000-0000-0000000ae004', now() - interval '2 hours');

-- The slugs, readable by everyone in the test (visitors can't read profiles).
create temporary table test_slugs as
  select user_id, slug from public.influencer_profiles
   where user_id in ('00000000-0000-0000-0000-0000000ae002', '00000000-0000-0000-0000-0000000ae003');
grant select on test_slugs to anon, authenticated;

-- This test's creators as the directory returns them to whoever is asking.
create temporary view test_creators as
  select * from public.search_creators(page_size => 50)
   where slug in (select slug from test_slugs);
grant select on test_creators to anon, authenticated;

-- Every audience value in a platforms list that isn't JSON null.
create function pg_temp.audience_values(platforms jsonb)
returns integer
language sql
immutable
as $$
  select count(*)::int
    from jsonb_array_elements(platforms) e
   where coalesce(e -> 'audience', 'null'::jsonb) <> 'null'::jsonb
$$;

-- One platform's audience from a platforms list.
create function pg_temp.audience_of(platforms jsonb, on_platform text)
returns jsonb
language sql
immutable
as $$
  select e -> 'audience' from jsonb_array_elements(platforms) e where e ->> 'platform' = on_platform
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae004"}';
select public.set_audience_cutoff('tiktok', 400);
reset role;

-- Visitors ---------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{}';

select is((select count(*)::int from test_creators), 2, 'visitors see both creators');
select is((select sum(pg_temp.audience_values(platforms))::int from test_creators), 0,
  'visitors get no view figures in the directory');
select is(
  (select pg_temp.audience_values(c.platforms)
     from public.get_listed_creator((select slug from test_slugs where user_id = '00000000-0000-0000-0000-0000000ae002')) c),
  0, 'visitors get no view figures on Bayo''s profile');
select throws_ok(
  $$ select * from public.search_creators(hide_low_views => true) $$,
  '42501', 'only businesses can filter by views', 'visitors cannot filter by views');

-- Chidi, a creator -----------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae003"}';

select is((select sum(pg_temp.audience_values(platforms))::int from test_creators), 0,
  'creators get no view figures in the directory');
select is(
  (select pg_temp.audience_values(c.platforms)
     from public.get_listed_creator((select slug from test_slugs where user_id = '00000000-0000-0000-0000-0000000ae002')) c),
  0, 'creators get no view figures on another creator''s profile');
select throws_ok(
  $$ select * from public.search_creators(hide_low_views => true) $$,
  '42501', 'only businesses can filter by views', 'creators cannot filter by views');

-- Ada, a business ------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae001"}';

create temporary view bayo_tiktok as
  select pg_temp.audience_of(platforms, 'tiktok') as audience
    from test_creators
   where slug = (select slug from test_slugs where user_id = '00000000-0000-0000-0000-0000000ae002');
grant select on bayo_tiktok to authenticated;

select is((select audience ->> 'state' from bayo_tiktok), 'low_views',
  'a business sees Bayo''s TikTok flagged in the directory');
select is((select (audience ->> 'median_views')::int from bayo_tiktok), 260, 'with the median views');
select is((select (audience ->> 'post_count')::int from bayo_tiktok), 5, 'the number of posts');
select is((select (audience ->> 'follower_count')::int from bayo_tiktok), 7394, 'the follower count');
select ok((select (audience ->> 'checked_at') is not null from bayo_tiktok), 'and when it was checked');
select is(
  (select pg_temp.audience_of(platforms, 'instagram') from test_creators
    where slug = (select slug from test_slugs where user_id = '00000000-0000-0000-0000-0000000ae002')),
  '{"state": "none"}'::jsonb, 'an unchecked platform says only that it has no figures');
select is(
  (select pg_temp.audience_of(platforms, 'tiktok') from test_creators
    where slug = (select slug from test_slugs where user_id = '00000000-0000-0000-0000-0000000ae003')),
  '{"state": "none"}'::jsonb, 'Chidi''s self-reported TikTok has no figures');
select is(
  (select pg_temp.audience_of(c.platforms, 'tiktok') ->> 'median_views'
     from public.get_listed_creator((select slug from test_slugs where user_id = '00000000-0000-0000-0000-0000000ae002')) c),
  '260', 'a business sees the figures on Bayo''s profile too');

select is(
  (select array_agg(slug order by slug) from public.search_creators(page_size => 50, hide_low_views => true)
    where slug in (select slug from test_slugs)),
  (select array_agg(slug order by slug) from test_slugs where user_id = '00000000-0000-0000-0000-0000000ae003'),
  'hiding low views drops Bayo and keeps Chidi, who has no figures');
select is(
  (select array_agg(slug order by slug) from public.search_creators(page_size => 50, on_platform => 'instagram', hide_low_views => true)
    where slug in (select slug from test_slugs)),
  (select array_agg(slug order by slug) from test_slugs where user_id = '00000000-0000-0000-0000-0000000ae002'),
  'with Instagram chosen only Instagram counts, so Bayo stays');
select is(
  (select count(*)::int from public.search_creators(page_size => 50, on_platform => 'tiktok', hide_low_views => true)
    where slug in (select slug from test_slugs)
      and slug = (select slug from test_slugs where user_id = '00000000-0000-0000-0000-0000000ae002')),
  0, 'with TikTok chosen Bayo is hidden');
select is(
  (select count(*)::int from public.search_creators(page_size => 50, hide_low_views => false)
    where slug in (select slug from test_slugs)),
  2, 'without the filter both creators show');

-- Dayo, an admin ---------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae004"}';

select is((select audience ->> 'state' from bayo_tiktok), 'low_views', 'an admin sees the flag too');
select lives_ok(
  $$ select * from public.search_creators(hide_low_views => true) $$, 'an admin may filter by views');

-- Without a cut-off nothing is flagged ------------------------------------------------
select public.set_audience_cutoff('tiktok', null);

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae001"}';
select is((select audience ->> 'state' from bayo_tiktok), 'fits',
  'with no TikTok cut-off Bayo''s figures show without a flag');
select is(
  (select count(*)::int from public.search_creators(page_size => 50, hide_low_views => true)
    where slug in (select slug from test_slugs)),
  2, 'and the filter hides nobody');

select * from finish();
rollback;
