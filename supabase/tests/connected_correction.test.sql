-- Proves the correction of a connected verification (20261213300200): only an
-- admin, with a reason, ends it; it is recorded and told to the creator;
-- connecting again cannot undo it until an admin lifts it; the handle can then
-- be verified by bio code; lifting is recorded and told too.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

-- Setup, as the database owner ------------------------------------------------
-- Ada verified "adacorr" on TikTok by connecting. Bayo asks for the same handle
-- by bio code. Chika verified "chikacorr" by bio code. Dele verified "delecorr"
-- by connecting (corrected and lifted below). Zainab is an admin.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000dc001', 'aaaaaaaa-0000-0000-0000-0000000dc001', 'ada.dc@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000dc002', 'aaaaaaaa-0000-0000-0000-0000000dc002', 'bayo.dc@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000dc003', 'aaaaaaaa-0000-0000-0000-0000000dc003', 'chika.dc@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000dc004', 'aaaaaaaa-0000-0000-0000-0000000dc004', 'dele.dc@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000dc009', 'aaaaaaaa-0000-0000-0000-0000000dc009', 'zainab.dc@example.com', 'admin');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published)
select ('00000000-0000-0000-0000-0000000dc00' || n)::uuid, name, 'Lagos', 'Yaba', '{fashion}', true
  from (values ('1', 'Ada Corr'), ('2', 'Bayo Corr'), ('3', 'Chika Corr'), ('4', 'Dele Corr')) as p (n, name);

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000dc001', 'tiktok', 'adacorr', '1k_5k'),
  ('00000000-0000-0000-0000-0000000dc002', 'tiktok', 'adacorr', '1k_5k'),
  ('00000000-0000-0000-0000-0000000dc003', 'tiktok', 'chikacorr', '1k_5k'),
  ('00000000-0000-0000-0000-0000000dc004', 'tiktok', 'delecorr', '1k_5k');

insert into public.social_connections
  (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at)
values
  ('00000000-0000-0000-0000-0000000dc001', 'tiktok', 'tt-ada-account', 'adacorr', 'a', 'r', now() + interval '1 day', now() + interval '1 day'),
  ('00000000-0000-0000-0000-0000000dc004', 'tiktok', 'tt-dele-account', 'delecorr', 'a', 'r', now() + interval '1 day', now() + interval '1 day');

insert into public.verification_requests
  (user_id, platform, handle, code, status, source, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000dc001', 'tiktok', 'adacorr', 'pitchype-DC0001', 'verified', 'connected',
   now() - interval '3 days', 4000, null, now() - interval '2 days', now()),
  ('00000000-0000-0000-0000-0000000dc003', 'tiktok', 'chikacorr', 'pitchype-DC0003', 'verified', 'bio_code',
   now() - interval '3 days', 3000, '00000000-0000-0000-0000-0000000dc009', now() - interval '2 days', now()),
  ('00000000-0000-0000-0000-0000000dc004', 'tiktok', 'delecorr', 'pitchype-DC0004', 'verified', 'connected',
   now() - interval '3 days', 2000, null, now() - interval '2 days', now());

insert into public.verification_requests
  (user_id, platform, handle, code, status, source, submitted_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000dc002', 'tiktok', 'adacorr', 'pitchype-DC0002', 'pending', 'bio_code',
   now() - interval '1 hour', now() + interval '1 day');

-- Grants and the table's own rule ---------------------------------------------

select ok(
  has_function_privilege('authenticated', 'public.correct_connected_verification(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.correct_connected_verification(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.lift_connection_correction(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.list_connection_corrections()', 'execute')
  and not has_function_privilege('authenticated', 'public.verify_by_connection(uuid, public.social_platform, text, integer)', 'execute')
  and not has_function_privilege('service_role', 'public.verify_by_connection(uuid, public.social_platform, text, integer)', 'execute'),
  'the admin functions are for signed-in callers only, and nobody may call verify_by_connection');

select throws_ok(
  $$ update public.verification_requests set corrected_at = now()
      where code = 'pitchype-DC0003' $$,
  '23514', null, 'a correction can sit only on a revoked connected verification');

-- Who may correct ---------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000dc002"}';

select throws_ok(
  $$ select public.correct_connected_verification(
       (select id from public.verification_requests where code = 'pitchype-DC0001'), 'Not theirs') $$,
  '42501', null, 'a creator cannot correct a verification');
select throws_ok($$ select * from public.list_connection_corrections() $$,
  '42501', null, 'a creator cannot list corrections');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000dc009"}';

select throws_ok(
  $$ select public.correct_connected_verification(
       (select id from public.verification_requests where code = 'pitchype-DC0001'), ' x ') $$,
  '22023', null, 'a reason under 2 characters is refused');
select throws_ok(
  $$ select public.correct_connected_verification(
       (select id from public.verification_requests where code = 'pitchype-DC0003'), 'Not theirs') $$,
  'P0002', null, 'a bio-code verification is not corrected here');
select throws_ok(
  $$ select public.correct_connected_verification(gen_random_uuid(), 'Not theirs') $$,
  'P0002', null, 'a request that does not exist answers the same way');

select ok(
  exists (select 1 from public.list_verified_platforms(50, 0) where verification_source = 'connected' and handle = 'adacorr')
  and exists (select 1 from public.list_verified_platforms(50, 0) where verification_source = 'bio_code' and handle = 'chikacorr'),
  'the verified list says where each verification came from');

-- Correcting --------------------------------------------------------------------

select lives_ok(
  $$ select public.correct_connected_verification(
       (select id from public.verification_requests where code = 'pitchype-DC0001'), 'Account belongs to someone else') $$,
  'an admin corrects a connected verification');

reset role;

select results_eq(
  $$ select status::text, source, corrected_by, correction_reason
       from public.verification_requests where code = 'pitchype-DC0001' $$,
  $$ values ('revoked', 'connected', '00000000-0000-0000-0000-0000000dc009'::uuid, 'Account belongs to someone else') $$,
  'the verification is revoked and the correction kept on it');
select is(
  (select count(*)::int from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000dc001' and platform = 'tiktok'),
  0, 'the correction also removes the creator''s connection for that platform');
select is(
  (select verified from public.creator_platform_status
    where user_id = '00000000-0000-0000-0000-0000000dc001' and platform = 'tiktok'),
  false, 'the handle is no longer verified');
select is(
  (select count(*)::int from public.moderation_events
    where user_id = '00000000-0000-0000-0000-0000000dc001' and kind = 'connected_verification_corrected'
      and actor_id = '00000000-0000-0000-0000-0000000dc009' and reason = 'Account belongs to someone else'),
  1, 'the correction is recorded with who and why');
select results_eq(
  $$ select data ->> 'note', data ->> 'handle', data ->> 'platform' from public.notifications
      where user_id = '00000000-0000-0000-0000-0000000dc001' and kind = 'connected_verification_corrected' $$,
  $$ values ('Account belongs to someone else', 'adacorr', 'tiktok') $$,
  'the creator is told, with the reason');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000dc009"}';

select throws_ok(
  $$ select public.correct_connected_verification(
       (select id from public.verification_requests where code = 'pitchype-DC0001'), 'Again') $$,
  'P0002', null, 'correcting it twice is refused');
select results_eq(
  $$ select handle from public.list_connection_corrections() $$,
  $$ values ('adacorr') $$,
  'the correction shows in the list of those in force');

reset role;

-- Connecting again cannot undo it --------------------------------------------------

select lives_ok(
  $$ select public.verify_by_connection('00000000-0000-0000-0000-0000000dc001', 'tiktok', 'adacorr', 4200) $$,
  'connecting again is not an error');
select is(
  (select count(*)::int from public.verification_requests
    where user_id = '00000000-0000-0000-0000-0000000dc001' and platform = 'tiktok' and status = 'verified'),
  0, 'but it verifies nothing while the correction stands');

-- The rightful owner can now be verified by bio code ------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000dc009"}';

select lives_ok(
  $$ select public.review_handle_verification(
       (select id from public.verification_requests where code = 'pitchype-DC0002'), true, 2500) $$,
  'an approval for the handle works once no connection holds it');

-- Lifting ---------------------------------------------------------------------------

select public.correct_connected_verification(
  (select id from public.verification_requests where code = 'pitchype-DC0004'), 'Mixed up with another account');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000dc002"}';
select throws_ok(
  $$ select public.lift_connection_correction(
       (select id from public.verification_requests where code = 'pitchype-DC0004'), 'It was theirs') $$,
  '42501', null, 'a creator cannot lift a correction');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000dc009"}';
select throws_ok(
  $$ select public.lift_connection_correction(
       (select id from public.verification_requests where code = 'pitchype-DC0004'), '') $$,
  '22023', null, 'lifting needs a reason');
select lives_ok(
  $$ select public.lift_connection_correction(
       (select id from public.verification_requests where code = 'pitchype-DC0004'), 'It was theirs') $$,
  'an admin lifts the correction');
select throws_ok(
  $$ select public.lift_connection_correction(
       (select id from public.verification_requests where code = 'pitchype-DC0004'), 'Again') $$,
  'P0002', null, 'lifting it twice is refused');
select is((select count(*)::int from public.list_connection_corrections() where handle = 'delecorr'),
  0, 'a lifted correction leaves the list');

reset role;

select is(
  (select count(*)::int from public.moderation_events
    where user_id = '00000000-0000-0000-0000-0000000dc004' and kind = 'connected_verification_restored'
      and reason = 'It was theirs'),
  1, 'the lift is recorded with why');
select is(
  (select data ->> 'note' from public.notifications
    where user_id = '00000000-0000-0000-0000-0000000dc004' and kind = 'connected_verification_restored'),
  'It was theirs', 'and the creator is told');

select lives_ok(
  $$ select public.verify_by_connection('00000000-0000-0000-0000-0000000dc004', 'tiktok', 'delecorr', 2100) $$,
  'connecting after the lift verifies the handle again');
select is(
  (select count(*)::int from public.verification_requests
    where user_id = '00000000-0000-0000-0000-0000000dc004' and platform = 'tiktok'
      and status = 'verified' and source = 'connected'),
  1, 'with a fresh connected verification');

-- The block holds against signing in and against a bio code ------------------------

-- Dele's correction was lifted, so connecting him is allowed; Ada's stands.
select throws_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000dc001', 'tiktok', 'tt-ada-account', 'adacorr',
       '{user.info.basic}', 'a', 'r', now() + interval '1 day', now() + interval '1 day', 4200) $$,
  'P0001', 'connection_corrected',
  'signing in again is refused while the correction stands');
select is(
  (select count(*)::int from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000dc001'),
  0, 'and nothing is saved');

-- The rightful owner can connect the same account now that it is free.
select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000dc002', 'tiktok', 'tt-ada-account', 'adacorr',
       '{user.info.basic}', 'a', 'r', now() + interval '1 day', now() + interval '1 day', null) $$,
  'the rightful owner can connect the account the correction freed');

-- A bio-code request from the corrected creator cannot be approved.
insert into public.verification_requests
  (user_id, platform, handle, code, status, source, submitted_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000dc001', 'tiktok', 'adacorr', 'pitchype-DC0005', 'pending', 'bio_code',
   now() - interval '1 hour', now() + interval '1 day');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000dc009"}';

select throws_ok(
  $$ select public.review_handle_verification(
       (select id from public.verification_requests where code = 'pitchype-DC0005'), true, 4100) $$,
  'P0001', 'correction_in_force',
  'a bio code cannot undo a correction either');

-- Lifting it opens both ways again.
select lives_ok(
  $$ select public.lift_connection_correction(
       (select id from public.verification_requests where code = 'pitchype-DC0001'), 'Checked, it is theirs') $$,
  'the admin lifts Ada''s correction');

reset role;

select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000dc001', 'tiktok', 'tt-ada-other', 'adacorr',
       '{user.info.basic}', 'a', 'r', now() + interval '1 day', now() + interval '1 day', null) $$,
  'after the lift she can connect again');
select is(
  (select count(*)::int from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000dc001'),
  1, 'and the connection is saved');

-- A different handle was never blocked.
update public.influencer_platforms set handle = 'adanew'
 where user_id = '00000000-0000-0000-0000-0000000dc003' and platform = 'tiktok';
select lives_ok(
  $$ select public.save_social_connection(
       '00000000-0000-0000-0000-0000000dc003', 'tiktok', 'tt-chika-account', 'adanew',
       '{user.info.basic}', 'a', 'r', now() + interval '1 day', now() + interval '1 day', 3100) $$,
  'a creator with no correction connects and verifies as before');
select is(
  (select count(*)::int from public.verification_requests
    where user_id = '00000000-0000-0000-0000-0000000dc003' and handle = 'adanew' and status = 'verified'),
  1, 'with a verification on the new handle');

select * from finish();
rollback;
