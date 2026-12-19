-- Proves the UGC campaign type and terms (migration 20261220100000):
-- the type is one of two, UGC is fixed price, terms are checked, and both the
-- type and the terms are locked once a campaign leaves draft.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(27);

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
  '42501', null, 'the campaign type cannot change once the campaign is submitted');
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

select * from finish();
rollback;
