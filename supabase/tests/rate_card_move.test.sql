-- Proves move_rate_line (migration 20261207102150): a creator swaps a line with
-- its neighbour, only their own, and the ends stay put. Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-00000000b002', 'aaaaaaaa-0000-0000-0000-000000000002', 'bayo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-00000000c003', 'aaaaaaaa-0000-0000-0000-000000000003', 'chidi@example.com', 'influencer');
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches) values
  ('00000000-0000-0000-0000-00000000b002', 'Bayo Cooks', 'Oyo', 'Ibadan', 'bayo-cooks', '{food-and-drinks}'),
  ('00000000-0000-0000-0000-00000000c003', 'Chidi', 'Lagos', 'Yaba', 'chidi-styles', '{fashion}');
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-00000000b002', 'instagram', 'bayocooks', '10k_50k'),
  ('00000000-0000-0000-0000-00000000c003', 'instagram', 'chidistyles', '1k_5k');

-- Bayo: reel 1, post 2, story 3. Chidi: reel 1.
insert into public.rate_card_lines (id, user_id, platform, kind, price_kobo, position) values
  ('11111111-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000b002', 'instagram', 'reel', 4000000, 1),
  ('11111111-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000b002', 'instagram', 'post', 3000000, 2),
  ('11111111-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000b002', 'instagram', 'story', 2000000, 3),
  ('11111111-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000c003', 'instagram', 'reel', 4000000, 1);

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-000000000002"}';

select lives_ok($$ select public.move_rate_line('11111111-0000-0000-0000-000000000002', 'up') $$,
  'Bayo moves the post line up');
select is((select position::int from public.rate_card_lines where id = '11111111-0000-0000-0000-000000000002'), 1,
  'the post line is now first');
select is((select position::int from public.rate_card_lines where id = '11111111-0000-0000-0000-000000000001'), 2,
  'the reel line took its place');
select lives_ok($$ select public.move_rate_line('11111111-0000-0000-0000-000000000002', 'down') $$,
  'and moves it back down');
select is((select position::int from public.rate_card_lines where id = '11111111-0000-0000-0000-000000000002'), 2,
  'the post line is second again');

-- The first line cannot go up and the last cannot go down: nothing changes.
select lives_ok($$ select public.move_rate_line('11111111-0000-0000-0000-000000000001', 'up') $$,
  'moving the first line up is a quiet no-op');
select is((select position::int from public.rate_card_lines where id = '11111111-0000-0000-0000-000000000001'), 1,
  'the first line stays first');

-- Someone else's line is not found, and nothing moves.
select lives_ok($$ select public.move_rate_line('11111111-0000-0000-0000-000000000004', 'down') $$,
  'asking to move another creator''s line does nothing');
reset role;
select is((select position::int from public.rate_card_lines where id = '11111111-0000-0000-0000-000000000004'), 1,
  'Chidi''s line is untouched');

select * from finish();
rollback;
