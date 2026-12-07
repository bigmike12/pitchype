-- Proves the recheck requests from 20261204100200: a creator asks for a
-- recheck only on a checked platform, with one open request per platform and
-- one request per platform per 7 days; the admin's next check answers it and
-- tells the creator exactly once; changing or removing the handle closes it;
-- and the creator's and admins' reads show the right rows to the right people.
-- Also that verification review, which now locks the platform row first,
-- works and fails as before.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(53);

-- Setup, as the database owner ------------------------------------------------
-- Ada is a business, Bayo and Chidi are creators, Dayo is an admin. Bayo's
-- TikTok, Instagram and YouTube and Chidi's TikTok, Instagram and YouTube were
-- verified yesterday. Bayo also lists X, not verified. The cut-off is 400 bps
-- (4%) on TikTok and Instagram.
--
-- Earlier checks are inserted with earlier times because now() is the same
-- for the whole test and the latest check is the one with the latest time;
-- each platform gets at most one check written through the functions.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ae001', 'aaaaaaaa-0000-0000-0000-0000000ae001', 'ada@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ae002', 'aaaaaaaa-0000-0000-0000-0000000ae002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ae003', 'aaaaaaaa-0000-0000-0000-0000000ae003', 'chidi@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ae004', 'aaaaaaaa-0000-0000-0000-0000000ae004', 'dayo@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values ('00000000-0000-0000-0000-0000000ae001', 'Brightside Juice', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.influencer_profiles (user_id, display_name, state, city) values
  ('00000000-0000-0000-0000-0000000ae002', 'Bayo Cooks', 'Oyo', 'Ibadan'),
  ('00000000-0000-0000-0000-0000000ae003', 'Chidi Styles', 'Lagos', 'Yaba');

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000ae002', 'tiktok', 'bayocooks', '5k_10k'),
  ('00000000-0000-0000-0000-0000000ae002', 'instagram', 'bayo.cooks', '5k_10k'),
  ('00000000-0000-0000-0000-0000000ae002', 'youtube', 'bayocookstv', '1k_5k'),
  ('00000000-0000-0000-0000-0000000ae002', 'x', 'bayo_cooks', '1k_5k'),
  ('00000000-0000-0000-0000-0000000ae003', 'tiktok', 'chidistyles', '5k_10k'),
  ('00000000-0000-0000-0000-0000000ae003', 'instagram', 'chidi.styles', '5k_10k'),
  ('00000000-0000-0000-0000-0000000ae003', 'youtube', 'chidistylestv', '1k_5k');

insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
select u, p::public.social_platform, h, c, 'verified', now() - interval '1 day', f,
       '00000000-0000-0000-0000-0000000ae004', now() - interval '1 day', now()
  from (values
    ('00000000-0000-0000-0000-0000000ae002'::uuid, 'tiktok', 'bayocooks', 'pitchype-AE0001', 7394),
    ('00000000-0000-0000-0000-0000000ae002'::uuid, 'instagram', 'bayo.cooks', 'pitchype-AE0002', 7394),
    ('00000000-0000-0000-0000-0000000ae002'::uuid, 'youtube', 'bayocookstv', 'pitchype-AE0003', 2000),
    ('00000000-0000-0000-0000-0000000ae003'::uuid, 'tiktok', 'chidistyles', 'pitchype-AE0004', 7394),
    ('00000000-0000-0000-0000-0000000ae003'::uuid, 'instagram', 'chidi.styles', 'pitchype-AE0005', 7394),
    ('00000000-0000-0000-0000-0000000ae003'::uuid, 'youtube', 'chidistylestv', 'pitchype-AE0006', 2000)
  ) as t (u, p, h, c, f);

update public.audience_cutoffs set min_views_bps = 400 where platform in ('tiktok', 'instagram');

create temporary view notices as
  select n.user_id, n.kind::text as kind, n.data
    from public.notifications n
   where n.kind::text like 'audience_%';

create temporary view bayo_notices as
  select kind, data from notices where user_id = '00000000-0000-0000-0000-0000000ae002';

create temporary view chidi_notices as
  select kind, data from notices where user_id = '00000000-0000-0000-0000-0000000ae003';

grant select on notices, bayo_notices, chidi_notices to authenticated;

-- Only a checked platform can be rechecked ------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae002"}';
select throws_ok($$ select public.request_audience_recheck('tiktok') $$,
  'P0001', 'not_checked', 'Bayo cannot ask for a recheck before his TikTok is checked');
select throws_ok($$ select public.request_audience_recheck('x') $$,
  'P0001', 'not_checked', 'nor on a platform that isn''t verified');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae001"}';
select throws_ok($$ select public.request_audience_recheck('tiktok') $$,
  '42501', null, 'a business cannot ask for a recheck');
reset role;

-- Bayo's TikTok was checked two hours ago: a median of 400 on 7,394 (5.4%),
-- which fits 400. His Instagram the same, so a check at 260 flags it.
insert into public.audience_checks
  (user_id, platform, handle, follower_count, recent_views, median_views, checked_by, created_at)
values
  ('00000000-0000-0000-0000-0000000ae002', 'tiktok', 'bayocooks', 7394, '{400,400,400,400,400}', 400,
   '00000000-0000-0000-0000-0000000ae004', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000ae002', 'instagram', 'bayo.cooks', 7394, '{400,400,400,400,400}', 400,
   '00000000-0000-0000-0000-0000000ae004', now() - interval '2 hours');

-- One open request per platform -------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae002"}';
select lives_ok($$ select public.request_audience_recheck('tiktok') $$, 'after a check, Bayo asks for a recheck');
select throws_ok($$ select public.request_audience_recheck('tiktok') $$,
  'P0001', 'recheck_open', 'a second request while one is open is refused');
select is(
  (select array[recheck_open::text, (recheck_available_at = now() + interval '7 days')::text]
     from public.own_audience() where platform = 'tiktok'),
  array['true', 'true'], 'Bayo sees his open request and when he can ask again');
reset role;

select is(
  (select array[status, handle] from public.audience_recheck_requests
    where user_id = '00000000-0000-0000-0000-0000000ae002' and platform = 'tiktok'),
  array['open', 'bayocooks'], 'the request is open on his current handle');

-- A check that keeps the state answers the request and tells him once ------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae004"}';
select public.record_audience_check('00000000-0000-0000-0000-0000000ae002', 'tiktok', 7394, '{420,400,410,390,405}');
reset role;

create temporary view tiktok_check as
  select id::text as id from public.audience_checks
   where user_id = '00000000-0000-0000-0000-0000000ae002' and platform = 'tiktok' and created_at = now();

select is(
  (select array[status, check_id::text, (finished_at = now())::text] from public.audience_recheck_requests
    where user_id = '00000000-0000-0000-0000-0000000ae002' and platform = 'tiktok'),
  array['done', (select id from tiktok_check), 'true'], 'the admin''s check answers the request');
select is((select count(*)::int from bayo_notices), 1, 'Bayo is told once');
select is(
  (select array[kind, data ->> 'platform', data ->> 'state'] from bayo_notices),
  array['audience_recheck_done', 'tiktok', 'fits'], 'that his TikTok recheck is done, and how it fits');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae002"}';
select throws_ok($$ select public.request_audience_recheck('tiktok') $$,
  'P0001', 'recheck_too_soon', 'a new request the same day is too soon');
select is(
  (select recheck_open from public.own_audience() where platform = 'tiktok'), false,
  'nothing is open after the answer');
reset role;

-- A check that flips the flag tells him that, not "recheck done" ----------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae002"}';
select lives_ok($$ select public.request_audience_recheck('instagram') $$, 'Bayo asks for an Instagram recheck');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae004"}';
select public.record_audience_check('00000000-0000-0000-0000-0000000ae002', 'instagram', 7394, '{250,300,200,280,260}');
reset role;

select is(
  (select array[count(*) filter (where kind = 'audience_flagged'),
                count(*) filter (where kind = 'audience_recheck_done')]::int[]
     from bayo_notices where data ->> 'platform' = 'instagram'),
  array[1, 0], 'a recheck that flags him writes one flag notice and no "recheck done"');
select is(
  (select status from public.audience_recheck_requests
    where user_id = '00000000-0000-0000-0000-0000000ae002' and platform = 'instagram'),
  'done', 'and still answers the request');

-- A check that moves a flagged creator back to fits clears them once ----------------
-- Chidi's TikTok was checked two hours ago at 260 (3.5%): flagged.

insert into public.audience_checks
  (user_id, platform, handle, follower_count, recent_views, median_views, checked_by, created_at)
values
  ('00000000-0000-0000-0000-0000000ae003', 'tiktok', 'chidistyles', 7394, '{250,300,200,280,260}', 260,
   '00000000-0000-0000-0000-0000000ae004', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000ae003', 'instagram', 'chidi.styles', 7394, '{400,400,400,400,400}', 400,
   '00000000-0000-0000-0000-0000000ae004', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000ae003', 'youtube', 'chidistylestv', 2000, '{400,400,400,400,400}', 400,
   '00000000-0000-0000-0000-0000000ae004', now() - interval '2 hours');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae004"}';
select public.record_audience_check('00000000-0000-0000-0000-0000000ae003', 'tiktok', 7394, '{400,400,400,400,400}');
reset role;

select is(
  (select array[count(*) filter (where kind = 'audience_cleared'), count(*)]::int[]
     from chidi_notices where data ->> 'platform' = 'tiktok'),
  array[1, 1], 'a new check that fits Chidi again sends exactly one clearing notice');

-- Changing or removing the handle closes an open request ----------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae003"}';
select lives_ok($$ select public.request_audience_recheck('instagram') $$, 'Chidi asks for an Instagram recheck');
select lives_ok($$ select public.request_audience_recheck('youtube') $$, 'and a YouTube one');
update public.influencer_platforms set handle = 'chidi.styles.ng'
 where user_id = '00000000-0000-0000-0000-0000000ae003' and platform = 'instagram';
delete from public.influencer_platforms
 where user_id = '00000000-0000-0000-0000-0000000ae003' and platform = 'youtube';
reset role;

select is(
  (select array[status, (finished_at = now())::text] from public.audience_recheck_requests
    where user_id = '00000000-0000-0000-0000-0000000ae003' and platform = 'instagram'),
  array['closed', 'true'], 'changing the handle closes the open request');
select is(
  (select status from public.audience_recheck_requests
    where user_id = '00000000-0000-0000-0000-0000000ae003' and platform = 'youtube'),
  'closed', 'removing the platform closes it too');
select is(
  (select array[status, check_id::text] from public.audience_recheck_requests
    where user_id = '00000000-0000-0000-0000-0000000ae002' and platform = 'tiktok'),
  array['done', (select id from tiktok_check)], 'an answered request is left as it was');

-- The creator's own view -------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae002"}';
select is(
  (select array_agg(platform::text || ':' || handle || ':' || state order by platform::text)
     from public.own_audience()),
  array['instagram:bayo.cooks:low_views', 'tiktok:bayocooks:fits', 'x:bayo_cooks:none', 'youtube:bayocookstv:none'],
  'own_audience() as Bayo shows every one of his platforms and only his');
select is(
  (select array[median_views::text, post_count::text, follower_count::text, (checked_at = now())::text]
     from public.own_audience() where platform = 'tiktok'),
  array['405', '5', '7394', 'true'], 'with the latest check''s figures');
select is(
  (select array[median_views::text, checked_at::text, recheck_open::text, recheck_available_at::text]
     from public.own_audience() where platform = 'youtube'),
  array[null, null, 'false', null], 'and nothing for a platform never checked or rechecked');
select is(
  (select count(*)::int from public.audience_recheck_requests), 2,
  'Bayo reads only his own requests');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae001"}';
select throws_ok($$ select * from public.own_audience() $$, '42501', null, 'a business has no own_audience()');
select is((select count(*)::int from public.audience_recheck_requests), 0, 'and reads no requests');
reset role;

-- The admin's recheck queue ------------------------------------------------------------
-- Chidi asks for a TikTok recheck now; an older open request from Bayo's
-- YouTube, a day old, is inserted by the owner so the order shows.

insert into public.audience_recheck_requests (user_id, platform, handle, status, created_at)
values ('00000000-0000-0000-0000-0000000ae002', 'youtube', 'bayocookstv', 'open', now() - interval '1 day');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae003"}';
select public.request_audience_recheck('tiktok');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae001"}';
select throws_ok($$ select * from public.list_audience_rechecks() $$,
  '42501', null, 'a business cannot see the recheck queue');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae002"}';
select throws_ok($$ select * from public.list_audience_rechecks() $$,
  '42501', null, 'nor can a creator');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae004"}';
select is(
  (select array_agg(display_name || ':' || platform::text || ':' || handle order by requested_at)
     from public.list_audience_rechecks()
    where user_id in ('00000000-0000-0000-0000-0000000ae002', '00000000-0000-0000-0000-0000000ae003')),
  array['Bayo Cooks:youtube:bayocookstv', 'Chidi Styles:tiktok:chidistyles'],
  'the queue holds only open requests, oldest first');
select is(
  (select array[follower_count::text, median_views::text, post_count::text, (checked_at = now())::text]
     from public.list_audience_rechecks() where user_id = '00000000-0000-0000-0000-0000000ae003'),
  array['7394', '400', '5', 'true'], 'with the latest check''s figures');
select is(
  (select (array_agg(user_id order by requested_at))[1] from public.list_audience_rechecks()
    where user_id in ('00000000-0000-0000-0000-0000000ae002', '00000000-0000-0000-0000-0000000ae003')),
  '00000000-0000-0000-0000-0000000ae002'::uuid, 'the oldest comes first in the order returned');
select is(
  (select count(*)::int from public.audience_recheck_requests), 6, 'an admin reads every request');
reset role;

-- The admin's list of verified platforms ----------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae001"}';
select throws_ok($$ select * from public.list_verified_platforms() $$,
  '42501', null, 'a business cannot list verified platforms');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae004"}';
select throws_ok($$ select * from public.list_verified_platforms(0) $$,
  '22023', null, 'a page size of 0 is refused');

create temporary table listed on commit drop as
  select l.ordinality as n, l.*
    from public.list_verified_platforms(200) with ordinality as l;

select ok(
  (select n from listed where user_id = '00000000-0000-0000-0000-0000000ae002' and platform = 'youtube')
  < (select n from listed where user_id = '00000000-0000-0000-0000-0000000ae002' and platform = 'tiktok'),
  'Bayo''s never-checked YouTube comes before his checked TikTok');
select ok(
  (select max(n) from listed where checked_at is null) < (select min(n) from listed where checked_at is not null),
  'every never-checked verified platform comes before every checked one');
select ok(
  not exists (
    select 1 from listed a join listed b on b.n = a.n + 1
     where a.checked_at > b.checked_at),
  'then the oldest check first');
select is(
  (select array[verified_follower_count::text, median_views::text] from listed
    where user_id = '00000000-0000-0000-0000-0000000ae002' and platform = 'tiktok'),
  array['7394', '405'], 'with the verified count and the median');
select is(
  (select count(*)::int from listed where user_id = '00000000-0000-0000-0000-0000000ae003'), 1,
  'a changed handle and a removed platform are no longer listed');
select ok(
  (select bool_and(total_count = (select count(*) from listed)) from listed),
  'total_count is the number of verified platforms');
reset role;

-- Verification review still works, with the same errors ---------------------------
-- It now locks the platform row before the request (20261204100200). Efe has
-- three submitted requests: TikTok to approve with views, Instagram to
-- reject, and YouTube whose platform he removes first.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ae005', 'aaaaaaaa-0000-0000-0000-0000000ae005', 'efe@example.com', 'influencer');
insert into public.influencer_profiles (user_id, display_name, state, city) values
  ('00000000-0000-0000-0000-0000000ae005', 'Efe Bakes', 'Edo', 'Benin City');
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000ae005', 'tiktok', 'efebakes', '5k_10k'),
  ('00000000-0000-0000-0000-0000000ae005', 'instagram', 'efe.bakes', '5k_10k'),
  ('00000000-0000-0000-0000-0000000ae005', 'youtube', 'efebakestv', '1k_5k');
insert into public.verification_requests (id, user_id, platform, handle, code, status, submitted_at, expires_at) values
  ('00000000-0000-0000-0000-0000000ae0f1', '00000000-0000-0000-0000-0000000ae005', 'tiktok', 'efebakes',
   'pitchype-AE0011', 'pending', now() - interval '1 hour', now() + interval '1 day'),
  ('00000000-0000-0000-0000-0000000ae0f2', '00000000-0000-0000-0000-0000000ae005', 'instagram', 'efe.bakes',
   'pitchype-AE0012', 'pending', now() - interval '1 hour', now() + interval '1 day'),
  ('00000000-0000-0000-0000-0000000ae0f3', '00000000-0000-0000-0000-0000000ae005', 'youtube', 'efebakestv',
   'pitchype-AE0013', 'pending', now() - interval '1 hour', now() + interval '1 day');

delete from public.influencer_platforms
 where user_id = '00000000-0000-0000-0000-0000000ae005' and platform = 'youtube';

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae001"}';
select throws_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-0000000ae0f1', true, 6000, '{300,300,300,300,300}') $$,
  '42501', null, 'a business still cannot review a verification');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ae004"}';
select throws_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-0000000ae0f1', true) $$,
  '22023', 'record the follower count you saw', 'approving still needs the follower count');
select throws_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-00000000ffff', true, 6000) $$,
  'P0002', 'this request is not waiting for review', 'an unknown request is not waiting for review');
select throws_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-0000000ae0f3', true, 6000) $$,
  'P0002', 'this request is not waiting for review', 'nor is one whose platform was removed');
select lives_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-0000000ae0f1', true, 6000, '{300,300,300,300,300}') $$,
  'an admin approves Efe''s TikTok with recent views');
select throws_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-0000000ae0f2', false) $$,
  '22023', 'write the reason the creator will see', 'rejecting needs a reason');
select throws_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-0000000ae0f2', false, reject_reason => '  a ') $$,
  '22023', 'write the reason the creator will see', 'and spaces do not make one long enough');
select lives_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-0000000ae0f2', false, reject_reason => '  We could not find that account.  ') $$,
  'and rejects his Instagram with a reason');
select throws_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-0000000ae0f1', true, 6000) $$,
  'P0002', 'this request is not waiting for review', 'a reviewed request is not waiting for review');
reset role;

select is(
  (select array_agg(platform::text || ':' || status::text || ':' || coalesce(follower_count_seen::text, '-') order by platform::text)
     from public.verification_requests where user_id = '00000000-0000-0000-0000-0000000ae005'),
  array['instagram:rejected:-', 'tiktok:verified:6000', 'youtube:expired:-'],
  'the approval, the rejection and the removed platform are recorded as before');
select is(
  (select array[handle, follower_count::text, median_views::text, state] from public.creator_audience
    where user_id = '00000000-0000-0000-0000-0000000ae005' and platform = 'tiktok'),
  array['efebakes', '6000', '300', 'fits'], 'and the approval wrote the audience check');

-- Grants --------------------------------------------------------------------------

select ok(
  not has_table_privilege('authenticated', 'public.audience_recheck_requests', 'insert')
  and not has_table_privilege('authenticated', 'public.audience_recheck_requests', 'update')
  and not has_table_privilege('authenticated', 'public.audience_recheck_requests', 'delete')
  and not has_table_privilege('anon', 'public.audience_recheck_requests', 'select'),
  'nobody writes requests directly, and signed-out callers read none');

select * from finish();
rollback;
