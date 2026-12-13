-- Proves the connected social accounts from 20261211100000_social_connections:
-- that only the server can read the sealed tokens or change a connection, that
-- the creator is told once when it stops working (20261211100400), that
-- a connection is saved only for the creator's own handle (which it verifies,
-- 20261212100100; that is proved in social_connect_verification), and that
-- one account is held by one creator.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(43);

-- Setup, as the database owner ------------------------------------------------
-- Bayo and Chidi are creators with a verified TikTok (bayocooks, chidistyles);
-- Bayo's Instagram is verified too. Efe's TikTok, efeeats, is not verified:
-- her own verification of it was revoked, Chidi holds a verified TikTok one for
-- that handle, and hers is verified only on Instagram. An old handle of hers,
-- efeold, is still verified. Dayo is an admin.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000c0002', 'aaaaaaaa-0000-0000-0000-0000000c0002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000c0003', 'aaaaaaaa-0000-0000-0000-0000000c0003', 'chidi@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000c0004', 'aaaaaaaa-0000-0000-0000-0000000c0004', 'dayo@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000c0005', 'aaaaaaaa-0000-0000-0000-0000000c0005', 'efe@example.com', 'influencer');

insert into public.influencer_profiles (user_id, display_name, state, city) values
  ('00000000-0000-0000-0000-0000000c0002', 'Bayo Cooks', 'Oyo', 'Ibadan'),
  ('00000000-0000-0000-0000-0000000c0003', 'Chidi Styles', 'Lagos', 'Yaba'),
  ('00000000-0000-0000-0000-0000000c0005', 'Efe Eats', 'Edo', 'Benin');

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000c0002', 'tiktok', 'bayocooks', '5k_10k'),
  ('00000000-0000-0000-0000-0000000c0002', 'instagram', 'bayocooks', '5k_10k'),
  ('00000000-0000-0000-0000-0000000c0002', 'x', 'bayocooks', '5k_10k'),
  ('00000000-0000-0000-0000-0000000c0003', 'tiktok', 'chidistyles', '1k_5k'),
  ('00000000-0000-0000-0000-0000000c0005', 'tiktok', 'efeeats', '1k_5k');

insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
select u, p::public.social_platform, h, c, s::public.verification_status, now() - interval '1 day', 5000,
       '00000000-0000-0000-0000-0000000c0004', now() - interval '1 day', now()
  from (values
    ('00000000-0000-0000-0000-0000000c0002'::uuid, 'tiktok', 'bayocooks', 'pitchype-SC0001', 'verified'),
    ('00000000-0000-0000-0000-0000000c0002'::uuid, 'instagram', 'bayocooks', 'pitchype-SC0002', 'verified'),
    ('00000000-0000-0000-0000-0000000c0003'::uuid, 'tiktok', 'chidistyles', 'pitchype-SC0003', 'verified'),
    ('00000000-0000-0000-0000-0000000c0005'::uuid, 'tiktok', 'efeold', 'pitchype-SC0004', 'verified'),
    ('00000000-0000-0000-0000-0000000c0005'::uuid, 'tiktok', 'efeeats', 'pitchype-SC0005', 'revoked'),
    ('00000000-0000-0000-0000-0000000c0003'::uuid, 'tiktok', 'efeeats', 'pitchype-SC0006', 'verified'),
    ('00000000-0000-0000-0000-0000000c0005'::uuid, 'instagram', 'efeeats', 'pitchype-SC0007', 'verified')
  ) as v (u, p, h, c, s);

-- Grants ------------------------------------------------------------------------

select ok(
  (select relrowsecurity from pg_class where oid = 'public.social_connections'::regclass)
  and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'social_connections'),
  'row level security is on with no policy, so nothing is allowed by default');

select ok(
  (select bool_and(
       has_function_privilege('service_role', f, 'execute')
       and not has_function_privilege('authenticated', f, 'execute')
       and not has_function_privilege('anon', f, 'execute'))
     from unnest(array[
       'public.save_social_connection(uuid, public.social_platform, text, text, text[], text, text, timestamptz, timestamptz, integer)',
       'public.delete_social_connection(uuid, public.social_platform)',
       'public.update_social_tokens(uuid, public.social_platform, text, text, timestamptz, timestamptz)',
       'public.mark_social_needs_reconnect(uuid, public.social_platform, text, timestamptz)'
     ]) as f),
  'only the server may change a connection');

select ok(
  has_function_privilege('authenticated', 'public.own_social_connections()', 'execute')
  and not has_function_privilege('anon', 'public.own_social_connections()', 'execute'),
  'only signed-in people may read their own status');

select ok(
  pg_get_function_result('public.own_social_connections()'::regprocedure) !~* '(_enc|token)',
  'own_social_connections returns no token columns');

-- Saving: only the creator's own handle ----------------------------------------

set local role service_role;

select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000c0005', 'tiktok', 'ext-efe', 'efeeats',
       array['user.info.basic'], 'v1:a', 'v1:r', now(), now(), 1000) $$,
  'P0001', 'handle_verified_elsewhere',
  'refuses a handle another creator has verified');
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000c0005', 'tiktok', 'ext-efe', 'efeold',
       array['user.info.basic'], 'v1:a', 'v1:r', now(), now(), 1000) $$,
  'P0001', 'handle_mismatch', 'refuses a handle that is no longer on the profile');
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'ext-1', 'someoneelse',
       array['user.info.basic'], 'v1:a', 'v1:r', now(), now(), 1000) $$,
  'P0001', 'handle_mismatch', 'refuses an account with a different handle');
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'ext-1', null,
       array['user.info.basic'], 'v1:a', 'v1:r', now(), now(), 1000) $$,
  'P0001', 'handle_mismatch', 'refuses an account with no handle');
-- Assumes X has no connect design; when it gets one, pick another unsupported value or widen deliberately.
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000c0002', 'x', 'x-1', 'bayocooks',
       array['user.info.basic'], 'v1:a', 'v1:r', now(), now(), 1000) $$,
  '23514', null, 'refuses a platform that has no connection design (X)');

select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'ext-1', 'BayoCooks',
       array['user.info.basic', 'video.list'], 'v1:access-1', 'v1:refresh-1',
       '2027-01-01 00:00:00+00', '2027-06-01 00:00:00+00', 1000) $$,
  'the server saves Bayo''s own account, whatever case TikTok sends');

select results_eq(
  $$ select external_id, handle, scopes, status, access_token_enc, refresh_token_enc,
            access_expires_at, refresh_expires_at, last_error
       from public.social_connections
      where user_id = '00000000-0000-0000-0000-0000000c0002' $$,
  $$ values ('ext-1', 'bayocooks', array['user.info.basic', 'video.list'], 'connected',
             'v1:access-1', 'v1:refresh-1',
             '2027-01-01 00:00:00+00'::timestamptz, '2027-06-01 00:00:00+00'::timestamptz,
             null::text) $$,
  'the server can read back what it stored, with the handle lower-cased');

select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000c0003', 'tiktok', 'ext-1', 'chidistyles',
       array['user.info.basic'], 'v1:a', 'v1:r', now(), now(), 1000) $$,
  'P0001', 'account_connected_elsewhere', 'refuses an account another creator holds');
select is(
  (select count(*)::int from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000c0003'),
  0, 'and leaves no row behind');

-- The server writes only through the functions, except the time of the last read --

select lives_ok(
  $$ update public.social_connections set last_read_at = now()
      where user_id = '00000000-0000-0000-0000-0000000c0002' $$,
  'the server records when it last read');
select throws_ok(
  $$ update public.social_connections set access_token_enc = 'v1:other' $$,
  '42501', null, 'the server cannot change tokens directly');
select throws_ok(
  $$ delete from public.social_connections $$,
  '42501', null, 'the server cannot delete directly');
select throws_ok(
  $$ insert into public.social_connections
       (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc,
        access_expires_at, refresh_expires_at)
     values ('00000000-0000-0000-0000-0000000c0003', 'tiktok', 'ext-9', 'chidistyles',
             'v1:a', 'v1:r', now(), now()) $$,
  '42501', null, 'the server cannot insert directly');

-- Needing a reconnect --------------------------------------------------------------
-- Bayo's connection is 'connected', its access token expiring at
-- 2027-01-01 00:00:00+00. A mark changes it only from exactly that state.

select throws_ok(
  $$ select public.mark_social_needs_reconnect(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'invalid token act.abc123',
       '2027-01-01 00:00:00+00') $$,
  '23514', null, 'last_error holds a short code, never a provider''s message');

select lives_ok(
  $$ select public.mark_social_needs_reconnect(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'refresh_refused',
       '2027-01-01 00:00:00.001+00') $$,
  'a mark made against another expiry is accepted');

reset role;
select results_eq(
  $$ select c.status, c.last_error,
            (select count(*)::int from public.notifications n
              where n.kind::text = 'social_needs_reconnect')
       from public.social_connections c
      where c.user_id = '00000000-0000-0000-0000-0000000c0002' $$,
  $$ values ('connected', null::text, 0) $$,
  'but a stale expiry changes nothing and tells nobody');
set local role service_role;

select lives_ok(
  $$ select public.mark_social_needs_reconnect(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'refresh_refused',
       '2027-01-01 00:00:00+00') $$,
  'the server marks a connection');
select results_eq(
  $$ select status, last_error from public.social_connections
      where user_id = '00000000-0000-0000-0000-0000000c0002' $$,
  $$ values ('needs_reconnect', 'refresh_refused') $$,
  'as needing a reconnect, with the code');

reset role;
select results_eq(
  $$ select user_id, data, email_due_at is not null from public.notifications
      where kind::text = 'social_needs_reconnect' $$,
  $$ values ('00000000-0000-0000-0000-0000000c0002'::uuid,
             '{"platform": "tiktok"}'::jsonb, true) $$,
  'and tells the creator, and only the creator, by email too');
set local role service_role;

select lives_ok(
  $$ select public.mark_social_needs_reconnect(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'refresh_expired',
       '2027-01-01 00:00:00+00') $$,
  'marking it again is accepted');

reset role;
select results_eq(
  $$ select c.last_error,
            (select count(*)::int from public.notifications n
              where n.kind::text = 'social_needs_reconnect')
       from public.social_connections c
      where c.user_id = '00000000-0000-0000-0000-0000000c0002' $$,
  $$ values ('refresh_refused', 1) $$,
  'but changes nothing and sends no second notice');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000c0002"}';
select throws_ok(
  $$ select public.mark_social_needs_reconnect(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'refresh_refused',
       '2027-01-01 00:00:00+00') $$,
  '42501', 'permission denied for function mark_social_needs_reconnect',
  'a creator cannot mark a connection, even their own');

-- Reading, as people --------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000c0002"}';

select results_eq(
  $$ select platform::text, handle, scopes, status, last_error, connected_at is not null, last_read_at is not null
       from public.own_social_connections() $$,
  $$ values ('tiktok', 'bayocooks', array['user.info.basic', 'video.list'], 'needs_reconnect',
             'refresh_refused', true, true) $$,
  'a creator reads their own status');
select throws_ok(
  $$ select access_token_enc from public.social_connections $$,
  '42501', null, 'signed-in people cannot read tokens');
select throws_ok(
  $$ select handle from public.social_connections $$,
  '42501', null, 'nor any other column of the table');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000c0003"}';
select is((select count(*)::int from public.own_social_connections()), 0,
  'another creator does not see it');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000c0004"}';
select is((select count(*)::int from public.own_social_connections()), 0,
  'nor does an admin, through the same function');

set local role anon;
set local request.jwt.claims = '{}';
select throws_ok(
  $$ select * from public.social_connections $$,
  '42501', null, 'anon cannot read the table');

-- Refreshing ------------------------------------------------------------------------

set local role service_role;

select lives_ok(
  $$ select public.update_social_tokens(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'v1:access-2', 'v1:refresh-2',
       '2027-02-01 00:00:00+00', '2027-07-01 00:00:00+00') $$,
  'the server stores a refreshed pair');
select results_eq(
  $$ select access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at, status, last_error
       from public.social_connections
      where user_id = '00000000-0000-0000-0000-0000000c0002' $$,
  $$ values ('v1:access-2', 'v1:refresh-2',
             '2027-02-01 00:00:00+00'::timestamptz, '2027-07-01 00:00:00+00'::timestamptz,
             'connected', null::text) $$,
  'and a working refresh means connected again');
select throws_ok(
  $$ select public.update_social_tokens(
       '00000000-0000-0000-0000-0000000c0003', 'tiktok', 'v1:a', 'v1:r', now(), now()) $$,
  'P0001', 'no_connection', 'a refresh never creates a connection');

-- Reconnecting replaces the row ------------------------------------------------------

-- The refresh gave the token a new expiry. The app only knows it to the
-- millisecond (a JavaScript date), so that is all a mark has to match.
select public.update_social_tokens(
  '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'v1:access-2', 'v1:refresh-2',
  '2027-02-01 00:00:00.123456+00', '2027-07-01 00:00:00+00');
select public.mark_social_needs_reconnect(
  '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'refresh_refused',
  '2027-02-01 00:00:00.123+00');
select is(
  (select status from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000c0002'),
  'needs_reconnect', 'an expiry that matches to the millisecond is the one the app saw');
select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'ext-1', 'bayocooks',
       array['user.info.basic', 'user.info.stats'], 'v1:access-3', 'v1:refresh-3', now(), now(), 1000) $$,
  'the same creator connects again');
select results_eq(
  $$ select scopes, status, last_error, access_token_enc, count(*) over ()::int
       from public.social_connections
      where user_id = '00000000-0000-0000-0000-0000000c0002' $$,
  $$ values (array['user.info.basic', 'user.info.stats'], 'connected', null::text, 'v1:access-3', 1) $$,
  'which replaces the one row');

-- Disconnecting ---------------------------------------------------------------------

select lives_ok(
  $$ select public.delete_social_connection('00000000-0000-0000-0000-0000000c0002', 'tiktok') $$,
  'the server disconnects');
select is((select count(*)::int from public.social_connections), 0, 'and the tokens are gone');
select lives_ok(
  $$ select public.delete_social_connection('00000000-0000-0000-0000-0000000c0002', 'tiktok') $$,
  'disconnecting twice is harmless');
select lives_ok(
  $$ select public.mark_social_needs_reconnect(
       '00000000-0000-0000-0000-0000000c0002', 'tiktok', 'refresh_refused', now()) $$,
  'marking a connection that is gone does nothing');
select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000c0003', 'tiktok', 'ext-1', 'chidistyles',
       array['user.info.basic'], 'v1:a', 'v1:r', now(), now(), 1000) $$,
  'once disconnected, the account is free for another creator');

select * from finish();
rollback;
