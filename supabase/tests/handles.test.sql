-- Proves handle reservations, the one free change and old-address
-- redirects (migration 20261207100000_handles). Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(35);

-- Setup, as the database owner ------------------------------------------------
-- Bayo has had a profile since before handles (slug bayo-cooks); Chidi signs
-- up now with a reserved handle; Efe is a creator with no handle yet.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-00000000b002', 'aaaaaaaa-0000-0000-0000-000000000002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000c003', 'aaaaaaaa-0000-0000-0000-000000000003', 'chidi@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000e005', 'aaaaaaaa-0000-0000-0000-000000000005', 'efe@example.com', 'influencer');

-- Bayo's row is made the way existing rows are: published, slug from the
-- old trigger, and the one change switched on as the migration did.
insert into public.influencer_profiles (user_id, display_name, state, city, niches, published)
values ('00000000-0000-0000-0000-00000000b002', 'Bayo Cooks', 'Oyo', 'Ibadan', '{food-and-drinks}', true);
update public.influencer_profiles set handle_change_available = true
 where user_id = '00000000-0000-0000-0000-00000000b002';

insert into public.slug_redirects (old_slug, user_id)
values ('old-bayo', '00000000-0000-0000-0000-00000000b002');

insert into public.handle_reservations (handle, email, expires_at) values
  ('kept-for-someone', 'someone@example.com', now() + interval '1 day'),
  ('long-gone', 'gone@example.com', now() - interval '1 minute');

-- Availability ------------------------------------------------------------------

select is(public.handle_availability('Ab'), 'invalid', 'a capital letter or two letters is invalid');
select is(public.handle_availability('admin'), 'reserved', 'admin is reserved');
select is(public.handle_availability('me'), 'reserved', 'a short reserved word reads as reserved');
select is(public.handle_availability('bayo-cooks'), 'taken', 'a live slug is taken');
select is(public.handle_availability('old-bayo'), 'taken', 'an old address is taken forever');
select is(public.handle_availability('kept-for-someone'), 'taken', 'a live reservation is taken');
select is(public.handle_availability('long-gone'), 'available', 'an expired reservation is available');
select is(public.handle_availability('fresh-name'), 'available', 'an unused handle is available');

-- Reserving (the server, at sign-up) ------------------------------------------

select is(public.reserve_handle('chidi-styles', 'chidi@example.com'), 'reserved', 'Chidi reserves a free handle');
select is(public.reserve_handle('chidi-styles', 'other@example.com'), 'taken', 'someone else cannot take it');
select is(public.reserve_handle('chidi-styles', 'chidi@example.com'), 'reserved', 'Chidi can reserve it again');
select is(public.reserve_handle('long-gone', 'new@example.com'), 'reserved', 'an expired reservation is replaced');
select is((select email from public.handle_reservations where handle = 'long-gone'), 'new@example.com',
  'the replaced reservation belongs to the new email');
select is(public.reserve_handle('admin', 'x@example.com'), 'reserved', 'a reserved word stays reserved');
select is(public.reserve_handle('bayo-cooks', 'x@example.com'), 'taken', 'a live slug cannot be reserved');

-- Picking a second handle replaces the first, so one email holds one.
select is(public.reserve_handle('second-try', 'new@example.com'), 'reserved', 'the same email picks another handle');
select is((select count(*)::int from public.handle_reservations where email = 'new@example.com'), 1,
  'an email holds one reservation');

-- Onboarding creates the profile; the reservation becomes the slug.
insert into public.influencer_profiles (user_id, display_name, state, city)
values ('00000000-0000-0000-0000-00000000c003', 'Chidi', 'Lagos', 'Yaba');
select is((select slug from public.influencer_profiles where user_id = '00000000-0000-0000-0000-00000000c003'),
  'chidi-styles', 'the new profile takes the reserved handle');
select is((select count(*)::int from public.handle_reservations where handle = 'chidi-styles'), 0,
  'the reservation is used up');
select is((select handle_change_available from public.influencer_profiles
            where user_id = '00000000-0000-0000-0000-00000000c003'), false,
  'a new account has no free change');

-- The one change ------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000002"}';

select is(public.change_handle_once('bayo-eats'), 'changed', 'Bayo changes his handle once');
reset role;
select is((select slug from public.influencer_profiles where user_id = '00000000-0000-0000-0000-00000000b002'),
  'bayo-eats', 'the new handle is his slug');
select ok(exists (select 1 from public.slug_redirects where old_slug = 'bayo-cooks'),
  'the old address is kept for redirects');
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000002"}';
select is(public.change_handle_once('bayo-again'), 'not_available', 'a second change is refused');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000003"}';
select is(public.change_handle_once('chidi-new'), 'not_available', 'a new account cannot use the change');

-- Old addresses lead to the new one (migration 20261207100100) ----------------
set local role anon;
set local request.jwt.claims = '{}';
select is(public.slug_redirect_target('bayo-cooks'), 'bayo-eats', 'the old address points at the new handle');
select is(public.slug_redirect_target('never-was'), null, 'an unknown address points nowhere');
reset role;
update public.influencer_profiles set hidden_at = now(), hidden_reason = 'Test'
 where user_id = '00000000-0000-0000-0000-00000000b002';
set local role anon;
select is(public.slug_redirect_target('bayo-cooks'), null, 'a hidden creator''s old address points nowhere');
reset role;
update public.influencer_profiles set hidden_at = null, hidden_reason = null, published = false
 where user_id = '00000000-0000-0000-0000-00000000b002';
set local role anon;
select is(public.slug_redirect_target('bayo-cooks'), null, 'an unpublished creator''s old address points nowhere');
set local role authenticated;

-- A first handle for a creator who has none.
reset role;
insert into public.influencer_profiles (user_id, display_name, state, city)
values ('00000000-0000-0000-0000-00000000e005', 'Efe', 'Edo', 'Benin');
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000005"}';
select is(public.set_first_handle('bayo-cooks'), 'taken', 'an old address cannot be a first handle');
select is(public.set_first_handle('efe-sings'), 'set', 'Efe sets a first handle');

-- Access ------------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{}';
select throws_ok($$ select * from public.handle_reservations $$, '42501', null,
  'visitors cannot read reservations');
select throws_ok($$ select public.reserve_handle('anon-try', 'a@example.com') $$, '42501', null,
  'visitors cannot reserve handles directly');
select throws_ok($$ select * from public.slug_redirects $$, '42501', null,
  'visitors cannot read old addresses');
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000005"}';
select throws_ok($$ select public.reserve_handle('self-try', 'efe@example.com') $$, '42501', null,
  'signed-in people cannot reserve handles directly');

select * from finish();
rollback;
