-- Proves a UGC campaign keeps its own shape (migration 20261220100800): no
-- checkpoints, final requirements, destination link, platform rows or
-- deliverable rows, whoever writes them, and that an influencer campaign still
-- takes all of them. Also that usage_agreements is append-only for every role.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(26);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d9001', 'd9d9d9d9-0000-0000-0000-0000000d9001', 'shape-biz@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d9101', 'd9d9d9d9-0000-0000-0000-0000000d9101', 'shape-creator@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d9001', 'Shape Ltd', 'Shay Pe', 'Lagos', 'Ikeja');

-- A UGC draft, an influencer draft and an open UGC campaign for the agreement.
insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                              applications_close_on, deliver_by)
values
  ('d9000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d9001', 'draft', 'ugc', 'Shape ugc draft',
   'A brief that is long enough for the checks.', 500000, 1, public.lagos_today() + 5, public.lagos_today() + 10),
  ('d9000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d9001', 'draft', 'influencer', 'Shape influencer draft',
   'A brief that is long enough for the checks.', 500000, 1, public.lagos_today() + 5, public.lagos_today() + 10);
insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, approved_at, submitted_at)
values
  ('d9000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000d9001', 'open', 'ugc', 'Shape ugc open',
   'A brief that is long enough for the checks.', 500000, 1, public.lagos_today() + 5, public.lagos_today() + 10,
   now(), now(), now());

-- Direct writes, any role -------------------------------------------------------------
select throws_like(
  $$ update public.campaigns set final_requirements = '{content_links}' where id = 'd9000000-0000-0000-0000-000000000001' $$,
  '%campaigns_ugc_shape_check%', 'final requirements on a ugc campaign are refused');
select throws_like(
  $$ update public.campaigns
        set checkpoints_enabled = true, checkpoint_interval_days = 7, checkpoint_evidence = '{progress_update}'
      where id = 'd9000000-0000-0000-0000-000000000001' $$,
  '%campaigns_ugc_shape_check%', 'checkpoints on a ugc campaign are refused');
select throws_like(
  $$ update public.campaigns set destination_url = 'https://example.com/shop' where id = 'd9000000-0000-0000-0000-000000000001' $$,
  '%campaigns_ugc_shape_check%', 'a destination link on a ugc campaign is refused');
select throws_like(
  $$ insert into public.campaigns (business_id, campaign_type, title, brief, price_kobo, places,
                                   applications_close_on, deliver_by, final_requirements)
     values ('00000000-0000-0000-0000-0000000d9001', 'ugc', 'Born with requirements',
             'A brief that is long enough for the checks.', 500000, 1,
             public.lagos_today() + 5, public.lagos_today() + 10, '{final_report}') $$,
  '%campaigns_ugc_shape_check%', 'a ugc campaign cannot be inserted with final requirements');

select throws_ok(
  $$ insert into public.campaign_platforms (campaign_id, platform) values ('d9000000-0000-0000-0000-000000000001', 'tiktok') $$,
  'P0001', 'wrong_campaign_type', 'a platform row on a ugc campaign is refused');
select throws_ok(
  $$ insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
     values ('d9000000-0000-0000-0000-000000000001', 1, 'tiktok', 'video', 1) $$,
  'P0001', 'wrong_campaign_type', 'a deliverable row on a ugc campaign is refused');

-- The owning business, under row level security: the column grants are real ----------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d9d9d9d9-0000-0000-0000-0000000d9001"}';

select throws_like(
  $$ update public.campaigns set final_requirements = '{content_links}' where id = 'd9000000-0000-0000-0000-000000000001' $$,
  '%campaigns_ugc_shape_check%', 'the owner cannot set final requirements on its ugc draft');
select throws_like(
  $$ update public.campaigns
        set checkpoints_enabled = true, checkpoint_interval_days = 7, checkpoint_evidence = '{progress_update}'
      where id = 'd9000000-0000-0000-0000-000000000001' $$,
  '%campaigns_ugc_shape_check%', 'the owner cannot turn checkpoints on for its ugc draft');
select throws_like(
  $$ update public.campaigns set destination_url = 'https://example.com/shop' where id = 'd9000000-0000-0000-0000-000000000001' $$,
  '%campaigns_ugc_shape_check%', 'the owner cannot add a destination link to its ugc draft');
select throws_ok(
  $$ insert into public.campaign_platforms (campaign_id, platform) values ('d9000000-0000-0000-0000-000000000001', 'tiktok') $$,
  'P0001', 'wrong_campaign_type', 'the owner cannot add a platform to its ugc draft');
select throws_ok(
  $$ insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
     values ('d9000000-0000-0000-0000-000000000001', 1, 'tiktok', 'video', 1) $$,
  'P0001', 'wrong_campaign_type', 'the owner cannot add a deliverable to its ugc draft');

-- An influencer campaign still takes all of it
select lives_ok(
  $$ update public.campaigns set final_requirements = '{content_links}' where id = 'd9000000-0000-0000-0000-000000000002' $$,
  'an influencer draft takes final requirements');
select lives_ok(
  $$ update public.campaigns
        set checkpoints_enabled = true, checkpoint_interval_days = 7, checkpoint_evidence = '{progress_update}'
      where id = 'd9000000-0000-0000-0000-000000000002' $$,
  'an influencer draft takes checkpoints');
select lives_ok(
  $$ update public.campaigns set destination_url = 'https://example.com/shop' where id = 'd9000000-0000-0000-0000-000000000002' $$,
  'an influencer draft takes a destination link');
select lives_ok(
  $$ insert into public.campaign_platforms (campaign_id, platform) values ('d9000000-0000-0000-0000-000000000002', 'tiktok') $$,
  'an influencer draft takes a platform');
select lives_ok(
  $$ insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
     values ('d9000000-0000-0000-0000-000000000002', 1, 'tiktok', 'video', 1) $$,
  'an influencer draft takes a deliverable');

reset role;

-- usage_agreements is append-only ------------------------------------------------------
insert into public.applications (id, campaign_id, creator_id, status)
values ('d9a00000-0000-0000-0000-000000000001', 'd9000000-0000-0000-0000-000000000003',
        '00000000-0000-0000-0000-0000000d9101', 'submitted');
insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, deliverables_per_creator,
                                       script_mode, rights_organic_social, rights_territory, rights_months)
values ('d9000000-0000-0000-0000-000000000003', 'Shea body butter', 'Show how it feels', 'video', 2,
        'creator_writes', true, 'nigeria', 12);
insert into public.usage_agreements (application_id, campaign_id, creator_id, terms)
select a.id, a.campaign_id, a.creator_id, to_jsonb(t)
  from public.applications a join public.ugc_campaign_terms t on t.campaign_id = a.campaign_id
 where a.id = 'd9a00000-0000-0000-0000-000000000001';

select throws_ok(
  $$ update public.usage_agreements set accepted_at = now() - interval '1 year' $$,
  'P0001', 'usage_agreements_append_only', 'an agreement cannot be updated, even by the table owner');
select throws_ok(
  $$ delete from public.usage_agreements $$,
  'P0001', 'usage_agreements_append_only', 'an agreement cannot be deleted, even by the table owner');
select throws_ok(
  $$ truncate public.usage_agreements $$,
  'P0001', 'usage_agreements_append_only', 'the table cannot be truncated, even by its owner');
select throws_ok(
  $$ delete from public.applications where id = 'd9a00000-0000-0000-0000-000000000001' $$,
  'P0001', 'usage_agreements_append_only',
  'deleting an application that has an agreement is refused: the cascade reaches the row trigger');
select is((select count(*)::integer from public.usage_agreements), 1, 'the agreement is still there');

set local role service_role;
select throws_ok(
  $$ update public.usage_agreements set accepted_at = now() $$,
  '42501', null, 'the service role has no update grant on agreements');
select throws_ok(
  $$ delete from public.usage_agreements $$,
  '42501', null, 'the service role has no delete grant on agreements');
select throws_ok(
  $$ truncate public.usage_agreements $$,
  '42501', null, 'the service role has no truncate grant on agreements');
select lives_ok(
  $$ insert into public.usage_agreements (application_id, campaign_id, creator_id, terms)
     values ('d9a00000-0000-0000-0000-000000000001', 'd9000000-0000-0000-0000-000000000003',
             '00000000-0000-0000-0000-0000000d9101', '{}'::jsonb)
     on conflict (application_id) do nothing $$,
  'the service role can still insert, and a repeat does nothing');
reset role;
select is((select terms ->> 'product' from public.usage_agreements), 'Shea body butter',
  'the first frozen terms are untouched');

select * from finish();
rollback;
