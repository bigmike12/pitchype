-- Proves the UGC campaign type and terms (migration 20261220100050):
-- the type is one of two, UGC is fixed price, terms are checked, and both the
-- type and the terms are locked once a campaign leaves draft.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(57);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d6001', 'd6d6d6d6-0000-0000-0000-0000000d6001', 'ugc-terms-biz@example.com', 'business');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d6001', 'Ugc Terms Ltd', 'Ugo Terms', 'Lagos', 'Ikeja');

-- Two drafts: one plain influencer campaign, one that will carry UGC terms.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by)
values
  ('d6000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d6001', 'draft', 'Plain draft',
   'A brief that is long enough for the checks.', 500000, 1, public.lagos_today() + 5, public.lagos_today() + 10),
  ('d6000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d6001', 'draft', 'Ugc draft',
   'A brief that is long enough for the checks.', 500000, 1, public.lagos_today() + 5, public.lagos_today() + 10);

-- The type ----------------------------------------------------------------------------
select is((select campaign_type from public.campaigns where id = 'd6000000-0000-0000-0000-000000000001'),
  'influencer', 'a new campaign defaults to influencer');
select throws_ok(
  $$ update public.campaigns set campaign_type = 'brand' where id = 'd6000000-0000-0000-0000-000000000001' $$,
  '23514', null, 'a campaign type outside influencer and ugc is refused');

update public.campaigns set campaign_type = 'ugc' where id = 'd6000000-0000-0000-0000-000000000002';
select is((select campaign_type from public.campaigns where id = 'd6000000-0000-0000-0000-000000000002'),
  'ugc', 'a draft can become a ugc campaign');

select throws_like(
  $$ update public.campaigns
        set payment_model = 'per_click', cpc_kobo = 10000, destination_url = 'https://example.com/x'
      where id = 'd6000000-0000-0000-0000-000000000002' $$,
  '%campaigns_ugc_fixed_check%', 'a ugc campaign cannot be pay per click');
select lives_ok(
  $$ update public.campaigns
        set payment_model = 'per_click', cpc_kobo = 10000, destination_url = 'https://example.com/x'
      where id = 'd6000000-0000-0000-0000-000000000001' $$,
  'an influencer campaign can still be pay per click');

select ok(not has_column_privilege('authenticated', 'public.campaigns', 'campaign_type', 'insert'),
  'authenticated cannot insert campaign_type directly');
select ok(not has_column_privilege('authenticated', 'public.campaigns', 'campaign_type', 'update'),
  'authenticated cannot update campaign_type directly');

-- The terms ---------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, deliverables_per_creator,
                                            script_mode, rights_organic_social, rights_territory)
     values ('d6000000-0000-0000-0000-000000000002', 'Shea body butter', 'Show how it feels on dry skin',
             'video', 2, 'creator_writes', true, 'nigeria') $$,
  'a complete terms row is accepted');
select is((select rights_months from public.ugc_campaign_terms where campaign_id = 'd6000000-0000-0000-0000-000000000002'),
  null, 'rights_months null (no end date) is accepted');
select is((select rights_portfolio from public.ugc_campaign_terms where campaign_id = 'd6000000-0000-0000-0000-000000000002'),
  true, 'the creator may show the work in a portfolio by default');
select is((select samples_required from public.ugc_campaign_terms where campaign_id = 'd6000000-0000-0000-0000-000000000002'),
  true, 'sample links are required by default');

update public.ugc_campaign_terms set rights_months = 12
 where campaign_id = 'd6000000-0000-0000-0000-000000000002';
select is((select rights_months from public.ugc_campaign_terms where campaign_id = 'd6000000-0000-0000-0000-000000000002'),
  12::smallint, 'a listed duration is accepted');

select throws_ok(
  $$ update public.ugc_campaign_terms set rights_months = 5 where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'a duration that is not 3, 6, 12 or 24 months is refused');
select throws_ok(
  $$ update public.ugc_campaign_terms set deliverables_per_creator = 11 where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'more than 10 deliverables per creator is refused');
select throws_ok(
  $$ update public.ugc_campaign_terms set max_video_seconds = 4 where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'a video shorter than 5 seconds is refused');
select throws_ok(
  $$ update public.ugc_campaign_terms set rights_territory = 'mars' where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'an unknown territory is refused');
select throws_ok(
  $$ update public.ugc_campaign_terms set script_mode = 'provided', script = null where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'a provided script mode with no script is refused');
select throws_ok(
  $$ update public.ugc_campaign_terms set script = 'A script nobody asked for' where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'a script with a mode that does not provide one is refused');
select lives_ok(
  $$ update public.ugc_campaign_terms set script_mode = 'provided', script = 'Open on the jar, then pour.' where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  'a provided script mode with a script is accepted');
select throws_ok(
  $$ update public.ugc_campaign_terms set dos = array['a','b','c','d','e','f','g','h','i'] where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'more than 8 do points are refused');
select throws_ok(
  $$ update public.ugc_campaign_terms set donts = array[''] where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'an empty don''t point is refused');
select throws_ok(
  $$ update public.ugc_campaign_terms set rights_organic_social = false where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'a terms row with no usage right ticked is refused');
select throws_ok(
  $$ update public.ugc_campaign_terms set rights_organic_social = false, rights_repost_by_others = true
      where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'reposting by others alone is not one of the five usage rights');

-- Locked once the campaign leaves draft ---------------------------------------------------
update public.campaigns set content_style = 'review' where id = 'd6000000-0000-0000-0000-000000000002';
update public.campaigns set status = 'pending_review' where id = 'd6000000-0000-0000-0000-000000000002';
select throws_ok(
  $$ update public.campaigns set campaign_type = 'influencer' where id = 'd6000000-0000-0000-0000-000000000002' $$,
  '42501', 'the campaign type is locked once a campaign is submitted',
  'the campaign type cannot change once the campaign is submitted');
select lives_ok(
  $$ update public.campaigns set campaign_type = campaign_type where id = 'd6000000-0000-0000-0000-000000000002' $$,
  'writing the same type back on a submitted campaign is allowed');
select throws_ok(
  $$ update public.ugc_campaign_terms set rights_months = 24 where campaign_id = 'd6000000-0000-0000-0000-000000000002' $$,
  '42501', 'UGC terms are locked once a campaign is submitted', 'terms cannot change once the campaign is submitted');

-- Access --------------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.ugc_campaign_terms'::regclass),
  'row level security is on for the terms table');
select ok(not has_table_privilege('authenticated', 'public.ugc_campaign_terms', 'select')
      and not has_table_privilege('authenticated', 'public.ugc_campaign_terms', 'insert')
      and not has_table_privilege('authenticated', 'public.ugc_campaign_terms', 'update')
      and not has_table_privilege('anon', 'public.ugc_campaign_terms', 'select'),
  'authenticated and anon have no direct access to the terms table');

-- Saving a UGC draft (migration 20261220100100) -----------------------------------------------
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d6002', 'd6d6d6d6-0000-0000-0000-0000000d6002', 'ugc-trusted@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d6003', 'd6d6d6d6-0000-0000-0000-0000000d6003', 'ugc-other@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d6004', 'd6d6d6d6-0000-0000-0000-0000000d6004', 'ugc-admin@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000d6101', 'd6d6d6d6-0000-0000-0000-0000000d6101', 'ugc-creator@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d6002', 'Ugc Trusted Ltd', 'Tola Trust', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000d6003', 'Ugc Other Ltd', 'Obi Other', 'Oyo', 'Ibadan');

-- Ugc Trusted Ltd has had a campaign approved, so its next one can go live unreviewed.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, approved_at, published_at, submitted_at)
values ('d6000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-0000000d6002', 'open', 'Earlier approved',
        'A brief that is long enough for the checks.', 500000, 1, public.lagos_today() + 5, public.lagos_today() + 10,
        now(), now(), now());

-- An influencer draft with no deliverables, one with a platform and deliverable but no start date.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, content_style)
values
  ('d6000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000d6002', 'draft', 'Influencer no deliverables',
   'A brief that is long enough for the checks.', 500000, 1, public.lagos_today() + 5, public.lagos_today() + 10, 'review'),
  ('d6000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-0000000d6002', 'draft', 'Influencer no start',
   'A brief that is long enough for the checks.', 500000, 1, public.lagos_today() + 5, public.lagos_today() + 10, 'review');
insert into public.campaign_platforms (campaign_id, platform) values
  ('d6000000-0000-0000-0000-000000000011', 'instagram'), ('d6000000-0000-0000-0000-000000000012', 'instagram');
insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity) values
  ('d6000000-0000-0000-0000-000000000012', 1, 'instagram', 'reel', 1);

-- What the browser would send. Padding is there to prove it is trimmed.
create temp table ugc_payloads (k text primary key, shared jsonb not null, terms jsonb not null);
create temp table ugc_ids (k text primary key, id uuid not null);
grant all on ugc_payloads, ugc_ids to public;
insert into ugc_payloads (k, shared, terms)
select k,
  jsonb_build_object(
    'title', '  ' || t || '  ', 'brief', 'A brief that is long enough for the checks.', 'guidelines', null,
    'niches', jsonb_build_array('beauty-and-skincare'), 'states', jsonb_build_array('Lagos'),
    'price_kobo', 500000, 'places', 3,
    'applications_close_on', public.lagos_today() + 5, 'deliver_by', public.lagos_today() + 10,
    'content_style', 'review'),
  jsonb_build_object(
    'product', '  Shea body butter  ', 'objective', 'Show how it feels on dry skin',
    'content_format', 'video', 'usage_platforms', jsonb_build_array('tiktok', 'instagram'),
    'deliverables_per_creator', 2, 'talking_points', jsonb_build_array('  open on the jar  ', 'say the price'),
    'dos', jsonb_build_array(), 'donts', jsonb_build_array('no rival brands'),
    'script_mode', 'creator_writes', 'languages', jsonb_build_array('English'),
    'rights_organic_social', true, 'rights_territory', 'nigeria')
from (values ('base', 'Shea launch'), ('trusted', 'Trusted launch'), ('link', 'Link launch'), ('gone', 'Gone terms')) v (k, t);

set local role authenticated;
set local request.jwt.claims = '{"sub": "d6d6d6d6-0000-0000-0000-0000000d6001"}'; -- Ugo (business)
select lives_ok(
  $$ insert into ugc_ids select 'base', public.save_ugc_campaign_draft(null, shared, terms) from ugc_payloads where k = 'base' $$,
  'a business saves a new ugc draft');
reset role;

select is((select campaign_type from public.campaigns where id = (select id from ugc_ids where k = 'base')),
  'ugc', 'the saved campaign is a ugc campaign');
select is((select title from public.campaigns where id = (select id from ugc_ids where k = 'base')),
  'Shea launch', 'the title is trimmed');
select is((select business_id from public.campaigns where id = (select id from ugc_ids where k = 'base')),
  '00000000-0000-0000-0000-0000000d6001'::uuid, 'the campaign belongs to the caller');
select is((select count(*)::integer from public.campaign_platforms where campaign_id = (select id from ugc_ids where k = 'base')),
  0, 'a ugc draft has no platform rows');
select is((select count(*)::integer from public.campaign_deliverables where campaign_id = (select id from ugc_ids where k = 'base')),
  0, 'a ugc draft has no deliverable rows');
select is((select product from public.ugc_campaign_terms where campaign_id = (select id from ugc_ids where k = 'base')),
  'Shea body butter', 'the terms row is written, trimmed');
select is((select talking_points from public.ugc_campaign_terms where campaign_id = (select id from ugc_ids where k = 'base')),
  array['open on the jar', 'say the price'], 'every point is trimmed and keeps its order');

-- Updating the same draft
set local role authenticated;
set local request.jwt.claims = '{"sub": "d6d6d6d6-0000-0000-0000-0000000d6001"}';
select lives_ok(
  $$ select public.save_ugc_campaign_draft((select id from ugc_ids where k = 'base'),
       shared || '{"title": "Shea launch two", "places": 5}'::jsonb,
       terms || '{"product": "Shea soap", "rights_months": 12}'::jsonb)
     from ugc_payloads where k = 'base' $$,
  'the same draft can be saved again');
reset role;
select is((select array[title, places::text] from public.campaigns where id = (select id from ugc_ids where k = 'base')),
  array['Shea launch two', '5'], 'the shared fields changed');
select is((select array[product, rights_months::text] from public.ugc_campaign_terms where campaign_id = (select id from ugc_ids where k = 'base')),
  array['Shea soap', '12'], 'the terms changed');
select is((select count(*)::integer from public.ugc_campaign_terms where campaign_id = (select id from ugc_ids where k = 'base')),
  1, 'still one terms row, on the same campaign');

-- Refusals
set local role authenticated;
set local request.jwt.claims = '{"sub": "d6d6d6d6-0000-0000-0000-0000000d6001"}';
select throws_ok(
  $$ select public.save_ugc_campaign_draft('d6000000-0000-0000-0000-000000000001', shared, terms) from ugc_payloads where k = 'base' $$,
  'P0001', 'wrong_campaign_type', 'an influencer campaign cannot be saved as ugc');
select throws_ok(
  $$ select public.save_ugc_campaign_draft('d6000000-0000-0000-0000-000000000002', shared, terms) from ugc_payloads where k = 'base' $$,
  'P0002', 'no draft campaign with that id', 'a campaign that is not a draft is refused');
select throws_ok(
  $$ select public.save_ugc_campaign_draft('d6000000-0000-0000-0000-0000000000ff', shared, terms) from ugc_payloads where k = 'base' $$,
  'P0002', 'no draft campaign with that id', 'an unknown id is refused');
select throws_ok(
  $$ select public.save_ugc_campaign_draft(null, shared, terms || '{"dos": ["  "]}'::jsonb) from ugc_payloads where k = 'base' $$,
  'P0001', 'ugc_terms_invalid', 'a point that is empty after trimming is refused');
select throws_ok(
  $$ select public.save_ugc_campaign_draft(null, shared || '{"title": "Rights probe"}'::jsonb,
       terms || '{"rights_organic_social": false}'::jsonb) from ugc_payloads where k = 'base' $$,
  '23514', null, 'terms with no usage right ticked are refused');
reset role;
select is((select count(*)::integer from public.campaigns where title = 'Rights probe'), 0,
  'a refused save leaves no half-made campaign behind');

set local role authenticated;
set local request.jwt.claims = '{"sub": "d6d6d6d6-0000-0000-0000-0000000d6003"}'; -- another business
select throws_ok(
  $$ select public.save_ugc_campaign_draft((select id from ugc_ids where k = 'base'), shared, terms) from ugc_payloads where k = 'base' $$,
  'P0002', 'no draft campaign with that id', 'another business''s draft is refused');
set local request.jwt.claims = '{"sub": "d6d6d6d6-0000-0000-0000-0000000d6101"}'; -- a creator
select throws_ok(
  $$ select public.save_ugc_campaign_draft(null, shared, terms) from ugc_payloads where k = 'base' $$,
  '42501', null, 'a creator cannot save a ugc draft');
reset role;
select is((select title from public.campaigns where id = (select id from ugc_ids where k = 'base')),
  'Shea launch two', 'the refused calls changed nothing');

-- Submitting
set local role authenticated;
set local request.jwt.claims = '{"sub": "d6d6d6d6-0000-0000-0000-0000000d6001"}';
select is(public.transition_campaign((select id from ugc_ids where k = 'base'), 'submit'),
  'pending_review'::public.campaign_status,
  'a ugc campaign with no platforms or dates is submitted, and waits for review for a business with no approved campaign');
reset role;
select is((select count(*)::integer from public.campaign_checkpoints where campaign_id = (select id from ugc_ids where k = 'base')),
  0, 'submitting a ugc campaign makes no checkpoints');

set local role authenticated;
set local request.jwt.claims = '{"sub": "d6d6d6d6-0000-0000-0000-0000000d6002"}'; -- trusted business
insert into ugc_ids select 'trusted', public.save_ugc_campaign_draft(null, shared, terms) from ugc_payloads where k = 'trusted';
insert into ugc_ids select 'link', public.save_ugc_campaign_draft(null, shared, terms) from ugc_payloads where k = 'link';
insert into ugc_ids select 'gone', public.save_ugc_campaign_draft(null, shared, terms) from ugc_payloads where k = 'gone';
select is(public.transition_campaign((select id from ugc_ids where k = 'trusted'), 'submit'),
  'open'::public.campaign_status, 'a trusted business''s ugc campaign with no attachments goes live');
reset role;

insert into public.campaign_links (campaign_id, position, url)
  values ((select id from ugc_ids where k = 'link'), 1, 'https://example.com/brief');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d6d6d6d6-0000-0000-0000-0000000d6002"}';
select is(public.transition_campaign((select id from ugc_ids where k = 'link'), 'submit'),
  'pending_review'::public.campaign_status, 'a ugc campaign with an attachment link waits for review');
reset role;

delete from public.ugc_campaign_terms where campaign_id = (select id from ugc_ids where k = 'gone');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d6d6d6d6-0000-0000-0000-0000000d6002"}';
select throws_ok(
  $$ select public.transition_campaign((select id from ugc_ids where k = 'gone'), 'submit') $$,
  'P0001', 'ugc_terms_incomplete', 'a ugc campaign with no terms cannot be submitted');
-- Influencer campaigns are unchanged
select throws_ok(
  $$ select public.transition_campaign('d6000000-0000-0000-0000-000000000011', 'submit') $$,
  '22023', 'every platform needs at least one deliverable', 'an influencer campaign still needs a deliverable on each platform');
select throws_ok(
  $$ select public.transition_campaign('d6000000-0000-0000-0000-000000000012', 'submit') $$,
  'P0001', 'timeline_required', 'an influencer campaign still needs its dates');
reset role;

-- An admin can approve a ugc campaign with no dates
set local role authenticated;
set local request.jwt.claims = '{"sub": "d6d6d6d6-0000-0000-0000-0000000d6004"}'; -- admin
select is(public.transition_campaign((select id from ugc_ids where k = 'base'), 'approve'),
  'open'::public.campaign_status, 'an admin approves a ugc campaign that has no start date');
reset role;

select * from finish();
rollback;
