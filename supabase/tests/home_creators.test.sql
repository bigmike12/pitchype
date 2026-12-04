-- Proves the rules from 20261204100000_home_creator_picks.sql: only admins
-- choose the hero's creators; at most four, no repeats, only listed creators
-- with a photo join the list; picks come first in order; a pick who stops
-- being listed drops out without blocking later saves; and nobody gets a
-- rate or handle from home_creators().
-- The local database may hold other creators, so checks look at this test's.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

-- Setup, as the database owner ------------------------------------------------
-- Ama is a business, Zara an admin. Kemi and Tunde are listed with photos,
-- Uche is a draft, Bola is listed without a photo. Femi, listed with a
-- photo but never picked, fills an automatic place.

insert into public.users (id, auth_user_id, email, role, created_at) values
  ('00000000-0000-0000-0000-0000000a0c01', 'a0c0a0c0-0000-0000-0000-000000000c01', 'ama.hc@example.com', 'business', now()),
  ('00000000-0000-0000-0000-0000000a0c02', 'a0c0a0c0-0000-0000-0000-000000000c02', 'kemi.hc@example.com', 'influencer', now()),
  ('00000000-0000-0000-0000-0000000a0c03', 'a0c0a0c0-0000-0000-0000-000000000c03', 'tunde.hc@example.com', 'influencer', now()),
  ('00000000-0000-0000-0000-0000000a0c04', 'a0c0a0c0-0000-0000-0000-000000000c04', 'uche.hc@example.com', 'influencer', now()),
  ('00000000-0000-0000-0000-0000000a0c05', 'a0c0a0c0-0000-0000-0000-000000000c05', 'bola.hc@example.com', 'influencer', now()),
  ('00000000-0000-0000-0000-0000000a0c06', 'a0c0a0c0-0000-0000-0000-000000000c06', 'zara.hc@example.com', 'admin', now()),
  ('00000000-0000-0000-0000-0000000a0c07', 'a0c0a0c0-0000-0000-0000-000000000c07', 'femi.hc@example.com', 'influencer', now());

insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values ('00000000-0000-0000-0000-0000000a0c01', 'Home Picks Biz', 'Ama Eze', 'Lagos', 'Ikeja');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published, photo_version) values
  ('00000000-0000-0000-0000-0000000a0c02', 'Kemi Homepick', 'Lagos', 'Yaba', '{fashion}', true, 1),
  ('00000000-0000-0000-0000-0000000a0c03', 'Tunde Homepick', 'Oyo', 'Ibadan', '{gaming}', true, 1),
  ('00000000-0000-0000-0000-0000000a0c04', 'Uche Homepick', 'Enugu', 'Enugu', '{travel}', false, 1),
  ('00000000-0000-0000-0000-0000000a0c05', 'Bola Homepick', 'Kano', 'Kano', '{fashion}', true, null),
  ('00000000-0000-0000-0000-0000000a0c07', 'Femi Homepick', 'Lagos', 'Lekki', '{fashion}', true, 1);

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000a0c02', 'instagram', 'kemihomepickxq', '5k_10k'),
  ('00000000-0000-0000-0000-0000000a0c03', 'tiktok', 'tundehomepickxq', '50k_100k'),
  ('00000000-0000-0000-0000-0000000a0c04', 'x', 'uchehomepickxq', '1k_5k'),
  ('00000000-0000-0000-0000-0000000a0c05', 'instagram', 'bolahomepickxq', '1k_5k'),
  ('00000000-0000-0000-0000-0000000a0c07', 'tiktok', 'femihomepickxq', '10k_50k');

-- How many creators can show at all (other creators may be in the database).
create temporary table eligible as
  select least(4, count(*))::integer as n
    from public.listed_creators where photo_version is not null;
grant select on eligible to anon, authenticated;

-- Visitors -------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{}';

select throws_ok(
  $$ select public.set_home_creator_picks(array['kemi-homepick']) $$,
  '42501', null, 'a visitor cannot choose the home page creators');
select throws_ok(
  $$ select * from public.home_creator_picks $$,
  '42501', null, 'nor read the picks table');
select lives_ok(
  $$ select * from public.home_creators() $$,
  'but can read the home page creators');

-- A business -----------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0c0a0c0-0000-0000-0000-000000000c01"}';

select throws_ok(
  $$ select public.set_home_creator_picks(array['kemi-homepick']) $$,
  '42501', null, 'a business cannot choose them either');

-- The admin ------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0c0a0c0-0000-0000-0000-000000000c06"}';

select lives_ok(
  $$ select public.set_home_creator_picks(array['tunde-homepick', 'kemi-homepick']) $$,
  'an admin picks Tunde, then Kemi');
select results_eq(
  $$ select slug, picked from public.home_creators() limit 2 $$,
  $$ values ('tunde-homepick', true), ('kemi-homepick', true) $$,
  'the picks lead, in the chosen order');
select is(
  (select count(*)::integer from public.home_creators()
    where slug in ('uche-homepick', 'bola-homepick')),
  0, 'a draft profile and a creator without a photo never show');
select is(
  (select count(*)::integer from public.home_creators()),
  (select n from eligible),
  'empty places fill automatically, up to four');
select is(
  (select bool_or(picked) from public.home_creators()
    where slug not in ('tunde-homepick', 'kemi-homepick')),
  false, 'automatic places are not marked as picks');

select throws_ok(
  $$ select public.set_home_creator_picks(array['a', 'b', 'c', 'd', 'e']) $$,
  'P0001', 'too_many_picks', 'five picks are refused');
select throws_ok(
  $$ select public.set_home_creator_picks(array['kemi-homepick', 'kemi-homepick']) $$,
  'P0001', 'duplicate_pick', 'the same creator twice is refused');
select throws_ok(
  $$ select public.set_home_creator_picks(array['uche-homepick']) $$,
  'P0001', 'creator_not_eligible', 'a draft profile cannot be picked');
select throws_ok(
  $$ select public.set_home_creator_picks(array['bola-homepick']) $$,
  'P0001', 'creator_not_eligible', 'nor a creator without a photo');
select throws_ok(
  $$ select public.set_home_creator_picks(array['nobody-homepick']) $$,
  'P0001', 'creator_not_eligible', 'nor a slug that does not exist');
select results_eq(
  $$ select p.slug from public.home_creator_picks h
       join public.influencer_profiles p on p.user_id = h.user_id
      order by h.position $$,
  $$ values ('tunde-homepick'), ('kemi-homepick') $$,
  'a refused save leaves the picks as they were');

-- Kemi is hidden by an admin: she drops off the home page, but the list can
-- still be saved with her on it.
reset role;
update public.influencer_profiles set hidden_at = now(), hidden_reason = 'test'
 where user_id = '00000000-0000-0000-0000-0000000a0c02';
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0c0a0c0-0000-0000-0000-000000000c06"}';

select is(
  (select count(*)::integer from public.home_creators() where slug = 'kemi-homepick'),
  0, 'a hidden pick is not shown');
select lives_ok(
  $$ select public.set_home_creator_picks(array['kemi-homepick', 'tunde-homepick']) $$,
  'the list still saves with the hidden pick on it, now first');
select is(
  (select slug from public.home_creators() limit 1),
  'tunde-homepick', 'so the first shown is Tunde');

-- What anyone sees ---------------------------------------------------------------
reset role;
set local role anon;
set local request.jwt.claims = '{}';

select is(
  (select count(*)::integer
     from public.home_creators() h, jsonb_array_elements(h.platforms) p
    where p ->> 'handle' is not null),
  0, 'no handle ever reaches the home page');

-- Clearing the list -----------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "a0c0a0c0-0000-0000-0000-000000000c06"}';
select public.set_home_creator_picks(array[]::text[]);
select is(
  (select count(*)::integer from public.home_creator_picks),
  0, 'an empty list clears the picks');

select * from finish();
rollback;
