-- Proves a UGC campaign can ask the creator to also post the content
-- (migration 20261222100400): ugc_campaign_terms.post_on defaults to none, is
-- limited to four platforms, round-trips through save_ugc_campaign_draft() and
-- get_own_ugc_campaign(), is read as none from an old-style save, is locked with
-- the rest of the terms once the campaign is submitted, rides along in the
-- agreement a creator freezes at apply time, and shows on the creator's card.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000e9001', 'e9e9e9e9-0000-0000-0000-0000000e9001', 'post-on-biz@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000e9101', 'e9e9e9e9-0000-0000-0000-0000000e9101', 'post-on-cleo@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000e9001', 'Post On Ltd', 'Pola Post', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000e9101', 'Cleo Post', 'Lagos', 'Yaba', '{beauty-and-skincare}', true);
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000e9101', 'tiktok', 'cleopost', '1k_5k');

-- The column --------------------------------------------------------------------------------
select col_not_null('public', 'ugc_campaign_terms', 'post_on', 'post_on is not null');
select is(
  (select column_default from information_schema.columns
    where table_schema = 'public' and table_name = 'ugc_campaign_terms' and column_name = 'post_on'),
  '''{}''::text[]', 'post_on defaults to an empty list: delivery only');

-- A draft saved the old way (no post_on key) ------------------------------------------------------
create temp table post_on_payloads (k text primary key, shared jsonb not null, terms jsonb not null);
create temp table post_on_ids (k text primary key, id uuid not null);
grant all on post_on_payloads, post_on_ids to public;
insert into post_on_payloads (k, shared, terms)
values ('base',
  jsonb_build_object(
    'title', 'Post on launch', 'brief', 'A brief that is long enough for the checks.', 'guidelines', null,
    'niches', jsonb_build_array('beauty-and-skincare'), 'states', jsonb_build_array(),
    'price_kobo', 500000, 'places', 3,
    'applications_close_on', public.lagos_today() + 5, 'deliver_by', public.lagos_today() + 10,
    'content_style', 'review'),
  jsonb_build_object(
    'product', 'Shea body butter', 'objective', 'Show how it feels on dry skin',
    'content_format', 'video', 'usage_platforms', jsonb_build_array('tiktok'),
    'deliverables_per_creator', 1, 'script_mode', 'creator_writes',
    'rights_organic_social', true, 'rights_territory', 'nigeria',
    'samples_required', false));

set local role authenticated;
set local request.jwt.claims = '{"sub": "e9e9e9e9-0000-0000-0000-0000000e9001"}'; -- the business
select lives_ok(
  $$ insert into post_on_ids select 'base', public.save_ugc_campaign_draft(null, shared, terms) from post_on_payloads where k = 'base' $$,
  'a terms object with no post_on key still saves');
select is(
  public.get_own_ugc_campaign((select id from post_on_ids where k = 'base')) -> 'terms' -> 'post_on',
  '[]'::jsonb, 'and it reads back as no platforms');

-- Saving and reading back platforms ------------------------------------------------------------------
select lives_ok(
  $$ select public.save_ugc_campaign_draft((select id from post_on_ids where k = 'base'), shared,
       terms || '{"post_on": ["tiktok", "instagram"]}'::jsonb) from post_on_payloads where k = 'base' $$,
  'the same draft saves with two platforms to post on');
select is(
  public.get_own_ugc_campaign((select id from post_on_ids where k = 'base')) -> 'terms' -> 'post_on',
  '["tiktok", "instagram"]'::jsonb, 'the platforms come back in the order they were saved');

select lives_ok(
  $$ select public.save_ugc_campaign_draft((select id from post_on_ids where k = 'base'), shared,
       terms || '{"post_on": ["tiktok", "instagram", "youtube", "x"]}'::jsonb) from post_on_payloads where k = 'base' $$,
  'all four platforms are allowed');

select throws_ok(
  $$ select public.save_ugc_campaign_draft((select id from post_on_ids where k = 'base'), shared,
       terms || '{"post_on": ["tiktok", "facebook"]}'::jsonb) from post_on_payloads where k = 'base' $$,
  '23514', null, 'a platform outside the four is refused');
select throws_ok(
  $$ select public.save_ugc_campaign_draft((select id from post_on_ids where k = 'base'), shared,
       terms || '{"post_on": ["tiktok", "tiktok", "tiktok", "tiktok", "tiktok"]}'::jsonb) from post_on_payloads where k = 'base' $$,
  '23514', null, 'more than four entries are refused');
select throws_ok(
  $$ select public.save_ugc_campaign_draft((select id from post_on_ids where k = 'base'), shared,
       terms || '{"post_on": "tiktok"}'::jsonb) from post_on_payloads where k = 'base' $$,
  'P0001', 'ugc_terms_invalid', 'a post_on that is not a list is refused');
reset role;
select is((select post_on from public.ugc_campaign_terms where campaign_id = (select id from post_on_ids where k = 'base')),
  array['tiktok', 'instagram', 'youtube', 'x'], 'the refused saves changed nothing');

set local role authenticated;
set local request.jwt.claims = '{"sub": "e9e9e9e9-0000-0000-0000-0000000e9001"}';
select lives_ok(
  $$ select public.save_ugc_campaign_draft((select id from post_on_ids where k = 'base'), shared,
       terms || '{"post_on": ["tiktok", "instagram"]}'::jsonb) from post_on_payloads where k = 'base' $$,
  'the platforms can be changed while the campaign is a draft');
select lives_ok(
  $$ select public.save_ugc_campaign_draft((select id from post_on_ids where k = 'base'), shared, terms)
       from post_on_payloads where k = 'base' $$,
  'saving again without the key clears them');
reset role;
select is((select post_on from public.ugc_campaign_terms where campaign_id = (select id from post_on_ids where k = 'base')),
  '{}'::text[], 'a save with no post_on means delivery only');

-- The table's own check, for any writer -------------------------------------------------------------
select throws_ok(
  $$ update public.ugc_campaign_terms set post_on = array['facebook'] where campaign_id = (select id from post_on_ids where k = 'base') $$,
  '23514', null, 'the table refuses a platform outside the four');

-- Locked once the campaign leaves draft --------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "e9e9e9e9-0000-0000-0000-0000000e9001"}';
select lives_ok(
  $$ select public.save_ugc_campaign_draft((select id from post_on_ids where k = 'base'), shared,
       terms || '{"post_on": ["youtube"]}'::jsonb) from post_on_payloads where k = 'base' $$,
  'a last save before submitting');
select is(public.transition_campaign((select id from post_on_ids where k = 'base'), 'submit'),
  'pending_review'::public.campaign_status, 'the campaign is submitted');
reset role;
select throws_ok(
  $$ update public.ugc_campaign_terms set post_on = array['tiktok'] where campaign_id = (select id from post_on_ids where k = 'base') $$,
  '42501', 'UGC terms are locked once a campaign is submitted', 'post_on cannot change once the campaign is submitted');

-- Frozen in the agreement, and on the creator's card -----------------------------------------------------
insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                              niches, applications_close_on, deliver_by, published_at, approved_at, submitted_at)
values ('e9000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000e9001', 'open', 'ugc', 'Open post on',
        'A brief that is long enough for the checks.', 500000, 5, '{beauty-and-skincare}',
        public.lagos_today() + 5, public.lagos_today() + 10, now(), now(), now());
insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, deliverables_per_creator,
                                       script_mode, rights_organic_social, rights_territory, samples_required, post_on)
values ('e9000000-0000-0000-0000-000000000001', 'Shea body butter', 'Show how it feels', 'video', 1,
        'creator_writes', true, 'nigeria', false, array['tiktok', 'instagram']);

select is(
  (select public.campaign_card(k, '00000000-0000-0000-0000-0000000e9101') -> 'ugc' -> 'post_on'
     from public.campaigns k where k.id = 'e9000000-0000-0000-0000-000000000001'),
  '["tiktok", "instagram"]'::jsonb, 'the creator''s campaign card carries the platforms');

set local role authenticated;
set local request.jwt.claims = '{"sub": "e9e9e9e9-0000-0000-0000-0000000e9101"}'; -- Cleo
select lives_ok(
  $$ select public.apply_to_ugc_campaign('e9000000-0000-0000-0000-000000000001', 500000, null, '[]'::jsonb, true) $$,
  'a creator applies to the campaign');
reset role;
select is(
  (select u.terms -> 'post_on' from public.usage_agreements u
    where u.campaign_id = 'e9000000-0000-0000-0000-000000000001'),
  '["tiktok", "instagram"]'::jsonb, 'the agreement freezes the platforms the creator saw');

-- Changing the terms later does not reach the frozen agreement.
alter table public.ugc_campaign_terms disable trigger ugc_campaign_terms_guard;
update public.ugc_campaign_terms set post_on = '{}' where campaign_id = 'e9000000-0000-0000-0000-000000000001';
alter table public.ugc_campaign_terms enable trigger ugc_campaign_terms_guard;
select is(
  (select u.terms -> 'post_on' from public.usage_agreements u
    where u.campaign_id = 'e9000000-0000-0000-0000-000000000001'),
  '["tiktok", "instagram"]'::jsonb, 'the frozen agreement keeps what was accepted');

select * from finish();
rollback;
