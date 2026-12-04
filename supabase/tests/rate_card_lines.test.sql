-- Proves the rate card's lines and their public read (migration
-- 20261207101800_rate_card_lines). Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(32);

-- Setup, as the database owner ------------------------------------------------
-- Bayo is listed with Instagram and TikTok. Chidi is not published, Efe is
-- hidden by an admin, Funmi is suspended.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-00000000b002', 'aaaaaaaa-0000-0000-0000-000000000002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000c003', 'aaaaaaaa-0000-0000-0000-000000000003', 'chidi@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000e005', 'aaaaaaaa-0000-0000-0000-000000000005', 'efe@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000f006', 'aaaaaaaa-0000-0000-0000-000000000006', 'funmi@example.com', 'influencer');

insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches) values
  ('00000000-0000-0000-0000-00000000b002', 'Bayo Cooks', 'Oyo', 'Ibadan', 'bayo-cooks', '{food-and-drinks}'),
  ('00000000-0000-0000-0000-00000000c003', 'Chidi', 'Lagos', 'Yaba', 'chidi-styles', '{fashion}'),
  ('00000000-0000-0000-0000-00000000e005', 'Efe', 'Edo', 'Benin', 'efe-sings', '{music-and-entertainment}'),
  ('00000000-0000-0000-0000-00000000f006', 'Funmi', 'Lagos', 'Ikeja', 'funmi-dances', '{music-and-entertainment}');

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-00000000b002', 'instagram', 'bayocooks', '10k_50k'),
  ('00000000-0000-0000-0000-00000000b002', 'tiktok', 'bayo.cooks', '1k_5k'),
  ('00000000-0000-0000-0000-00000000c003', 'instagram', 'chidistyles', '1k_5k'),
  ('00000000-0000-0000-0000-00000000e005', 'instagram', 'efesings', '1k_5k'),
  ('00000000-0000-0000-0000-00000000f006', 'instagram', 'funmidances', '1k_5k');

update public.influencer_profiles set published = true
 where user_id in ('00000000-0000-0000-0000-00000000b002', '00000000-0000-0000-0000-00000000e005',
                   '00000000-0000-0000-0000-00000000f006');
update public.influencer_profiles set hidden_at = now(), hidden_reason = 'Test'
 where user_id = '00000000-0000-0000-0000-00000000e005';
update public.users set suspended_at = now() where id = '00000000-0000-0000-0000-00000000f006';

-- Chidi, Efe and Funmi each have an active line, so "nothing" below is the
-- listing rule at work, not an empty card.
insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position) values
  ('00000000-0000-0000-0000-00000000c003', 'instagram', 'reel', 4000000, 1),
  ('00000000-0000-0000-0000-00000000e005', 'instagram', 'reel', 4000000, 1),
  ('00000000-0000-0000-0000-00000000f006', 'instagram', 'reel', 4000000, 1);

-- Bayo builds his card -------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000002"}';

select lives_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, turnaround_days, note, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'reel', 4000000, 5, 'Includes one reshoot', 1) $$,
  'Bayo adds an Instagram reel line');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'reel', 3000000, 2) $$,
  '23505', null, 'the same platform and kind twice is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position)
  values ('00000000-0000-0000-0000-00000000b002', 'tiktok', 'reel', 3000000, 2) $$,
  '23514', null, 'a kind the platform does not have is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position)
  values ('00000000-0000-0000-0000-00000000b002', 'youtube', 'video', 3000000, 2) $$,
  '23514', null, 'a platform Bayo does not have is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 499900, 2) $$,
  '23514', null, 'a price under ₦5,000 is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 100000100, 2) $$,
  '23514', null, 'a price over ₦1,000,000 is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 5000050, 2) $$,
  '23514', null, 'a price that is not whole naira is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, turnaround_days, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 3000000, 0, 2) $$,
  '23514', null, 'a turnaround of 0 days is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, turnaround_days, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 3000000, 31, 2) $$,
  '23514', null, 'a turnaround of 31 days is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, note, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 3000000, repeat('a', 121), 2) $$,
  '23514', null, 'a note of 121 characters is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, note, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 3000000, ' padded ', 2) $$,
  '23514', null, 'a note with spaces around it is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 3000000, 13) $$,
  '23514', null, 'a 13th position is refused');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position)
  values ('00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 3000000, 1) $$,
  '23505', null, 'two lines cannot share a position');
select throws_ok($$
  insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position)
  values ('00000000-0000-0000-0000-00000000c003', 'instagram', 'post', 3000000, 2) $$,
  '42501', null, 'Bayo cannot add a line to Chidi''s card');

-- Chidi cannot see or change Bayo's card -------------------------------------------------
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000003"}';
select is((select count(*)::int from public.rate_card_lines
            where user_id = '00000000-0000-0000-0000-00000000b002'), 0,
  'Chidi sees none of Bayo''s lines');
select is_empty($$
  update public.rate_card_lines set price_kobo = 900000
   where user_id = '00000000-0000-0000-0000-00000000b002' returning id $$,
  'Chidi cannot change Bayo''s line');
select is_empty($$
  delete from public.rate_card_lines
   where user_id = '00000000-0000-0000-0000-00000000b002' returning id $$,
  'Chidi cannot delete Bayo''s line');

-- Visitors never read the table ---------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{}';
select throws_ok($$ select * from public.rate_card_lines $$, '42501', null,
  'visitors cannot read lines directly');

-- The starting rate follows the cheapest active line -----------------------------------------
reset role;
select is((select starting_rate_kobo from public.influencer_profiles where slug = 'bayo-cooks'), 4000000::bigint,
  'the starting rate becomes the first line''s price');
insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position) values
  ('00000000-0000-0000-0000-00000000b002', 'tiktok', 'video', 2500000, 2);
select is((select starting_rate_kobo from public.influencer_profiles where slug = 'bayo-cooks'), 2500000::bigint,
  'a cheaper line lowers it');
insert into public.rate_card_lines (user_id, platform, kind, price_kobo, position, active) values
  ('00000000-0000-0000-0000-00000000b002', 'instagram', 'story', 600000, 3, false);
select is((select starting_rate_kobo from public.influencer_profiles where slug = 'bayo-cooks'), 2500000::bigint,
  'an inactive line is ignored');
update public.rate_card_lines set active = true
 where user_id = '00000000-0000-0000-0000-00000000b002' and kind = 'story';
select is((select starting_rate_kobo from public.influencer_profiles where slug = 'bayo-cooks'), 600000::bigint,
  'switching it on counts it');

-- The public read ------------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{}';

select is(jsonb_array_length(public.public_rate_card('bayo-cooks')), 3, 'Bayo''s card has three active lines');
select is(public.public_rate_card('bayo-cooks') -> 0 ->> 'kind', 'reel', 'in position order');
select is(public.public_rate_card('bayo-cooks') -> 1 ->> 'platform', 'tiktok', 'second is the TikTok video');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.public_rate_card('bayo-cooks') -> 0) k),
  array['id', 'kind', 'note', 'platform', 'priceKobo', 'turnaroundDays'],
  'each line carries exactly those keys: no user id, no dates');
select is((public.public_rate_card('bayo-cooks') -> 0 ->> 'priceKobo')::bigint, 4000000::bigint, 'with its price in kobo');

select is(public.public_rate_card('chidi-styles'), '[]'::jsonb, 'an unpublished creator''s card reads as empty');
select is(public.public_rate_card('efe-sings'), '[]'::jsonb, 'a hidden creator''s card reads as empty');
select is(public.public_rate_card('funmi-dances'), '[]'::jsonb, 'a suspended creator''s card reads as empty');
select is(public.public_rate_card('nobody-here'), public.public_rate_card('efe-sings'),
  'an unknown handle reads exactly like a hidden one');

reset role;
update public.rate_card_lines set active = false where user_id = '00000000-0000-0000-0000-00000000b002';
set local role anon;
select is(public.public_rate_card('bayo-cooks'), '[]'::jsonb, 'a card with no active lines reads as empty');

select * from finish();
rollback;
