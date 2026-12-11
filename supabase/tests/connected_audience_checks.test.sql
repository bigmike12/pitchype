-- Proves the connected checks from 20261211100100: only the server records one,
-- only while the creator's connection exists and for their current, verified
-- handle; the row says it came from the connection; the creator is told about
-- a flag or an answered recheck although they are the actor; a connected read
-- with fewer than 5 posts never clears a low-views flag; and admin checks are
-- unchanged.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(35);

-- Setup, as the database owner ------------------------------------------------
-- Bayo, Chidi, Efe, Gbenga, Hauwa and Ike are creators with a connected
-- TikTok; Funke has a verified TikTok and no connection. Dayo is an admin. The
-- TikTok cut-off is 400 bps (4%).
--
-- Earlier checks are inserted with earlier times because now() is the same for
-- the whole test and the latest check is the one with the latest time.

insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000cc0' || n)::uuid,
       ('aaaaaaaa-0000-0000-0000-0000000cc0' || n)::uuid,
       name || '@example.com', role::public.user_role
  from (values
    ('02', 'bayo', 'influencer'),
    ('03', 'chidi', 'influencer'),
    ('04', 'dayo', 'admin'),
    ('05', 'efe', 'influencer'),
    ('06', 'funke', 'influencer'),
    ('07', 'gbenga', 'influencer'),
    ('08', 'hauwa', 'influencer'),
    ('09', 'ike', 'influencer')
  ) as u (n, name, role);

insert into public.influencer_profiles (user_id, display_name, state, city)
select ('00000000-0000-0000-0000-0000000cc0' || n)::uuid, name, 'Lagos', 'Yaba'
  from (values ('02', 'Bayo'), ('03', 'Chidi'), ('05', 'Efe'), ('06', 'Funke'), ('07', 'Gbenga'),
               ('08', 'Hauwa'), ('09', 'Ike'))
    as p (n, name);

insert into public.influencer_platforms (user_id, platform, handle, follower_range)
select ('00000000-0000-0000-0000-0000000cc0' || n)::uuid, 'tiktok', handle, '5k_10k'
  from (values ('02', 'bayocooks'), ('03', 'chidistyles'), ('05', 'efeeats'),
               ('06', 'funkefits'), ('07', 'gbengagames'), ('08', 'hauwahauls'), ('09', 'ikeinks'))
    as p (n, handle);

insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
select pl.user_id, pl.platform, pl.handle, 'pitchype-CC00' || right(pl.user_id::text, 2), 'verified',
       now() - interval '1 day', 7394, '00000000-0000-0000-0000-0000000cc004',
       now() - interval '1 day', now()
  from public.influencer_platforms pl
 where pl.user_id::text like '00000000-0000-0000-0000-0000000cc0%';

insert into public.social_connections
  (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc,
   access_expires_at, refresh_expires_at)
select pl.user_id, pl.platform, 'ext-' || pl.handle, pl.handle, 'v1:a', 'v1:r', now(), now()
  from public.influencer_platforms pl
 where pl.user_id::text like '00000000-0000-0000-0000-0000000cc0%'
   and pl.handle <> 'funkefits';

update public.audience_cutoffs set min_views_bps = 400 where platform = 'tiktok';

-- Chidi and Hauwa were flagged two hours ago; Efe fitted.
insert into public.audience_checks
  (user_id, platform, handle, follower_count, recent_views, median_views, checked_by, created_at)
values
  ('00000000-0000-0000-0000-0000000cc003', 'tiktok', 'chidistyles', 7394,
   '{250,300,200,280,260}', 260, '00000000-0000-0000-0000-0000000cc004', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000cc005', 'tiktok', 'efeeats', 7394,
   '{400,400,400,400,400}', 400, '00000000-0000-0000-0000-0000000cc004', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-0000000cc008', 'tiktok', 'hauwahauls', 7394,
   '{250,300,200,280,260}', 260, '00000000-0000-0000-0000-0000000cc004', now() - interval '2 hours');

create temporary view notices as
  select n.user_id, n.kind::text as kind, n.data
    from public.notifications n
   where n.kind::text like 'audience_%';

-- Grants ------------------------------------------------------------------------

select ok(
  has_function_privilege('service_role',
    'public.record_connected_audience_check(uuid, public.social_platform, text, integer, integer[])', 'execute')
  and not has_function_privilege('authenticated',
    'public.record_connected_audience_check(uuid, public.social_platform, text, integer, integer[])', 'execute')
  and not has_function_privilege('anon',
    'public.record_connected_audience_check(uuid, public.social_platform, text, integer, integer[])', 'execute'),
  'only the server may record a connected check');

select ok(
  (select bool_and(not has_function_privilege(r,
      'public.write_audience_check(uuid, public.social_platform, integer, integer[], uuid, text)', 'execute'))
     from unnest(array['anon', 'authenticated', 'service_role']) as r),
  'no role may call the writer, so no role can claim a source');

select is(
  to_regprocedure('public.write_audience_check(uuid, public.social_platform, integer, integer[], uuid)'),
  null, 'the five-argument writer is gone, so a five-argument call is not ambiguous');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000cc002"}';
select throws_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc002', 'tiktok', 'bayocooks', 90000, '{9000,9000,9000,9000,9000}') $$,
  '42501', null, 'a creator cannot record their own figures');

-- Recording, as the server --------------------------------------------------------

set local role service_role;
set local request.jwt.claims = '{}';

select throws_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc006', 'tiktok', 'funkefits', 7394, '{1,2,3,4,5}') $$,
  'P0001', 'no_connection', 'no check without a connection');
select throws_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc002', 'tiktok', 'someoneelse', 7394, '{1,2,3,4,5}') $$,
  'P0001', 'handle_changed', 'no check for another handle');
select throws_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc002', 'tiktok', null, 7394, '{1,2,3,4,5}') $$,
  'P0001', 'handle_changed', 'nor for no handle');
select throws_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc002', 'tiktok', 'bayocooks', 7394, '{1,2,3,4,5,6,7,8,9,10,11}') $$,
  '22023', null, 'the writer''s limits still apply');

-- Bayo's first check: a median of 260 on 7,394 is below 4%.
select lives_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc002', 'tiktok', 'BayoCooks', 7394, '{250,300,200,280,260}') $$,
  'the server records a check, whatever case TikTok sends the handle in');

reset role;
select results_eq(
  $$ select source, checked_by, handle, follower_count, median_views
       from public.audience_checks
      where user_id = '00000000-0000-0000-0000-0000000cc002' $$,
  $$ values ('connected', '00000000-0000-0000-0000-0000000cc002'::uuid, 'bayocooks', 7394, 260) $$,
  'the row says it came from the connection, with the creator as actor');
select results_eq(
  $$ select kind, data ->> 'median_views' from notices
      where user_id = '00000000-0000-0000-0000-0000000cc002' $$,
  $$ values ('audience_flagged', '260') $$,
  'the creator is told about the flag');

-- Chidi's flag clears.
set local role service_role;
select public.record_connected_audience_check(
  '00000000-0000-0000-0000-0000000cc003', 'tiktok', 'chidistyles', 7394, '{400,400,400,400,400}');
reset role;
select results_eq(
  $$ select kind, data ->> 'state' from notices
      where user_id = '00000000-0000-0000-0000-0000000cc003' $$,
  $$ values ('audience_cleared', 'fits') $$,
  'and when a flag clears');

-- Efe asks for a recheck, and her connected read answers it.
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000cc005"}';
select public.request_audience_recheck('tiktok');
set local role service_role;
set local request.jwt.claims = '{}';
select public.record_connected_audience_check(
  '00000000-0000-0000-0000-0000000cc005', 'tiktok', 'efeeats', 7394, '{500,500,500,500,500}');
reset role;
select results_eq(
  $$ select r.status, c.source
       from public.audience_recheck_requests r
       join public.audience_checks c on c.id = r.check_id
      where r.user_id = '00000000-0000-0000-0000-0000000cc005' $$,
  $$ values ('done', 'connected') $$,
  'a connected check answers an open recheck');
select results_eq(
  $$ select kind, data ->> 'state' from notices
      where user_id = '00000000-0000-0000-0000-0000000cc005' $$,
  $$ values ('audience_recheck_done', 'fits') $$,
  'with one notice');

-- Gbenga renamed his account; the new handle isn't verified yet.
update public.influencer_platforms set handle = 'gbengaplays'
 where user_id = '00000000-0000-0000-0000-0000000cc007';
set local role service_role;
select throws_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc007', 'tiktok', 'gbengaplays', 7394, '{1,2,3,4,5}') $$,
  'P0001', 'not_verified', 'a connection never stands in for verification');
select throws_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc007', 'tiktok', 'gbengagames', 7394, '{1,2,3,4,5}') $$,
  'P0001', 'handle_changed', 'and the old handle no longer matches the profile');

-- Disconnected while TikTok was answering.
select public.delete_social_connection('00000000-0000-0000-0000-0000000cc002', 'tiktok');
select throws_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc002', 'tiktok', 'bayocooks', 7394, '{1,2,3,4,5}') $$,
  'P0001', 'no_connection', 'nothing is written after a disconnect');
reset role;
select is(
  (select count(*)::int from public.audience_checks
    where user_id = '00000000-0000-0000-0000-0000000cc002'),
  1, 'the figures already read are kept');
select is(
  (select count(*)::int from public.audience_checks
    where user_id in ('00000000-0000-0000-0000-0000000cc006', '00000000-0000-0000-0000-0000000cc007')),
  0, 'and no refused call left a row');

-- Too few posts never clear a flag ------------------------------------------------
-- Otherwise a flagged creator could make videos private and update their
-- figures. Hauwa is flagged and has asked for a recheck.

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000cc008"}';
select public.request_audience_recheck('tiktok');
set local role service_role;
set local request.jwt.claims = '{}';
select throws_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc008', 'tiktok', 'hauwahauls', 7394, '{900,900,900,900}') $$,
  'P0001', 'too_few_to_clear', 'four posts cannot replace a low-views flag');
select throws_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc008', 'tiktok', 'hauwahauls', 7394, '{}') $$,
  'P0001', 'too_few_to_clear', 'nor can no posts at all');
reset role;
select results_eq(
  $$ select (select count(*)::int from public.audience_checks c where c.user_id = a.user_id), a.state
       from public.creator_audience a
      where a.user_id = '00000000-0000-0000-0000-0000000cc008' $$,
  $$ values (1, 'low_views') $$,
  'no check was written and the flag stands');
select results_eq(
  $$ select status, check_id from public.audience_recheck_requests
      where user_id = '00000000-0000-0000-0000-0000000cc008' $$,
  $$ values ('open', null::uuid) $$,
  'her recheck request stays open for an admin');
select is_empty(
  $$ select kind from notices where user_id = '00000000-0000-0000-0000-0000000cc008' $$,
  'and she is told nothing');

set local role service_role;
select lives_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc008', 'tiktok', 'hauwahauls', 7394, '{900,900,900,900,900}') $$,
  'five posts are enough to say');
reset role;
select results_eq(
  $$ select a.state, r.status
       from public.creator_audience a
       join public.audience_recheck_requests r on r.user_id = a.user_id
      where a.user_id = '00000000-0000-0000-0000-0000000cc008' $$,
  $$ values ('fits', 'done') $$,
  'and clear the flag and answer the request as before');
select results_eq(
  $$ select kind from notices where user_id = '00000000-0000-0000-0000-0000000cc008' $$,
  $$ values ('audience_cleared') $$,
  'with the clearing notice');

-- Without a flag, too few posts is an ordinary answer.
set local role service_role;
select lives_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc005', 'tiktok', 'efeeats', 7394, '{900,900,900,900}') $$,
  'a creator whose views fit can have too few posts');
select lives_ok(
  $$ select public.record_connected_audience_check(
       '00000000-0000-0000-0000-0000000cc009', 'tiktok', 'ikeinks', 7394, '{900,900,900,900}') $$,
  'so can a creator never checked');
reset role;

-- Admin checks are unchanged ------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000cc004"}';
select lives_ok(
  $$ select public.record_audience_check(
       '00000000-0000-0000-0000-0000000cc006', 'tiktok', 7394, '{250,300,200,280,260}') $$,
  'an admin still records a check without a connection');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000cc006"}';
select throws_ok(
  $$ select public.record_audience_check(
       '00000000-0000-0000-0000-0000000cc006', 'tiktok', 90000, '{9000,9000,9000,9000,9000}') $$,
  '42501', null, 'and still nobody else through that function');
reset role;
select results_eq(
  $$ select source, checked_by from public.audience_checks
      where user_id = '00000000-0000-0000-0000-0000000cc006' $$,
  $$ values ('admin', '00000000-0000-0000-0000-0000000cc004'::uuid) $$,
  'recorded as the admin''s');
select results_eq(
  $$ select kind from notices where user_id = '00000000-0000-0000-0000-0000000cc006' $$,
  $$ values ('audience_flagged') $$,
  'with the same notice as before');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000cc004"}';
select lives_ok(
  $$ select public.record_audience_check(
       '00000000-0000-0000-0000-0000000cc006', 'tiktok', 7394, '{900,900,900}') $$,
  'an admin who sees too few posts can still say so about a flagged creator');
reset role;

select throws_ok(
  $$ insert into public.audience_checks
       (user_id, platform, handle, follower_count, recent_views, median_views, source, checked_by)
     values ('00000000-0000-0000-0000-0000000cc006', 'tiktok', 'funkefits', 1, '{}', null,
             'scraped', '00000000-0000-0000-0000-0000000cc004') $$,
  '23514', null, 'there is no third source');

select * from finish();
rollback;
