-- Proves the audience checks from 20261204095900_audience_checks: the median
-- and state rules, who may record a check, that a check belongs to the
-- creator's verified handle, that the newer of a check and a verification
-- gives the follower count, and that checks are append-only.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(33);

-- Setup, as the database owner ------------------------------------------------
-- Ada is a business, Bayo and Chidi are creators, Dayo is an admin. Bayo's
-- TikTok, bayocooks, was verified yesterday at 7,394 followers; Chidi's
-- TikTok is not verified.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ac001', 'aaaaaaaa-0000-0000-0000-0000000ac001', 'ada@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ac002', 'aaaaaaaa-0000-0000-0000-0000000ac002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ac003', 'aaaaaaaa-0000-0000-0000-0000000ac003', 'chidi@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ac004', 'aaaaaaaa-0000-0000-0000-0000000ac004', 'dayo@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values ('00000000-0000-0000-0000-0000000ac001', 'Brightside Juice', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.influencer_profiles (user_id, display_name, state, city) values
  ('00000000-0000-0000-0000-0000000ac002', 'Bayo Cooks', 'Oyo', 'Ibadan'),
  ('00000000-0000-0000-0000-0000000ac003', 'Chidi Styles', 'Lagos', 'Yaba');

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000ac002', 'tiktok', 'bayocooks', '5k_10k'),
  ('00000000-0000-0000-0000-0000000ac003', 'tiktok', 'chidistyles', '1k_5k');

insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000ac002', 'tiktok', 'bayocooks', 'pitchype-AC0001', 'verified',
   now() - interval '1 day', 7394, '00000000-0000-0000-0000-0000000ac004', now() - interval '1 day', now());

create temporary view bayo_tiktok as
  select * from public.creator_platform_status
   where user_id = '00000000-0000-0000-0000-0000000ac002' and platform = 'tiktok';

-- The rules -------------------------------------------------------------------

select is(public.median_views('{}'), null, 'no views have no median');
select is(public.median_views('{300,250,200}'), 250, 'an odd count takes the middle view');
select is(public.median_views('{200,250,300,301}'), 275, 'an even count takes the floor of the middle two');

select is(public.audience_state(7394, '{250,300,200,280}', 300), 'not_enough_posts',
  'fewer than 5 posts is never a flag');
-- 260 views on 7,394 followers is 3.5%: it fits a 3% cut-off but not a 4% one
-- (2,600,000 < 400 x 7,394 = 2,957,600).
select is(public.audience_state(7394, '{250,300,200,280,260}', 300), 'fits',
  '260 views on 7,394 followers fits a 3% cut-off');
select is(public.audience_state(7394, '{250,300,200,280,260}', 400), 'low_views',
  '260 views on 7,394 followers is below a 4% cut-off');
select is(public.audience_state(7394, '{250,300,200,280,260}', null), 'fits',
  'no cut-off set means no flag');
select is(public.audience_state(0, '{1,1,1,1,1}', 300), 'fits',
  'a follower count of 0 never flags');
select is(public.audience_state(1000, '{30,30,30,30,30}', 300), 'fits',
  'exactly at the cut-off fits');

select is((select audience_state from bayo_tiktok), 'none', 'a verified platform with no check is none');

-- Recording a check -----------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ac004"}';

select lives_ok(
  $$ select public.record_audience_check(
       '00000000-0000-0000-0000-0000000ac002', 'tiktok', 7000, '{250,300,200,280,260}') $$,
  'an admin records a check on Bayo''s verified TikTok');
select throws_ok(
  $$ select public.record_audience_check(
       '00000000-0000-0000-0000-0000000ac003', 'tiktok', 2000, '{250,300,200,280,260}') $$,
  'P0001', 'not_verified', 'an unverified handle cannot be checked');
select throws_ok(
  $$ select public.record_audience_check(
       '00000000-0000-0000-0000-0000000ac002', 'tiktok', 7000, '{1,2,3,4,5,6,7,8,9,10,11}') $$,
  '22023', null, 'at most 10 posts');
select throws_ok(
  $$ select public.record_audience_check(
       '00000000-0000-0000-0000-0000000ac002', 'tiktok', 7000, '{1,2,3,4,-5}') $$,
  '22023', null, 'views are never negative');
select throws_ok(
  $$ select public.record_audience_check(
       '00000000-0000-0000-0000-0000000ac002', 'tiktok', -1, '{1,2,3,4,5}') $$,
  '22023', null, 'a follower count is never negative');

reset role;

select is(
  (select array[verified_follower_count, median_views, audience_post_count, audience_follower_count]
     from bayo_tiktok),
  array[7000, 260, 5, 7000], 'the check''s count is newer than the verification''s, so it counts');
select is((select effective_range from bayo_tiktok), '5k_10k'::public.follower_range,
  'the range follows the check');
select is((select audience_state from bayo_tiktok), 'fits', 'no cut-off yet, so the views fit');
select ok((select audience_checked_at is not null and verified_at = audience_checked_at from bayo_tiktok),
  'verified_at is the check''s time');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ac002"}';

select throws_ok(
  $$ select public.record_audience_check(
       '00000000-0000-0000-0000-0000000ac002', 'tiktok', 90000, '{9000,9000,9000,9000,9000}') $$,
  '42501', null, 'creators cannot record their own check');
select is((select count(*)::int from public.audience_checks), 1, 'Bayo sees his own check');
select is((select median_views from public.audience_checks), 260, 'with its median');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ac001"}';
select is((select count(*)::int from public.audience_checks), 0, 'a business cannot read checks directly');

-- A newer verification wins over an older check ---------------------------------

reset role;
-- Re-verify Bayo's handle as the admin, with no views, at 8,000 followers.
insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000ac002', 'tiktok', 'bayocooks', 'pitchype-AC0002', 'pending', now(), now() + interval '1 day');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ac004"}';
select public.review_handle_verification(
  (select id from public.verification_requests where code = 'pitchype-AC0002'), true, 8000);
reset role;

-- The check and the review share now() in this transaction; ties go to the
-- check, so move the review a minute later to make it the newer one.
update public.verification_requests set reviewed_at = now() + interval '1 minute'
 where code = 'pitchype-AC0002';

select is((select array[verified_follower_count, median_views] from bayo_tiktok), array[8000, 260],
  'the newer verification gives the count; the check still gives the views');

-- The check belongs to the handle -------------------------------------------------

update public.influencer_platforms set handle = 'bayoeats'
 where user_id = '00000000-0000-0000-0000-0000000ac002' and platform = 'tiktok';
select is((select audience_state from bayo_tiktok), 'none', 'a new handle has no check');

update public.influencer_platforms set handle = 'bayocooks'
 where user_id = '00000000-0000-0000-0000-0000000ac002' and platform = 'tiktok';
select is((select audience_state from bayo_tiktok), 'none',
  'changing back does not apply the check until the handle is verified again');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ac002"}';
select public.request_handle_verification('tiktok');
select public.submit_handle_verification(
  (select id from public.verification_requests where status = 'pending' and platform = 'tiktok'));
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ac004"}';
select public.review_handle_verification(
  request_id => (select id from public.verification_requests
                  where user_id = '00000000-0000-0000-0000-0000000ac002' and status = 'pending'),
  approve => true,
  follower_count => 8000);
reset role;

select is((select median_views from bayo_tiktok), 260, 're-verifying the old handle brings its check back');

-- Grants ----------------------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated',
    'public.write_audience_check(uuid, public.social_platform, integer, integer[], uuid, text)', 'execute')
  and not has_function_privilege('service_role',
    'public.write_audience_check(uuid, public.social_platform, integer, integer[], uuid, text)', 'execute'),
  'no role may write a check directly');
select ok(
  has_function_privilege('authenticated',
    'public.review_handle_verification(uuid, boolean, integer, integer[], text)', 'execute')
  and not has_function_privilege('anon',
    'public.review_handle_verification(uuid, boolean, integer, integer[], text)', 'execute'),
  'review_handle_verification keeps its grants');

-- Append-only -----------------------------------------------------------------------

select throws_ok($$ update public.audience_checks set follower_count = 1 $$, 'P0001',
  'audience_checks_append_only', 'checks cannot be changed, even by the owner');
select throws_ok($$ delete from public.audience_checks $$, 'P0001',
  'audience_checks_append_only', 'checks cannot be deleted, even by the owner');

-- Checking at verification review --------------------------------------------------

insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000ac003', 'tiktok', 'chidistyles', 'pitchype-AC0003', 'pending', now(), now() + interval '1 day');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ac004"}';
select public.review_handle_verification(
  request_id => (select id from public.verification_requests where code = 'pitchype-AC0003'),
  approve => true,
  follower_count => 2500,
  recent_views => '{1,2,3,4,5}');

select is(
  (select array[count(*), min(follower_count), min(median_views)]::int[]
     from public.audience_checks where user_id = '00000000-0000-0000-0000-0000000ac003'),
  array[1, 2500, 3], 'verifying with views writes one check at the same follower count');
select is(
  (select array[count(*), bool_and(checked_by = '00000000-0000-0000-0000-0000000ac004')::int]::int[]
     from public.audience_checks where user_id = '00000000-0000-0000-0000-0000000ac003' and handle = 'chidistyles'),
  array[1, 1], 'on the verified handle, by the admin who reviewed');

select * from finish();
rollback;
