-- Proves the business_logo migration: only the server sets a logo (a business
-- can't write the column itself), a new logo hands back the old path so its
-- object can be deleted, the path has one fixed shape, and a path is read only
-- by the business itself, admins and signed-in creators, never by another
-- business or a signed-out caller.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ce001', 'ce5b5b5b-0000-0000-0000-0000000ce001', 'ada.logo@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ce002', 'ce5b5b5b-0000-0000-0000-0000000ce002', 'bola.logo@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ce003', 'ce5b5b5b-0000-0000-0000-0000000ce003', 'efe.logo@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000ce101', 'ce5b5b5b-0000-0000-0000-0000000ce101', 'c1.logo@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000ce001', 'Ada Logo Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000ce002', 'Bola Logo Bakery', 'Bola Ade', 'Lagos', 'Yaba');

set local session_replication_role = replica;
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('ce000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000ce001', 'open', 'Logo test',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());
set local session_replication_role = origin;

set local role service_role;
select is(public.set_business_logo('00000000-0000-0000-0000-0000000ce001', 'logos/aaaaaaaa-0000-0000-0000-000000000001.webp'),
  null, 'the first logo has no old path to delete');
select is(public.set_business_logo('00000000-0000-0000-0000-0000000ce001', 'logos/aaaaaaaa-0000-0000-0000-000000000002.webp'),
  'logos/aaaaaaaa-0000-0000-0000-000000000001.webp', 'a new logo hands back the old path');
select throws_ok($$ select public.set_business_logo('00000000-0000-0000-0000-0000000ce001', '../other/secret.webp') $$,
  '23514', null, 'a path of any other shape is refused');
select throws_ok($$ select public.set_business_logo('00000000-0000-0000-0000-0000000ce101', 'logos/aaaaaaaa-0000-0000-0000-000000000009.webp') $$,
  'P0002', null, 'only a business has a logo');
select is(public.set_business_logo('00000000-0000-0000-0000-0000000ce002', 'logos/bbbbbbbb-0000-0000-0000-000000000001.webp'),
  null, 'another business sets its own');

-- A business can't write the column itself
set local role authenticated;
set local request.jwt.claims = '{"sub": "ce5b5b5b-0000-0000-0000-0000000ce001"}'; -- Ada
select throws_ok($$ update public.business_profiles set logo_path = 'logos/aaaaaaaa-0000-0000-0000-000000000003.webp'
                     where user_id = '00000000-0000-0000-0000-0000000ce001' $$,
  '42501', null, 'a business can''t set the logo column directly');

select is((select count(*)::int from public.business_logo_paths(array['00000000-0000-0000-0000-0000000ce001']::uuid[])), 1,
  'a business reads its own logo path');
select is((select path from public.business_logo_paths(array['00000000-0000-0000-0000-0000000ce001']::uuid[])),
  'logos/aaaaaaaa-0000-0000-0000-000000000002.webp', 'it is the current one');
select is((select count(*)::int from public.business_logo_paths(array['00000000-0000-0000-0000-0000000ce002']::uuid[])), 0,
  'a business does not read another business''s logo path');

set local request.jwt.claims = '{"sub": "ce5b5b5b-0000-0000-0000-0000000ce101"}'; -- a creator
select is((select count(*)::int from public.business_logo_paths(
    array['00000000-0000-0000-0000-0000000ce001', '00000000-0000-0000-0000-0000000ce002']::uuid[])), 2,
  'a signed-in creator reads the logo paths of businesses');

set local request.jwt.claims = '{"sub": "ce5b5b5b-0000-0000-0000-0000000ce003"}'; -- admin
select is((select count(*)::int from public.business_logo_paths(
    array['00000000-0000-0000-0000-0000000ce001', '00000000-0000-0000-0000-0000000ce002']::uuid[])), 2,
  'an admin reads them too');

reset role;
set local role anon;
select throws_ok($$ select * from public.business_logo_paths(array['00000000-0000-0000-0000-0000000ce001']::uuid[]) $$,
  '42501', null, 'a signed-out caller can''t ask');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "ce5b5b5b-0000-0000-0000-0000000ce001"}';
select throws_ok($$ select public.set_business_logo('00000000-0000-0000-0000-0000000ce001', 'logos/aaaaaaaa-0000-0000-0000-000000000004.webp') $$,
  '42501', null, 'only the server sets a logo');

select throws_ok($$ select public.campaign_business_logo_path('ce000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'a signed-in person can''t read a campaign''s logo path directly');

reset role;
set local role service_role;
select is(public.campaign_business_logo_path('ce000000-0000-0000-0000-000000000001'),
  'logos/aaaaaaaa-0000-0000-0000-000000000002.webp', 'the server reads a campaign''s business logo path');
select is(public.campaign_business_logo_path('ce000000-0000-0000-0000-0000000000ff'), null, 'an unknown campaign has none');
select is(public.set_business_logo('00000000-0000-0000-0000-0000000ce001', null),
  'logos/aaaaaaaa-0000-0000-0000-000000000002.webp', 'removing a logo hands back its path');

select * from finish();
rollback;
