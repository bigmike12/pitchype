-- Proves applying to a UGC campaign (migration 20261220100300): the creator's
-- acceptance of the usage terms is recorded with the application and frozen,
-- sample links are checked, plain apply_to_campaign() cannot skip the
-- agreement, nobody but the hire's two people and admins reads it, and the
-- licence state follows how the hire settled.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(65);

-- People: business A owns the campaigns, business B is a stranger, an admin,
-- three listed creators (Cleo applies, Dara is a stranger, Eze is unverified
-- when identity checks are switched on) and creators who only hold hires.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d8001', 'd8d8d8d8-0000-0000-0000-0000000d8001', 'agr-biz-a@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d8002', 'd8d8d8d8-0000-0000-0000-0000000d8002', 'agr-biz-b@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d8003', 'd8d8d8d8-0000-0000-0000-0000000d8003', 'agr-admin@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000d8101', 'd8d8d8d8-0000-0000-0000-0000000d8101', 'agr-cleo@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d8102', 'd8d8d8d8-0000-0000-0000-0000000d8102', 'agr-dara@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d8103', 'd8d8d8d8-0000-0000-0000-0000000d8103', 'agr-eze@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d8111', 'd8d8d8d8-0000-0000-0000-0000000d8111', 'agr-h1@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d8112', 'd8d8d8d8-0000-0000-0000-0000000d8112', 'agr-h2@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d8113', 'd8d8d8d8-0000-0000-0000-0000000d8113', 'agr-h3@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d8114', 'd8d8d8d8-0000-0000-0000-0000000d8114', 'agr-h4@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d8115', 'd8d8d8d8-0000-0000-0000-0000000d8115', 'agr-h5@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d8116', 'd8d8d8d8-0000-0000-0000-0000000d8116', 'agr-h6@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d8117', 'd8d8d8d8-0000-0000-0000-0000000d8117', 'agr-h7@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d8001', 'Agreement A Ltd', 'Ada Agree', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000d8002', 'Agreement B Ltd', 'Bayo Agree', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000d8101', 'Cleo Agree', 'Lagos', 'Yaba', '{beauty-and-skincare}', true),
  ('00000000-0000-0000-0000-0000000d8102', 'Dara Agree', 'Lagos', 'Yaba', '{beauty-and-skincare}', true),
  ('00000000-0000-0000-0000-0000000d8103', 'Eze Agree', 'Lagos', 'Yaba', '{beauty-and-skincare}', true);
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000d8101', 'tiktok', 'cleoagree', '1k_5k'),
  ('00000000-0000-0000-0000-0000000d8102', 'tiktok', 'daraagree', '1k_5k'),
  ('00000000-0000-0000-0000-0000000d8103', 'tiktok', 'ezeagree', '1k_5k');

-- U1 asks for samples, U2 does not, U3 is for the lapse, U4 and U5 carry hires
-- (12 and no-end rights are set below; U4 is 6 months), I1 is an influencer campaign.
insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                              niches, applications_close_on, deliver_by, published_at, approved_at, submitted_at)
select ('d8000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-0000000d8001', 'open',
       case when n = 6 then 'influencer' else 'ugc' end,
       'Agreement campaign ' || n, 'A brief that is long enough for the checks.', 500000, 5,
       '{beauty-and-skincare}', public.lagos_today() + 5, public.lagos_today() + 10, now(), now(), now()
  from generate_series(1, 6) n;
-- 1 = U1, 2 = U2, 3 = U3, 4 = U4 (6 months), 5 = U5 (no end), 6 = I1 (influencer).
insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, deliverables_per_creator,
                                       script_mode, rights_organic_social, rights_paid_ads, rights_territory,
                                       rights_months, samples_required)
values
  ('d8000000-0000-0000-0000-000000000001', 'Shea body butter', 'Show how it feels', 'video', 2, 'creator_writes', true, true, 'nigeria', 12, true),
  ('d8000000-0000-0000-0000-000000000002', 'Shea body butter', 'Show how it feels', 'video', 2, 'creator_writes', true, false, 'africa', 12, false),
  ('d8000000-0000-0000-0000-000000000003', 'Shea body butter', 'Show how it feels', 'video', 2, 'creator_writes', true, false, 'nigeria', 6, false),
  ('d8000000-0000-0000-0000-000000000004', 'Shea body butter', 'Show how it feels', 'video', 2, 'creator_writes', true, false, 'nigeria', 6, false),
  ('d8000000-0000-0000-0000-000000000005', 'Shea body butter', 'Show how it feels', 'video', 2, 'creator_writes', true, false, 'worldwide', null, false);

-- Table and function access --------------------------------------------------------------
select ok(
  (select relrowsecurity from pg_class where oid = 'public.application_samples'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.usage_agreements'::regclass),
  'row level security is on for both new tables');
select ok(
  not has_table_privilege('authenticated', 'public.application_samples', 'select')
  and not has_table_privilege('authenticated', 'public.application_samples', 'insert')
  and not has_table_privilege('authenticated', 'public.usage_agreements', 'select')
  and not has_table_privilege('authenticated', 'public.usage_agreements', 'insert')
  and not has_table_privilege('authenticated', 'public.usage_agreements', 'update')
  and not has_table_privilege('anon', 'public.application_samples', 'select')
  and not has_table_privilege('anon', 'public.usage_agreements', 'select'),
  'no client role has a grant on either table');
select ok(
  not has_function_privilege('anon', 'public.apply_to_ugc_campaign(uuid, bigint, text, jsonb, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.apply_to_ugc_campaign(uuid, bigint, text, jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.hire_usage_agreement(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.hire_usage_agreement(uuid)', 'execute'),
  'both functions are for signed-in people only');
select ok(
  (select t.tgdeferrable and t.tginitdeferred from pg_trigger t
    where t.tgrelid = 'public.applications'::regclass and t.tgname = 'applications_ugc_agreement_required'),
  'the agreement check is a deferred constraint trigger on applications');

-- Applying -------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8101"}'; -- Cleo

select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, null,
       '[{"url": "https://www.tiktok.com/@cleoagree/video/1"}]'::jsonb, false) $$,
  'P0001', 'usage_terms_not_accepted', 'applying without ticking the usage terms is refused');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000006', 500000, null,
       '[{"url": "https://www.tiktok.com/@cleoagree/video/1"}]'::jsonb, true) $$,
  'P0001', 'wrong_campaign_type', 'an influencer campaign cannot be applied to this way');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-0000000000ff', 500000, null, '[]'::jsonb, true) $$,
  'P0001', 'campaign_closed', 'a campaign that does not exist is answered like a closed one');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, null, '[]'::jsonb, true) $$,
  'P0001', 'samples_required', 'a campaign that asks for samples refuses none');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, null, null, true) $$,
  'P0001', 'samples_required', 'null sample links count as none');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, null,
       '[{"url":"https://a.example/1"},{"url":"https://a.example/2"},{"url":"https://a.example/3"},{"url":"https://a.example/4"}]'::jsonb, true) $$,
  'P0001', 'samples_invalid', 'four sample links are refused');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, null,
       '[{"url":"http://a.example/1"}]'::jsonb, true) $$,
  'P0001', 'samples_invalid', 'a link that is not https is refused');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, null,
       '{"url":"https://a.example/1"}'::jsonb, true) $$,
  'P0001', 'samples_invalid', 'sample links that are not a list are refused');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, null,
       jsonb_build_array(jsonb_build_object('url', 'https://a.example/' || repeat('x', 490))), true) $$,
  'P0001', 'samples_invalid', 'a link over 500 characters is refused');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, null,
       jsonb_build_array(jsonb_build_object('url', 'https://a.example/1', 'caption', repeat('c', 101))), true) $$,
  'P0001', 'samples_invalid', 'a caption over 100 characters is refused');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, null,
       '[{"caption":"no link"}]'::jsonb, true) $$,
  'P0001', 'samples_invalid', 'a sample without a link is refused');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, null,
       '["https://a.example/1"]'::jsonb, true) $$,
  'P0001', 'samples_invalid', 'a sample that is not an object is refused');

select lives_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000001', 500000, 'I would love to make this.',
       '[{"url":"https://www.tiktok.com/@cleoagree/video/1","caption":"A skincare review"},{"url":"https://www.instagram.com/reel/abc/"}]'::jsonb, true) $$,
  'a creator who ticks the terms applies with two samples');

reset role;
select is((select count(*)::integer from public.applications
            where campaign_id = 'd8000000-0000-0000-0000-000000000001' and creator_id = '00000000-0000-0000-0000-0000000d8101'),
  1, 'one application was made');
select is((select array_agg(position::integer order by position) from public.application_samples s
             join public.applications a on a.id = s.application_id
            where a.campaign_id = 'd8000000-0000-0000-0000-000000000001'),
  array[1, 2], 'two samples at positions 1 and 2');
select is((select s.caption from public.application_samples s join public.applications a on a.id = s.application_id
            where a.campaign_id = 'd8000000-0000-0000-0000-000000000001' and s.position = 1),
  'A skincare review', 'a caption is kept');
select is((select s.caption from public.application_samples s join public.applications a on a.id = s.application_id
            where a.campaign_id = 'd8000000-0000-0000-0000-000000000001' and s.position = 2),
  null, 'a missing caption stays empty');
select is((select count(*)::integer from public.usage_agreements
            where campaign_id = 'd8000000-0000-0000-0000-000000000001'),
  1, 'one usage agreement was recorded');
select is((select u.terms from public.usage_agreements u where u.campaign_id = 'd8000000-0000-0000-0000-000000000001'),
  (select to_jsonb(t) from public.ugc_campaign_terms t where t.campaign_id = 'd8000000-0000-0000-0000-000000000001'),
  'the agreement holds the campaign terms as they were');
select is((select u.creator_id from public.usage_agreements u where u.campaign_id = 'd8000000-0000-0000-0000-000000000001'),
  '00000000-0000-0000-0000-0000000d8101'::uuid, 'the agreement names the creator who applied');
select is((select u.application_id from public.usage_agreements u where u.campaign_id = 'd8000000-0000-0000-0000-000000000001'),
  (select a.id from public.applications a where a.campaign_id = 'd8000000-0000-0000-0000-000000000001'),
  'the agreement belongs to that application');
select is((select count(*)::integer from public.notifications
            where kind = 'application_received' and user_id = '00000000-0000-0000-0000-0000000d8001'),
  1, 'the business was told about the application as with a plain apply');

set constraints all immediate;
select pass('with the deferred check run now, the finished application commits');
set constraints all deferred;

-- A campaign that does not ask for samples takes none.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8101"}'; -- Cleo
select lives_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000002', 500000, null, '[]'::jsonb, true) $$,
  'no samples are needed when the campaign does not ask for them');
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000002', 500000, null, '[]'::jsonb, true) $$,
  'P0001', 'already_applied', 'applying twice is still refused as for any campaign');

-- The identity gate and the rest of apply_to_campaign still run -------------------------
reset role;
update public.identity_settings set checks_required = true;
set local role authenticated;
set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8103"}'; -- Eze, unverified
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000002', 500000, null, '[]'::jsonb, true) $$,
  'P0001', 'identity_required', 'an unverified creator is refused when identity checks are on');
reset role;
update public.identity_settings set checks_required = false;
set local role authenticated;
set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8101"}'; -- Cleo
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000002', 150000, null, '[]'::jsonb, true) $$,
  'P0001', 'price_invalid', 'a price below the minimum is refused by the same checks as a plain apply');
set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8001"}'; -- a business
select throws_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000002', 500000, null, '[]'::jsonb, true) $$,
  '42501', null, 'only creators apply');

-- The bypass: plain apply_to_campaign() on a UGC campaign -----------------------------
set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8102"}'; -- Dara
select throws_ok(
  $$ select public.apply_to_campaign('d8000000-0000-0000-0000-000000000001', 500000, null);
     set constraints all immediate $$,
  'P0001', 'usage_terms_not_accepted', 'plain apply_to_campaign() on a UGC campaign cannot commit without a usage agreement');
select lives_ok(
  $$ select public.apply_to_campaign('d8000000-0000-0000-0000-000000000006', 500000, null);
     set constraints all immediate;
     set constraints all deferred $$,
  'the same plain call on an influencer campaign commits');

-- Lapse and apply again -----------------------------------------------------------------
set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8101"}'; -- Cleo
select lives_ok(
  $$ select public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000003', 500000, null, '[{"url":"https://a.example/first"}]'::jsonb, true) $$,
  'Cleo applies to the campaign that will lapse');
reset role;
-- Back-date the acceptance so keeping the first time is visible (inside one
-- transaction now() never moves). The table is append-only, so the guard is
-- switched off for this one set-up statement only.
alter table public.usage_agreements disable trigger usage_agreements_append_only;
update public.usage_agreements set accepted_at = now() - interval '2 days'
 where campaign_id = 'd8000000-0000-0000-0000-000000000003';
alter table public.usage_agreements enable always trigger usage_agreements_append_only;
update public.applications set status = 'approved'
 where campaign_id = 'd8000000-0000-0000-0000-000000000003';
insert into public.engagements (application_id, campaign_id, business_id, creator_id, status, agreed_price_kobo,
                                pay_by, cancelled_at, cancel_reason)
select a.id, a.campaign_id, '00000000-0000-0000-0000-0000000d8001', a.creator_id, 'cancelled', 500000,
       now() - interval '1 hour', now(), 'payment_expired'
  from public.applications a where a.campaign_id = 'd8000000-0000-0000-0000-000000000003';
create temp table lapse_before as
  select a.id as application_id, u.accepted_at, u.terms, e.id as engagement_id
    from public.applications a join public.usage_agreements u on u.application_id = a.id
    join public.engagements e on e.application_id = a.id
   where a.campaign_id = 'd8000000-0000-0000-0000-000000000003';
grant select on lapse_before to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8101"}'; -- Cleo
select is(
  public.apply_to_ugc_campaign('d8000000-0000-0000-0000-000000000003', 600000, 'Back again',
    '[{"url":"https://a.example/second"},{"url":"https://a.example/third"}]'::jsonb, true),
  (select application_id from lapse_before),
  'applying again after a lapse reuses the same application');
reset role;
select is((select accepted_at from public.usage_agreements where application_id = (select application_id from lapse_before)),
  (select accepted_at from lapse_before), 'the first acceptance time is kept');
select is((select terms from public.usage_agreements where application_id = (select application_id from lapse_before)),
  (select terms from lapse_before), 'the first frozen terms are kept');
select is((select count(*)::integer from public.usage_agreements where application_id = (select application_id from lapse_before)),
  1, 'still one agreement');
select is((select array_agg(url order by position) from public.application_samples where application_id = (select application_id from lapse_before)),
  array['https://a.example/second', 'https://a.example/third'], 'the samples are replaced by the new ones');
select is((select status::text from public.applications where id = (select application_id from lapse_before)),
  'submitted', 'the application is waiting for a decision again');

-- Who can read what ---------------------------------------------------------------------
-- Hires: H1..H7 on campaigns U4 (6 months) and U5 (no end), I1 for the influencer hire.
insert into public.applications (id, campaign_id, creator_id, status) values
  ('d8a00000-0000-0000-0000-000000000001', 'd8000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000d8111', 'approved'),
  ('d8a00000-0000-0000-0000-000000000002', 'd8000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000d8112', 'approved'),
  ('d8a00000-0000-0000-0000-000000000003', 'd8000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000d8113', 'approved'),
  ('d8a00000-0000-0000-0000-000000000004', 'd8000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000d8114', 'approved'),
  ('d8a00000-0000-0000-0000-000000000005', 'd8000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000d8115', 'approved'),
  ('d8a00000-0000-0000-0000-000000000006', 'd8000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000d8116', 'approved'),
  ('d8a00000-0000-0000-0000-000000000007', 'd8000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000d8117', 'approved');
-- A frozen agreement for each of the UGC ones (accepted two days before the hire).
insert into public.usage_agreements (application_id, campaign_id, creator_id, terms, accepted_at)
select a.id, a.campaign_id, a.creator_id, to_jsonb(t), now() - interval '3 days'
  from public.applications a join public.ugc_campaign_terms t on t.campaign_id = a.campaign_id
 where a.id::text like 'd8a00000%';
-- 1 awaiting payment, 2 accepted in full recently, 3 accepted in full long ago,
-- 4 refunded, 5 split, 6 accepted in full with no end date, 7 influencer hire, plus a cancelled one below.
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, status, agreed_price_kobo,
                                pay_by, settled_at, settle_outcome, released_kobo, refunded_kobo)
select ('d8e00000-0000-0000-0000-00000000000' || n)::uuid, a.id, a.campaign_id, '00000000-0000-0000-0000-0000000d8001', a.creator_id,
       (array['awaiting_payment','accepted','auto_released','refunded','accepted','accepted','awaiting_payment'])[n]::public.engagement_status,
       500000, now() + interval '48 hours',
       (array[null, now() - interval '10 days', now() - interval '300 days', now() - interval '5 days',
              now() - interval '5 days', now() - interval '10 days', null])[n]::timestamptz,
       (array[null, 'release', 'release', 'refund', 'split', 'release', null])[n],
       (array[null, 500000, 500000, 0, 200000, 500000, null])[n]::bigint,
       (array[null, 0, 0, 500000, 300000, 0, null])[n]::bigint
  from generate_series(1, 7) n
  join public.applications a on a.id = ('d8a00000-0000-0000-0000-00000000000' || n)::uuid;
-- 8: a hire that was cancelled before it was paid (reuses Cleo's lapsed application, already holds its cancelled hire).
-- 9: a hire still stored as awaiting payment whose 48 hours have run out: it lapsed, so it has no licence.
insert into public.applications (id, campaign_id, creator_id, status) values
  ('d8a00000-0000-0000-0000-000000000009', 'd8000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000d8111', 'approved');
insert into public.usage_agreements (application_id, campaign_id, creator_id, terms, accepted_at)
select a.id, a.campaign_id, a.creator_id, to_jsonb(t), now() - interval '3 days'
  from public.applications a join public.ugc_campaign_terms t on t.campaign_id = a.campaign_id
 where a.id = 'd8a00000-0000-0000-0000-000000000009';
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, status, agreed_price_kobo, pay_by)
select 'd8e00000-0000-0000-0000-000000000009', a.id, a.campaign_id, '00000000-0000-0000-0000-0000000d8001', a.creator_id,
       'awaiting_payment', 500000, now() - interval '1 hour'
  from public.applications a where a.id = 'd8a00000-0000-0000-0000-000000000009';

create temp table expected as
  select (select to_jsonb(t) from public.ugc_campaign_terms t where t.campaign_id = 'd8000000-0000-0000-0000-000000000004') as terms,
         (select accepted_at from public.usage_agreements where application_id = 'd8a00000-0000-0000-0000-000000000002') as accepted_at,
         e.approved_at, e.settled_at,
         ((e.settled_at at time zone 'UTC') + interval '6 months') at time zone 'UTC' as ends_at
    from public.engagements e where e.id = 'd8e00000-0000-0000-0000-000000000002';
grant select on expected to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8102"}'; -- Dara, a stranger creator
select throws_ok($$ select count(*) from public.application_samples $$, '42501', null,
  'a creator cannot read the sample table');
select throws_ok($$ select count(*) from public.usage_agreements $$, '42501', null,
  'a creator cannot read the agreement table');
select throws_ok($$ select public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000002') $$,
  'P0001', 'no_such_engagement', 'a stranger creator cannot read someone else''s hire agreement');
select throws_ok($$ select public.hire_usage_agreement('d8e00000-0000-0000-0000-0000000000ff') $$,
  'P0001', 'no_such_engagement', 'a hire that does not exist is answered the same way');

set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8002"}'; -- business B
select throws_ok($$ select public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000002') $$,
  'P0001', 'no_such_engagement', 'another business cannot read the agreement');

set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8112"}'; -- the hire's creator
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000002') -> 'licence' ->> 'state',
  'active', 'the hire''s creator reads it');
select throws_ok($$ select public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000003') $$,
  'P0001', 'no_such_engagement', 'but not another creator''s hire on the same campaign');

set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8001"}'; -- the hire's business
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000002') -> 'licence' ->> 'state',
  'active', 'the hire''s business reads it');

set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8003"}'; -- admin
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000002') -> 'licence' ->> 'state',
  'active', 'an admin reads it');

-- What it says ----------------------------------------------------------------------------
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000002') -> 'terms',
  (select terms from expected),
  'the agreement carries the frozen terms');
select is((public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000002') ->> 'creator_accepted_at')::timestamptz,
  (select accepted_at from expected),
  'it says when the creator accepted');
select is((public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000002') ->> 'business_approved_at')::timestamptz,
  (select approved_at from expected),
  'it says when the business approved');

-- Licence state ---------------------------------------------------------------------------
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000001') -> 'licence' ->> 'state',
  'pending', 'an unsettled hire has a pending licence');
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000001') -> 'licence' -> 'starts_at',
  'null'::jsonb, 'a pending licence has no start yet');
select is((public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000002') -> 'licence' ->> 'starts_at')::timestamptz,
  (select settled_at from expected),
  'an active licence starts when the money was released');
select is((public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000002') -> 'licence' ->> 'ends_at')::timestamptz,
  (select ends_at from expected),
  'and ends rights_months later');
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000003') -> 'licence' ->> 'state',
  'ended', 'a licence past its end is ended');
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000004') -> 'licence' ->> 'state',
  'none', 'a refunded hire has no licence');
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000005') -> 'licence' ->> 'state',
  'none', 'a split settlement has no licence');
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000006') -> 'licence' ->> 'state',
  'active', 'a licence with no end date is active');
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000006') -> 'licence' -> 'ends_at',
  'null'::jsonb, 'and has no end');
select is(public.hire_usage_agreement((select engagement_id from lapse_before)) -> 'licence' ->> 'state',
  'none', 'a hire cancelled before payment never has a licence');
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000009') -> 'licence' ->> 'state',
  'none', 'an unpaid hire past its deadline has no licence, though its stored status has not caught up');
select is(public.hire_usage_agreement('d8e00000-0000-0000-0000-000000000007'),
  null, 'an influencer hire has no usage agreement');

select * from finish();
rollback;
