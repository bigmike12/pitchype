-- Proves verifying a handle by connecting its account (20261212100100): a
-- connection whose handle matches the profile's verifies that handle, in the
-- same record an admin approval writes, and in the same call, so a refused
-- connection never leaves a verification behind; one verified account per
-- handle still holds; and no role can verify on its own.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(38);

-- Setup, as the database owner ------------------------------------------------
-- Ada, Bola, Chidi and Dayo each have a TikTok handle that nobody has verified;
-- Chidi also has a pending bio-code request for it. Efe verified her TikTok
-- handle by bio code earlier. Femi and Gbenga both have the handle "sharedtag"
-- on TikTok, which Femi's earlier bio-code verification holds. Hauwa has
-- TikTok with no verification and a YouTube channel. Zainab is an admin.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cc001', 'aaaaaaaa-0000-0000-0000-0000000cc001', 'ada.cv@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc002', 'aaaaaaaa-0000-0000-0000-0000000cc002', 'bola.cv@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc003', 'aaaaaaaa-0000-0000-0000-0000000cc003', 'chidi.cv@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc004', 'aaaaaaaa-0000-0000-0000-0000000cc004', 'dayo.cv@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc005', 'aaaaaaaa-0000-0000-0000-0000000cc005', 'efe.cv@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc006', 'aaaaaaaa-0000-0000-0000-0000000cc006', 'femi.cv@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc007', 'aaaaaaaa-0000-0000-0000-0000000cc007', 'gbenga.cv@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc008', 'aaaaaaaa-0000-0000-0000-0000000cc008', 'hauwa.cv@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc009', 'aaaaaaaa-0000-0000-0000-0000000cc009', 'zainab.cv@example.com', 'admin');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published)
select ('00000000-0000-0000-0000-0000000cc00' || n)::uuid, name, 'Lagos', 'Yaba', '{fashion}', true
  from (values
    ('1', 'Ada Connect'), ('2', 'Bola Connect'), ('3', 'Chidi Connect'), ('4', 'Dayo Connect'),
    ('5', 'Efe Connect'), ('6', 'Femi Connect'), ('7', 'Gbenga Connect'), ('8', 'Hauwa Connect')
  ) as p (n, name);

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000cc001', 'tiktok', 'adaconnect', '1k_5k'),
  ('00000000-0000-0000-0000-0000000cc002', 'tiktok', 'bolaconnect', '1k_5k'),
  ('00000000-0000-0000-0000-0000000cc003', 'tiktok', 'chidiconnect', '1k_5k'),
  ('00000000-0000-0000-0000-0000000cc004', 'tiktok', 'dayoconnect', '1k_5k'),
  ('00000000-0000-0000-0000-0000000cc005', 'tiktok', 'efeconnect', '1k_5k'),
  ('00000000-0000-0000-0000-0000000cc006', 'tiktok', 'sharedtag', '1k_5k'),
  ('00000000-0000-0000-0000-0000000cc007', 'tiktok', 'sharedtag', '1k_5k'),
  ('00000000-0000-0000-0000-0000000cc008', 'tiktok', 'hauwaconnect', '1k_5k'),
  ('00000000-0000-0000-0000-0000000cc008', 'youtube', 'hauwaconnect', '1k_5k');

-- Efe and Femi were verified by an admin, by bio code.
insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000cc005', 'tiktok', 'efeconnect', 'pitchype-CV0001', 'verified',
   now() - interval '3 days', 4000, '00000000-0000-0000-0000-0000000cc009', now() - interval '2 days', now()),
  ('00000000-0000-0000-0000-0000000cc006', 'tiktok', 'sharedtag', 'pitchype-CV0002', 'verified',
   now() - interval '3 days', 3000, '00000000-0000-0000-0000-0000000cc009', now() - interval '2 days', now());

-- Chidi has asked to be verified by bio code and is waiting for an admin.
insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000cc003', 'tiktok', 'chidiconnect', 'pitchype-CV0003', 'pending',
   now() - interval '1 hour', now() + interval '1 day');

-- Grants ------------------------------------------------------------------------

select ok(
  has_function_privilege('service_role',
    'public.save_social_connection(uuid, public.social_platform, text, text, text[], text, text, timestamptz, timestamptz, integer)',
    'execute')
  and not has_function_privilege('authenticated',
    'public.save_social_connection(uuid, public.social_platform, text, text, text[], text, text, timestamptz, timestamptz, integer)',
    'execute')
  and not has_function_privilege('anon',
    'public.save_social_connection(uuid, public.social_platform, text, text, text[], text, text, timestamptz, timestamptz, integer)',
    'execute'),
  'only the server may save a connection');

select is(
  (select count(*)::int from pg_proc
    where pronamespace = 'public'::regnamespace and proname = 'save_social_connection'),
  1, 'and there is one version of it: the old one is gone');

select ok(
  (select bool_and(not has_function_privilege(r, 'public.verify_by_connection(uuid, public.social_platform, text, integer)', 'execute'))
     from unnest(array['public', 'anon', 'authenticated', 'service_role']) as r),
  'no role may verify by connection directly, not even the server');

select ok(
  (select prosecdef and proconfig = array['search_path=""']
     from pg_proc where oid = 'public.verify_by_connection(uuid, public.social_platform, text, integer)'::regprocedure),
  'verify_by_connection is security definer with an empty search path');

-- Connecting verifies --------------------------------------------------------------

set local role service_role;

select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc001', 'tiktok', 'ext-ada', 'AdaConnect',
       array['user.info.basic', 'user.info.profile'], 'v1:a', 'v1:r', now(), now(), 1234) $$,
  'Ada connects her own account with a follower count');

reset role;
select results_eq(
  $$ select status::text, source, handle, follower_count_seen, reviewed_by, reviewed_at is not null,
            submitted_at is not null, code ~ '^pitchype-[0-9A-Z]{6}$'
       from public.verification_requests
      where user_id = '00000000-0000-0000-0000-0000000cc001' and platform = 'tiktok' $$,
  $$ values ('verified', 'connected', 'adaconnect', 1234, null::uuid, true, true, true) $$,
  'which writes one verified record, from the connection, with the count TikTok gave');
select is(
  (select count(*)::int from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000cc001'),
  1, 'and the connection is saved with it');

set local role service_role;
select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc001', 'tiktok', 'ext-ada', 'adaconnect',
       array['user.info.basic', 'user.info.profile'], 'v1:a2', 'v1:r2', now(), now(), 2000) $$,
  'Ada connects again');
reset role;
select results_eq(
  $$ select count(*)::int, min(follower_count_seen) from public.verification_requests
      where user_id = '00000000-0000-0000-0000-0000000cc001' and platform = 'tiktok' $$,
  $$ values (1, 1234) $$,
  'which writes no second record and keeps the first count');

select is(
  (select count(*)::int from public.notifications
    where user_id = '00000000-0000-0000-0000-0000000cc001' and kind::text = 'verification_approved'),
  0, 'and sends no "approved" notice: nobody reviewed anything');

-- Already verified by bio code -------------------------------------------------------

set local role service_role;
select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc005', 'tiktok', 'ext-efe', 'efeconnect',
       array['user.info.basic', 'user.info.profile'], 'v1:a', 'v1:r', now(), now(), 9999) $$,
  'Efe, already verified by bio code, connects');
reset role;
select results_eq(
  $$ select status::text, source, follower_count_seen, reviewed_by,
            count(*) over ()::int
       from public.verification_requests
      where user_id = '00000000-0000-0000-0000-0000000cc005' and platform = 'tiktok' $$,
  $$ values ('verified', 'bio_code', 4000, '00000000-0000-0000-0000-0000000cc009'::uuid, 1) $$,
  'and her admin verification is left as it was');

-- A pending bio-code request -----------------------------------------------------------

set local role service_role;
select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc003', 'tiktok', 'ext-chidi', 'chidiconnect',
       array['user.info.basic', 'user.info.profile'], 'v1:a', 'v1:r', now(), now(), 800) $$,
  'Chidi connects while a bio-code request waits for an admin');
reset role;
select results_eq(
  $$ select status::text, source from public.verification_requests
      where user_id = '00000000-0000-0000-0000-0000000cc003' and platform = 'tiktok'
      order by source $$,
  $$ values ('expired', 'bio_code'), ('verified', 'connected') $$,
  'which ends that request and verifies the handle');

-- Someone else already holds the handle -----------------------------------------------

set local role service_role;
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc007', 'tiktok', 'ext-gbenga', 'sharedtag',
       array['user.info.basic', 'user.info.profile'], 'v1:a', 'v1:r', now(), now(), 500) $$,
  'P0001', 'handle_verified_elsewhere',
  'a handle another creator has verified is refused');
reset role;
select results_eq(
  $$ select
       (select count(*)::int from public.social_connections where user_id = '00000000-0000-0000-0000-0000000cc007'),
       (select count(*)::int from public.verification_requests where user_id = '00000000-0000-0000-0000-0000000cc007'),
       (select user_id from public.verification_requests where platform = 'tiktok' and handle = 'sharedtag' and status = 'verified') $$,
  $$ values (0, 0, '00000000-0000-0000-0000-0000000cc006'::uuid) $$,
  'and nothing is saved or verified, and the first creator keeps the badge');

-- A handle that doesn't match -----------------------------------------------------------

set local role service_role;
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc002', 'tiktok', 'ext-bola', 'someoneelse',
       array['user.info.basic', 'user.info.profile'], 'v1:a', 'v1:r', now(), now(), 700) $$,
  'P0001', 'handle_mismatch', 'an account with another handle is refused');
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc002', 'tiktok', 'ext-bola', null,
       array['user.info.basic', 'user.info.profile'], 'v1:a', 'v1:r', now(), now(), 700) $$,
  'P0001', 'handle_mismatch', 'so is an account with no handle');
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc002', 'instagram', 'ext-bola', 'bolaconnect',
       array['user.info.basic'], 'v1:a', 'v1:r', now(), now(), 700) $$,
  'P0001', 'handle_mismatch', 'and so is a platform that isn''t on the profile');
reset role;
select results_eq(
  $$ select (select count(*)::int from public.social_connections where user_id = '00000000-0000-0000-0000-0000000cc002'),
            (select count(*)::int from public.verification_requests where user_id = '00000000-0000-0000-0000-0000000cc002') $$,
  $$ values (0, 0) $$,
  'with nothing saved or verified');

-- No follower count ------------------------------------------------------------------------

set local role service_role;
select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc004', 'tiktok', 'ext-dayo', 'dayoconnect',
       array['user.info.basic', 'user.info.profile'], 'v1:a', 'v1:r', now(), now(), null) $$,
  'an account that shares no follower count still connects');
reset role;
select results_eq(
  $$ select (select count(*)::int from public.social_connections where user_id = '00000000-0000-0000-0000-0000000cc004'),
            (select count(*)::int from public.verification_requests where user_id = '00000000-0000-0000-0000-0000000cc004') $$,
  $$ values (1, 0) $$,
  'but nothing is verified: a verification needs the count');

-- An account held by another creator: no verification is left behind ------------------------

set local role service_role;
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc002', 'tiktok', 'ext-ada', 'bolaconnect',
       array['user.info.basic', 'user.info.profile'], 'v1:a', 'v1:r', now(), now(), 700) $$,
  'P0001', 'account_connected_elsewhere', 'an account another creator holds is still refused');
reset role;
select is(
  (select count(*)::int from public.verification_requests where user_id = '00000000-0000-0000-0000-0000000cc002'),
  0, 'and verifies nothing');

-- Another platform ------------------------------------------------------------------------------

set local role service_role;
select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000cc008', 'youtube', 'UC-hauwa', 'HauwaConnect',
       array['https://www.googleapis.com/auth/youtube.readonly'], 'v1:a', 'v1:r', now(), now(), 5200) $$,
  'a YouTube channel connects the same way');
reset role;
select results_eq(
  $$ select platform::text, status::text, source, follower_count_seen from public.verification_requests
      where user_id = '00000000-0000-0000-0000-0000000cc008' $$,
  $$ values ('youtube', 'verified', 'connected', 5200) $$,
  'and verifies the YouTube handle only, not her TikTok');

-- A connected verification counts like an admin's ----------------------------------------------

select results_eq(
  $$ select verified, verified_follower_count, effective_range::text
       from public.creator_platform_status
      where user_id = '00000000-0000-0000-0000-0000000cc001' and platform = 'tiktok' $$,
  $$ values (true, 1234, '1k_5k') $$,
  'the directory''s per-platform status shows it as verified, with the count');

create temporary table listed as
  select slug, platforms from public.search_creators(page_size => 50, sort => 'verified')
   where slug in (select slug from public.influencer_profiles
                   where user_id in ('00000000-0000-0000-0000-0000000cc001', '00000000-0000-0000-0000-0000000cc002'));
select is(
  (select array_agg(l.slug order by l.slug) from listed l
    where (select bool_or((p ->> 'verified')::boolean) from jsonb_array_elements(l.platforms) p)),
  (select array_agg(slug) from public.influencer_profiles where user_id = '00000000-0000-0000-0000-0000000cc001'),
  'the directory marks Ada''s TikTok verified and Bola''s not');

select is(
  (select slug from public.search_creators(page_size => 50, sort => 'verified')
    where slug in (select slug from public.influencer_profiles
                    where user_id in ('00000000-0000-0000-0000-0000000cc001', '00000000-0000-0000-0000-0000000cc002'))
    limit 1),
  (select slug from public.influencer_profiles where user_id = '00000000-0000-0000-0000-0000000cc001'),
  'and sorting by verified puts Ada first');

-- The record's own rules -----------------------------------------------------------------------

select throws_ok(
  $$ insert into public.verification_requests
       (user_id, platform, handle, code, status, follower_count_seen, reviewed_at, expires_at)
     values ('00000000-0000-0000-0000-0000000cc002', 'tiktok', 'bolaconnect', 'pitchype-CV0004', 'verified',
             10, now(), now()) $$,
  '23514', null, 'a bio-code verification still needs the admin who made it');
select lives_ok(
  $$ insert into public.verification_requests
       (user_id, platform, handle, code, status, source, follower_count_seen, reviewed_at, expires_at)
     values ('00000000-0000-0000-0000-0000000cc002', 'tiktok', 'bolaconnect', 'pitchype-CV0004', 'verified',
             'connected', 10, now(), now()) $$,
  'a connected one needs none');
select throws_ok(
  $$ insert into public.verification_requests
       (user_id, platform, handle, code, status, source, follower_count_seen, reviewed_at, expires_at)
     values ('00000000-0000-0000-0000-0000000cc007', 'tiktok', 'bolaconnect', 'pitchype-CV0005', 'verified',
             'connected', 10, now(), now()) $$,
  '23505', null, 'and one verified account per handle still holds');
select throws_ok(
  $$ insert into public.verification_requests
       (user_id, platform, handle, code, source, expires_at)
     values ('00000000-0000-0000-0000-0000000cc007', 'tiktok', 'gbengaconnect', 'pitchype-CV0006', 'magic', now()) $$,
  '23514', null, 'the source is one of the two we know');
select throws_ok(
  $$ insert into public.verification_requests
       (user_id, platform, handle, code, status, source, reviewed_at, expires_at)
     values ('00000000-0000-0000-0000-0000000cc007', 'tiktok', 'gbengaconnect', 'pitchype-CV0007', 'verified',
             'connected', now(), now()) $$,
  '23514', null, 'a connected verification still needs a follower count');

-- Nobody calls it directly ----------------------------------------------------------------------

set local role service_role;
select throws_ok(
  $$ select public.verify_by_connection('00000000-0000-0000-0000-0000000cc007', 'tiktok', 'gbengaconnect', 100) $$,
  '42501', null, 'the server cannot call verify_by_connection');
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000cc007"}';
select throws_ok(
  $$ select public.verify_by_connection('00000000-0000-0000-0000-0000000cc007', 'tiktok', 'gbengaconnect', 100) $$,
  '42501', null, 'a creator cannot verify themselves');
set local role anon;
set local request.jwt.claims = '{}';
select throws_ok(
  $$ select public.verify_by_connection('00000000-0000-0000-0000-0000000cc007', 'tiktok', 'gbengaconnect', 100) $$,
  '42501', null, 'nor can a visitor');
reset role;

-- The refused attempts above left nothing behind --------------------------------------------------

select is(
  (select count(*)::int from public.verification_requests
    where user_id = '00000000-0000-0000-0000-0000000cc007'),
  0, 'none of those attempts left a record behind');

select * from finish();
rollback;
