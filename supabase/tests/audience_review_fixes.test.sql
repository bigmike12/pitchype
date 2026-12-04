-- Proves the fixes from 20261204100500: the creator's own figures give the
-- verified count everyone else sees; a clearing notice carries the state
-- after, and a notice caused by a cut-off change says so; the admin's
-- verified-platforms list gives the check's own follower count; and a recheck
-- request made under a verification that has since ended neither shows as
-- open nor blocks a new request.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(31);

-- Setup, as the database owner ------------------------------------------------
-- Bayo and Chidi are creators, Dayo is an admin. Bayo's TikTok and Instagram
-- were verified 3 days ago at 7,394 followers, his YouTube 10 days ago at
-- 2,000. Chidi's TikTok was verified 3 days ago at 7,394. The cut-off is
-- 400 bps (4%) on TikTok and Instagram.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000af002', 'aaaaaaaa-0000-0000-0000-0000000af002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000af003', 'aaaaaaaa-0000-0000-0000-0000000af003', 'chidi@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000af004', 'aaaaaaaa-0000-0000-0000-0000000af004', 'dayo@example.com', 'admin');

insert into public.influencer_profiles (user_id, display_name, state, city) values
  ('00000000-0000-0000-0000-0000000af002', 'Bayo Cooks', 'Oyo', 'Ibadan'),
  ('00000000-0000-0000-0000-0000000af003', 'Chidi Styles', 'Lagos', 'Yaba');

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000af002', 'tiktok', 'bayocooks', '5k_10k'),
  ('00000000-0000-0000-0000-0000000af002', 'instagram', 'bayo.cooks', '5k_10k'),
  ('00000000-0000-0000-0000-0000000af002', 'youtube', 'bayocookstv', '1k_5k'),
  ('00000000-0000-0000-0000-0000000af003', 'tiktok', 'chidistyles', '5k_10k');

insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
select u, p::public.social_platform, h, c, 'verified', now() - d, f,
       '00000000-0000-0000-0000-0000000af004', now() - d, now()
  from (values
    ('00000000-0000-0000-0000-0000000af002'::uuid, 'tiktok', 'bayocooks', 'pitchype-AF0001', 7394, interval '3 days'),
    ('00000000-0000-0000-0000-0000000af002'::uuid, 'instagram', 'bayo.cooks', 'pitchype-AF0002', 7394, interval '3 days'),
    ('00000000-0000-0000-0000-0000000af002'::uuid, 'youtube', 'bayocookstv', 'pitchype-AF0003', 2000, interval '10 days'),
    ('00000000-0000-0000-0000-0000000af003'::uuid, 'tiktok', 'chidistyles', 'pitchype-AF0004', 7394, interval '3 days')
  ) as t (u, p, h, c, f, d);

update public.audience_cutoffs set min_views_bps = 400 where platform in ('tiktok', 'instagram');

-- Bayo's TikTok was checked 2 hours ago at 5,200 followers and a median of
-- 200 (3.8%): flagged. His Instagram was checked 4 days ago, before he was
-- verified again at 7,394, at 9,000 followers and a median of 300 (3.3%):
-- flagged. His YouTube was checked 9 days ago, and he asked for a recheck
-- 8 days ago.
insert into public.audience_checks
  (user_id, platform, handle, follower_count, recent_views, median_views, checked_by, created_at)
values
  ('00000000-0000-0000-0000-0000000af002', 'tiktok', 'bayocooks', 5200, '{200,200,200,200,200}', 200,
   '00000000-0000-0000-0000-0000000af004', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000af002', 'instagram', 'bayo.cooks', 9000, '{300,300,300,300,300}', 300,
   '00000000-0000-0000-0000-0000000af004', now() - interval '4 days'),
  ('00000000-0000-0000-0000-0000000af002', 'youtube', 'bayocookstv', 2000, '{400,400,400,400,400}', 400,
   '00000000-0000-0000-0000-0000000af004', now() - interval '9 days');

insert into public.audience_recheck_requests (user_id, platform, handle, status, created_at)
values ('00000000-0000-0000-0000-0000000af002', 'youtube', 'bayocookstv', 'open', now() - interval '8 days');

create temporary view bayo_notices as
  select n.kind::text as kind, n.data from public.notifications n
   where n.user_id = '00000000-0000-0000-0000-0000000af002' and n.kind::text like 'audience_%';

create temporary view chidi_notices as
  select n.kind::text as kind, n.data from public.notifications n
   where n.user_id = '00000000-0000-0000-0000-0000000af003' and n.kind::text like 'audience_%';

grant select on bayo_notices, chidi_notices to authenticated;

-- Finding 1: the creator sees the verified count everyone else sees ---------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af002"}';
select is(
  (select array[verified_follower_count::text, (verified_at = now() - interval '2 hours')::text]
     from public.own_audience() where platform = 'tiktok'),
  array['5200', 'true'], 'after a check newer than the verification, Bayo sees the check''s count and date');
select is(
  (select array[verified_follower_count::text, (verified_at = now() - interval '3 days')::text, follower_count::text]
     from public.own_audience() where platform = 'instagram'),
  array['7394', 'true', '9000'], 'after a newer verification, its count, beside the older check''s own');
reset role;

-- Finding 5: the admin list gives the check's own follower count -------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af004"}';
select is(
  (select array[verified_follower_count::text, audience_follower_count::text, median_views::text]
     from public.list_verified_platforms(200)
    where user_id = '00000000-0000-0000-0000-0000000af002' and platform = 'instagram'),
  array['7394', '9000', '300'], 'the effective count, and the check''s own count beside its median');
select is(
  (select audience_follower_count from public.list_verified_platforms(200)
    where user_id = '00000000-0000-0000-0000-0000000af003' and platform = 'tiktok'),
  null::integer, 'and no check count for a platform never checked');
reset role;

-- Finding 2: a clearing notice says why ------------------------------------------

-- A check with too few posts clears Bayo's TikTok flag.
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af004"}';
select public.record_audience_check('00000000-0000-0000-0000-0000000af002', 'tiktok', 5200, '{500,500,500}');
reset role;

select is(
  (select array_agg(kind || ':' || (data ->> 'state') || ':' || coalesce(data ->> 'reason', '-'))
     from bayo_notices where data ->> 'platform' = 'tiktok'),
  array['audience_cleared:not_enough_posts:-'],
  'a check with too few posts clears the flag with the state after, not "fits"');

-- A recheck answered by a clearing check: one clearing notice, no "recheck done".
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af002"}';
select lives_ok($$ select public.request_audience_recheck('instagram') $$, 'Bayo asks for an Instagram recheck');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af004"}';
select public.record_audience_check('00000000-0000-0000-0000-0000000af002', 'instagram', 7394, '{400,400,400,400,400}');
reset role;

select is(
  (select array[count(*) filter (where kind = 'audience_cleared'),
                count(*) filter (where kind = 'audience_recheck_done'),
                count(*)]::int[]
     from bayo_notices where data ->> 'platform' = 'instagram'),
  array[1, 0, 1], 'a recheck answered by a clearing check sends exactly one clearing notice');
select is(
  (select array[data ->> 'state', coalesce(data ->> 'reason', '-')] from bayo_notices
    where kind = 'audience_cleared' and data ->> 'platform' = 'instagram'),
  array['fits', '-'], 'which says the views fit, with no cut-off reason');
select is(
  (select status from public.audience_recheck_requests
    where user_id = '00000000-0000-0000-0000-0000000af002' and platform = 'instagram'),
  'done', 'and the request is answered');

-- A check that flags carries no cut-off reason. Chidi's TikTok: 260 on 7,394.
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af004"}';
select public.record_audience_check('00000000-0000-0000-0000-0000000af003', 'tiktok', 7394, '{250,300,200,280,260}');
reset role;

select is(
  (select array_agg(kind || ':' || (data ? 'reason')::text) from chidi_notices),
  array['audience_flagged:false'], 'a flag from a check has no cut-off reason');

-- Clearing the cut-off clears Chidi, saying the cut-off did it.
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af004"}';
select public.set_audience_cutoff('tiktok', null);
reset role;

select is(
  (select array[data ->> 'platform', data ->> 'state', data ->> 'reason'] from chidi_notices
    where kind = 'audience_cleared'),
  array['tiktok', 'fits', 'cutoff'], 'clearing the cut-off sends a clearing notice with reason cutoff');
select is(
  (select count(*)::int from bayo_notices where data ->> 'platform' = 'tiktok'), 1,
  'Bayo, with too few posts, is told nothing more');

-- Setting it again flags Chidi, saying the cut-off did it.
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af004"}';
select public.set_audience_cutoff('tiktok', 400);
reset role;

select is(
  (select array[data ->> 'reason', data ->> 'median_views', data ->> 'follower_count'] from chidi_notices
    where kind = 'audience_flagged' and data ? 'reason'),
  array['cutoff', '260', '7394'], 'a flag from a cut-off change has reason cutoff and the figures');
select is((select count(*)::int from chidi_notices), 3, 'Chidi is told once per change');

-- Finding 6: a request made under a verification that has ended --------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af002"}';
select is(
  (select recheck_open from public.own_audience() where platform = 'youtube'), true,
  'Bayo''s YouTube recheck is open');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af004"}';
select is(
  (select count(*)::int from public.list_audience_rechecks()
    where user_id = '00000000-0000-0000-0000-0000000af002' and platform = 'youtube'), 1,
  'and in the admin''s queue');
reset role;

-- Chidi verifies the same YouTube handle, which revokes Bayo's verification.
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000af003', 'youtube', 'bayocookstv', '1k_5k');
insert into public.verification_requests (id, user_id, platform, handle, code, status, submitted_at, expires_at) values
  ('00000000-0000-0000-0000-0000000af0f1', '00000000-0000-0000-0000-0000000af003', 'youtube', 'bayocookstv',
   'pitchype-AF0011', 'pending', now() - interval '1 hour', now() + interval '1 day');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af004"}';
select lives_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-0000000af0f1', true, 2100) $$,
  'an admin verifies the handle for Chidi');
select is(
  (select count(*)::int from public.list_audience_rechecks()
    where user_id = '00000000-0000-0000-0000-0000000af002'), 0,
  'Bayo''s request leaves the queue, so nobody is asked to answer what can''t be saved');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af002"}';
select is(
  (select array[state, recheck_open::text] from public.own_audience() where platform = 'youtube'),
  array['none', 'false'], 'Bayo sees no figures and nothing open');
reset role;

-- Bayo verifies it again (no views typed), which revokes Chidi's.
insert into public.verification_requests (id, user_id, platform, handle, code, status, submitted_at, expires_at) values
  ('00000000-0000-0000-0000-0000000af0f2', '00000000-0000-0000-0000-0000000af002', 'youtube', 'bayocookstv',
   'pitchype-AF0012', 'pending', now() - interval '1 hour', now() + interval '1 day');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af004"}';
select lives_ok(
  $$ select public.review_handle_verification('00000000-0000-0000-0000-0000000af0f2', true, 2050) $$,
  'an admin verifies it for Bayo again');
select is(
  (select count(*)::int from public.list_audience_rechecks()
    where user_id = '00000000-0000-0000-0000-0000000af002'), 0,
  'the old request stays out of the queue');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af002"}';
select is(
  (select array[state, recheck_open::text, verified_follower_count::text] from public.own_audience()
    where platform = 'youtube'),
  array['fits', 'false', '2050'], 'Bayo sees his figures again, the new count, and nothing open');
select is(
  (select status from public.audience_recheck_requests
    where user_id = '00000000-0000-0000-0000-0000000af002' and platform = 'youtube'),
  'open', 'the stale request is still open in the table until he asks again');

-- Asking again closes the stale request and opens a new one.
select lives_ok($$ select public.request_audience_recheck('youtube') $$,
  'Bayo can ask for a recheck again: the stale request doesn''t block it');
select is(
  (select recheck_open from public.own_audience() where platform = 'youtube'), true,
  'and he sees the new one open');
reset role;

select is(
  (select array_agg(status || ':' || (finished_at is not null)::text order by created_at)
     from public.audience_recheck_requests
    where user_id = '00000000-0000-0000-0000-0000000af002' and platform = 'youtube'),
  array['closed:true', 'open:false'], 'the stale request is closed and the new one is open');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af004"}';
select is(
  (select array_agg(platform::text || ':' || (requested_at = now())::text) from public.list_audience_rechecks()
    where user_id = '00000000-0000-0000-0000-0000000af002'),
  array['youtube:true'], 'only the new request is in the queue');
reset role;

-- A stale request that blocks nothing still counts toward the 7 days.
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000af003', 'instagram', 'chidi.styles', '5k_10k');
insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000af003', 'instagram', 'chidi.styles', 'pitchype-AF0021', 'verified',
   now() - interval '5 days', 7394, '00000000-0000-0000-0000-0000000af004', now() - interval '1 hour', now());
insert into public.audience_checks
  (user_id, platform, handle, follower_count, recent_views, median_views, checked_by, created_at)
values
  ('00000000-0000-0000-0000-0000000af003', 'instagram', 'chidi.styles', 7394, '{400,400,400,400,400}', 400,
   '00000000-0000-0000-0000-0000000af004', now() - interval '30 minutes');
-- Asked 2 days ago, under a verification that has since been replaced.
insert into public.audience_recheck_requests (user_id, platform, handle, status, created_at)
values ('00000000-0000-0000-0000-0000000af003', 'instagram', 'chidi.styles', 'open', now() - interval '2 days');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000af003"}';
select is(
  (select recheck_open from public.own_audience() where platform = 'instagram'), false,
  'a request older than the verification is not open');
select throws_ok($$ select public.request_audience_recheck('instagram') $$,
  'P0001', 'recheck_too_soon', 'but it still counts toward one request a week');
reset role;

-- Grants --------------------------------------------------------------------------

select ok(
  not has_function_privilege('authenticated',
    'public.audience_recheck_live(uuid, public.social_platform, text, timestamptz)', 'execute')
  and not has_function_privilege('anon',
    'public.audience_recheck_live(uuid, public.social_platform, text, timestamptz)', 'execute'),
  'the staleness helper is internal');
select ok(
  has_function_privilege('authenticated', 'public.own_audience()', 'execute')
  and not has_function_privilege('anon', 'public.own_audience()', 'execute')
  and has_function_privilege('authenticated', 'public.list_verified_platforms(integer, integer)', 'execute')
  and not has_function_privilege('anon', 'public.list_verified_platforms(integer, integer)', 'execute'),
  'the recreated reads keep their grants');

select * from finish();
rollback;
