-- Proves an admin's approval never takes a handle's badge from a connected
-- verification (20261213300000): approving a bio-code request for a handle that
-- a connection verified is refused and changes nothing; a handle verified by
-- bio code can still be handed to a newer request as before; rejecting is
-- unchanged.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

-- Setup, as the database owner ------------------------------------------------
-- Ada verified "adaheld" on TikTok by connecting; Bayo asked to be verified for
-- the same handle by bio code. Chika verified "chikaheld" by bio code; Dele has
-- asked for the same handle. Zainab is an admin.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ab001', 'aaaaaaaa-0000-0000-0000-0000000ab001', 'ada.ab@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ab002', 'aaaaaaaa-0000-0000-0000-0000000ab002', 'bayo.ab@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ab003', 'aaaaaaaa-0000-0000-0000-0000000ab003', 'chika.ab@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ab004', 'aaaaaaaa-0000-0000-0000-0000000ab004', 'dele.ab@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ab009', 'aaaaaaaa-0000-0000-0000-0000000ab009', 'zainab.ab@example.com', 'admin');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published)
select ('00000000-0000-0000-0000-0000000ab00' || n)::uuid, name, 'Lagos', 'Yaba', '{fashion}', true
  from (values ('1', 'Ada Held'), ('2', 'Bayo Held'), ('3', 'Chika Held'), ('4', 'Dele Held')) as p (n, name);

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000ab001', 'tiktok', 'adaheld', '1k_5k'),
  ('00000000-0000-0000-0000-0000000ab002', 'tiktok', 'adaheld', '1k_5k'),
  ('00000000-0000-0000-0000-0000000ab003', 'tiktok', 'chikaheld', '1k_5k'),
  ('00000000-0000-0000-0000-0000000ab004', 'tiktok', 'chikaheld', '1k_5k');

insert into public.verification_requests
  (user_id, platform, handle, code, status, source, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000ab001', 'tiktok', 'adaheld', 'pitchype-AB0001', 'verified', 'connected',
   now() - interval '3 days', 4000, null, now() - interval '2 days', now()),
  ('00000000-0000-0000-0000-0000000ab003', 'tiktok', 'chikaheld', 'pitchype-AB0003', 'verified', 'bio_code',
   now() - interval '3 days', 3000, '00000000-0000-0000-0000-0000000ab009', now() - interval '2 days', now());

insert into public.verification_requests
  (user_id, platform, handle, code, status, source, submitted_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000ab002', 'tiktok', 'adaheld', 'pitchype-AB0002', 'pending', 'bio_code',
   now() - interval '1 hour', now() + interval '1 day'),
  ('00000000-0000-0000-0000-0000000ab004', 'tiktok', 'chikaheld', 'pitchype-AB0004', 'pending', 'bio_code',
   now() - interval '1 hour', now() + interval '1 day');

-- As the admin ----------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ab009"}';

select throws_ok(
  $$ select public.review_handle_verification(
       (select id from public.verification_requests where code = 'pitchype-AB0002'), true, 2500) $$,
  'P0001', 'held_by_connection',
  'approving a request for a handle a connection verified is refused');

reset role;

select results_eq(
  $$ select status::text, source from public.verification_requests where code = 'pitchype-AB0001' $$,
  $$ values ('verified', 'connected') $$,
  'the connected verification is untouched');

select results_eq(
  $$ select status::text from public.verification_requests where code = 'pitchype-AB0002' $$,
  $$ values ('pending') $$,
  'the refused request is still waiting');

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000ab009"}';

select lives_ok(
  $$ select public.review_handle_verification(
       (select id from public.verification_requests where code = 'pitchype-AB0002'), false, null, null, 'Ask the owner to disconnect first') $$,
  'the same request can still be rejected');

select lives_ok(
  $$ select public.review_handle_verification(
       (select id from public.verification_requests where code = 'pitchype-AB0004'), true, 2800) $$,
  'a handle held by a bio-code verification is still handed to a newer request');

reset role;

select results_eq(
  $$ select code, status::text from public.verification_requests where code in ('pitchype-AB0003', 'pitchype-AB0004') order by code $$,
  $$ values ('pitchype-AB0003', 'revoked'), ('pitchype-AB0004', 'verified') $$,
  'the older bio-code verification was revoked and the new one verified');

select results_eq(
  $$ select status::text, rejection_reason from public.verification_requests where code = 'pitchype-AB0002' $$,
  $$ values ('rejected', 'Ask the owner to disconnect first') $$,
  'the rejection kept the admin reason');

select is(
  (select count(*)::int from public.verification_requests
    where platform = 'tiktok' and handle = 'adaheld' and status = 'verified'),
  1, 'one verified owner for the connected handle');

select is(
  (select user_id from public.verification_requests
    where platform = 'tiktok' and handle = 'adaheld' and status = 'verified'),
  '00000000-0000-0000-0000-0000000ab001'::uuid,
  'and it is still the connected creator');

select * from finish();
rollback;
