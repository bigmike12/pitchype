-- Proves the cap added by migration 20261222100450: a UGC campaign that asks
-- creators to also post (post_on set) can ask for at most 9 pieces per creator,
-- so a final submission's piece links plus a live post link fit in the 10 links a
-- submission allows. With no live posting, 10 pieces is still fine, and a draft
-- saved the old way (no post_on key) still saves.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000e9301', 'e9e9e9e9-0000-0000-0000-0000000e9301', 'post-limit-biz@example.com', 'business');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000e9301', 'Post Limit Ltd', 'Pola Limit', 'Lagos', 'Ikeja');

create temp table limit_payloads (k text primary key, shared jsonb not null, terms jsonb not null);
create temp table limit_ids (k text primary key, id uuid not null);
grant all on limit_payloads, limit_ids to public;
insert into limit_payloads (k, shared, terms)
values ('base',
  jsonb_build_object(
    'title', 'Post limit launch', 'brief', 'A brief that is long enough for the checks.', 'guidelines', null,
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
set local request.jwt.claims = '{"sub": "e9e9e9e9-0000-0000-0000-0000000e9301"}';

select lives_ok(
  $$ insert into limit_ids select 'base', public.save_ugc_campaign_draft(null, shared, terms) from limit_payloads where k = 'base' $$,
  'a terms object with no post_on key still saves');

select throws_ok(
  $$ select public.save_ugc_campaign_draft((select id from limit_ids where k = 'base'), shared,
       terms || '{"post_on": ["tiktok"], "deliverables_per_creator": 10}'::jsonb) from limit_payloads where k = 'base' $$,
  '23514', null, 'post_on set with 10 pieces is refused');
select lives_ok(
  $$ select public.save_ugc_campaign_draft((select id from limit_ids where k = 'base'), shared,
       terms || '{"post_on": ["tiktok", "instagram"], "deliverables_per_creator": 9}'::jsonb) from limit_payloads where k = 'base' $$,
  'post_on set with 9 pieces is accepted');
select lives_ok(
  $$ select public.save_ugc_campaign_draft((select id from limit_ids where k = 'base'), shared,
       terms || '{"deliverables_per_creator": 10}'::jsonb) from limit_payloads where k = 'base' $$,
  '10 pieces with no post_on is accepted');
select throws_ok(
  $$ select public.save_ugc_campaign_draft((select id from limit_ids where k = 'base'), shared,
       terms || '{"post_on": ["x"], "deliverables_per_creator": 10}'::jsonb) from limit_payloads where k = 'base' $$,
  '23514', null, 'turning posting on while the draft holds 10 pieces is refused');

reset role;
select is(
  (select deliverables_per_creator::int from public.ugc_campaign_terms where campaign_id = (select id from limit_ids where k = 'base')),
  10, 'the refused save changed nothing');
select throws_ok(
  $$ update public.ugc_campaign_terms set post_on = array['tiktok'] where campaign_id = (select id from limit_ids where k = 'base') $$,
  '23514', null, 'the table refuses it for any writer too');
select ok(
  not exists (select 1 from public.ugc_campaign_terms where cardinality(post_on) > 0 and deliverables_per_creator > 9),
  'no row breaks the rule');

select * from finish();
rollback;
