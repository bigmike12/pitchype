-- Proves the cut-offs and flag notices from 20261204100100: only an admin
-- sets a platform's cut-off, a cut-off change tells exactly the creators whose
-- flag appears or clears, and a check tells the creator when it flags or
-- clears them.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

-- Setup, as the database owner ------------------------------------------------
-- Ada is a business, Bayo and Chidi are creators, Dayo is an admin. Both
-- creators' TikToks were verified yesterday. Bayo's check, two hours ago:
-- a median of 260 views on 7,394 followers (3.5%), so a 400 bps cut-off
-- flags him and 300 or 200 does not. Chidi's check has only 4 posts, which
-- is never a flag.
--
-- Checks are inserted with earlier times here because now() is the same for
-- the whole test, and the latest check is the one with the latest time.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ad001', 'aaaaaaaa-0000-0000-0000-0000000ad001', 'ada@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ad002', 'aaaaaaaa-0000-0000-0000-0000000ad002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ad003', 'aaaaaaaa-0000-0000-0000-0000000ad003', 'chidi@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ad004', 'aaaaaaaa-0000-0000-0000-0000000ad004', 'dayo@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values ('00000000-0000-0000-0000-0000000ad001', 'Brightside Juice', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.influencer_profiles (user_id, display_name, state, city) values
  ('00000000-0000-0000-0000-0000000ad002', 'Bayo Cooks', 'Oyo', 'Ibadan'),
  ('00000000-0000-0000-0000-0000000ad003', 'Chidi Styles', 'Lagos', 'Yaba');

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000ad002', 'tiktok', 'bayocooks', '5k_10k'),
  ('00000000-0000-0000-0000-0000000ad003', 'tiktok', 'chidistyles', '1k_5k');

insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000ad002', 'tiktok', 'bayocooks', 'pitchype-AD0001', 'verified',
   now() - interval '1 day', 7394, '00000000-0000-0000-0000-0000000ad004', now() - interval '1 day', now()),
  ('00000000-0000-0000-0000-0000000ad003', 'tiktok', 'chidistyles', 'pitchype-AD0002', 'verified',
   now() - interval '1 day', 2500, '00000000-0000-0000-0000-0000000ad004', now() - interval '1 day', now());

insert into public.audience_checks
  (user_id, platform, handle, follower_count, recent_views, median_views, checked_by, created_at)
values
  ('00000000-0000-0000-0000-0000000ad002', 'tiktok', 'bayocooks', 7394, '{250,300,200,280,260}', 260,
   '00000000-0000-0000-0000-0000000ad004', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000ad003', 'tiktok', 'chidistyles', 2500, '{1,2,3,4}', 2,
   '00000000-0000-0000-0000-0000000ad004', now() - interval '2 hours');

create temporary view notices as
  select n.user_id, n.kind::text as kind, n.data
    from public.notifications n
   where n.kind::text like 'audience_%';

create temporary view bayo_notices as
  select kind, data from notices where user_id = '00000000-0000-0000-0000-0000000ad002';

-- Who may set a cut-off ----------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad001"}';
select throws_ok($$ select public.set_audience_cutoff('tiktok', 400) $$,
  '42501', null, 'a business cannot set a cut-off');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad002"}';
select throws_ok($$ select public.set_audience_cutoff('tiktok', 400) $$,
  '42501', null, 'a creator cannot set a cut-off');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad004"}';
select throws_ok($$ select public.set_audience_cutoff('tiktok', 0) $$,
  '22023', null, 'a cut-off of 0 is refused');
select throws_ok($$ select public.set_audience_cutoff('tiktok', 10001) $$,
  '22023', null, 'a cut-off above 100% is refused');

-- A cut-off change tells exactly the creators whose flag changed -----------------

select lives_ok($$ select public.set_audience_cutoff('tiktok', 400) $$, 'an admin sets TikTok''s cut-off to 4%');
reset role;

select is(
  (select array[min_views_bps::text, updated_by::text] from public.audience_cutoffs where platform = 'tiktok'),
  array['400', '00000000-0000-0000-0000-0000000ad004'], 'the cut-off and who set it are stored');
select is((select count(*)::int from bayo_notices), 1, 'Bayo is told once');
select is(
  (select array[kind, data ->> 'platform', data ->> 'median_views', data ->> 'follower_count'] from bayo_notices),
  array['audience_flagged', 'tiktok', '260', '7394'], 'that his TikTok views are low, with the figures');
select is((select count(*)::int from notices where user_id <> '00000000-0000-0000-0000-0000000ad002'), 0,
  'Chidi (not enough posts) and the admin are told nothing');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad004"}';
select public.set_audience_cutoff('tiktok', 400);
reset role;
select is((select count(*)::int from notices), 1, 'setting the same cut-off again tells nobody');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad004"}';
select public.set_audience_cutoff('instagram', 9000);
reset role;
select is((select count(*)::int from notices), 1, 'a cut-off on another platform tells nobody');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad004"}';
select public.set_audience_cutoff('tiktok', 200);
reset role;
select is(
  (select array[count(*) filter (where kind = 'audience_flagged'), count(*) filter (where kind = 'audience_cleared')]::int[]
     from bayo_notices),
  array[1, 1], 'lowering the cut-off below Bayo''s views clears his flag, once');
select is(
  (select data ->> 'platform' from bayo_notices where kind = 'audience_cleared'), 'tiktok',
  'the clearing notice names the platform');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad004"}';
select public.set_audience_cutoff('tiktok', 300);
reset role;
select is((select count(*)::int from notices), 2, '300 still fits Bayo''s 3.5%, so nobody is told');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad004"}';
select public.set_audience_cutoff('tiktok', 400);
select lives_ok($$ select public.set_audience_cutoff('tiktok', null) $$, 'an admin turns TikTok''s flags off');
reset role;
select is(
  (select array[count(*) filter (where kind = 'audience_flagged'), count(*) filter (where kind = 'audience_cleared')]::int[]
     from bayo_notices),
  array[2, 2], 'flagged again at 400, then cleared when the cut-off is removed');
select is((select min_views_bps from public.audience_cutoffs where platform = 'tiktok'), null,
  'no cut-off is stored');
select is((select count(*)::int from notices where user_id <> '00000000-0000-0000-0000-0000000ad002'), 0,
  'Chidi is still told nothing');

-- A check tells the creator when it flags or clears them --------------------------
-- A newer check, an hour ago, at a median of 300 (4.06%): it fits 400.

insert into public.audience_checks
  (user_id, platform, handle, follower_count, recent_views, median_views, checked_by, created_at)
values
  ('00000000-0000-0000-0000-0000000ad002', 'tiktok', 'bayocooks', 7394, '{300,300,300,300,300}', 300,
   '00000000-0000-0000-0000-0000000ad004', now() - interval '1 hour');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad004"}';
select public.set_audience_cutoff('tiktok', 400);
reset role;
select is((select count(*)::int from notices), 4, 'Bayo''s newer check fits 400, so the cut-off tells nobody');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad004"}';
select public.record_audience_check('00000000-0000-0000-0000-0000000ad002', 'tiktok', 7394, '{250,300,200,280,260}');
reset role;
select is(
  (select array[count(*) filter (where kind = 'audience_flagged'), count(*) filter (where kind = 'audience_cleared')]::int[]
     from bayo_notices),
  array[3, 2], 'a check that flags Bayo tells him once');
select is(
  (select count(*)::int from bayo_notices
    where kind = 'audience_flagged'
      -- A cut-off change also says so ('reason': 'cutoff', 20261204100500).
      and data - 'reason' = '{"platform": "tiktok", "median_views": 260, "follower_count": 7394}'::jsonb),
  3, 'every flag notice carries the platform, the median and the follower count');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ad004"}';
select public.record_audience_check('00000000-0000-0000-0000-0000000ad002', 'tiktok', 7400, '{250,250,250,250,250}');
reset role;
select is((select count(*)::int from notices), 5, 'a following check that still flags tells nobody');

select is((select count(*)::int from notices where user_id = '00000000-0000-0000-0000-0000000ad004'), 0,
  'the admin who acted is never told');

-- Grants --------------------------------------------------------------------------

select ok(
  has_function_privilege('authenticated', 'public.set_audience_cutoff(public.social_platform, integer)', 'execute')
  and not has_function_privilege('anon', 'public.set_audience_cutoff(public.social_platform, integer)', 'execute'),
  'signed-in callers may call set_audience_cutoff (it checks for an admin); signed-out may not');

select * from finish();
rollback;
