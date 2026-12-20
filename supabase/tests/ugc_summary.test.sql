-- Proves campaign_ugc_summary() (migration 20261220100700): the counts and money
-- of one UGC campaign's hires, for its business and admins only. Everyone else
-- (another business, a creator, no session) and a campaign that is missing or is
-- an influencer campaign all get the same refusal, no_such_campaign.
--
-- "Started work" is engagements.started_at (set by start_engagement()), so the
-- delivery time is measured from there to the hire's first submission.
-- The function writes nothing (it is stable); money functions are untouched.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

-- People: business A owns the campaigns, business B is a stranger, an admin and
-- five creators who hold the hires.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000c5001', 'c5c5c5c5-0000-0000-0000-0000000c5001', 'sum-biz-a@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000c5002', 'c5c5c5c5-0000-0000-0000-0000000c5002', 'sum-biz-b@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000c5003', 'c5c5c5c5-0000-0000-0000-0000000c5003', 'sum-admin@example.com', 'admin');
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000c51' || lpad(n::text, 2, '0'))::uuid,
       ('c5c5c5c5-0000-0000-0000-0000000c51' || lpad(n::text, 2, '0'))::uuid,
       'sum-c' || n || '@example.com', 'influencer'
  from generate_series(1, 5) n;
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000c5001', 'Summary A Ltd', 'Ada Sum', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000c5002', 'Summary B Ltd', 'Bayo Sum', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, niches, published)
select ('00000000-0000-0000-0000-0000000c51' || lpad(n::text, 2, '0'))::uuid,
       'Creator ' || n || ' Summary', 'Lagos', 'Yaba', '{beauty-and-skincare}', true
  from generate_series(1, 5) n;

-- Campaign 1: UGC with five hires; 2: an influencer campaign of the same business;
-- 3: a UGC campaign with no hires. ₦50,000 a creator, two deliverables each.
insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                              niches, applications_close_on, deliver_by, published_at, approved_at, submitted_at)
select ('c5000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-0000000c5001', 'open',
       case when n = 2 then 'influencer' else 'ugc' end,
       'Summary campaign ' || n, 'A brief that is long enough for the checks.', 5000000, 10,
       '{beauty-and-skincare}', public.lagos_today() + 10, public.lagos_today() + 20, now(), now(), now()
  from generate_series(1, 3) n;
insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, deliverables_per_creator,
                                       script_mode, rights_organic_social, rights_territory, rights_months, samples_required)
select ('c5000000-0000-0000-0000-00000000000' || n)::uuid, 'Shea body butter', 'Show how it feels', 'video', 2,
       'creator_writes', true, 'nigeria', 12, false
  from generate_series(1, 3, 2) n;

-- Hire n belongs to creator n. Hire 3 is never paid and is cancelled.
insert into public.applications (id, campaign_id, creator_id, status)
select ('c5000000-0000-0000-0000-0000000a00' || lpad(n::text, 2, '0'))::uuid,
       'c5000000-0000-0000-0000-000000000001',
       ('00000000-0000-0000-0000-0000000c51' || lpad(n::text, 2, '0'))::uuid, 'approved'
  from generate_series(1, 5) n;
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by)
select ('c5000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
       ('c5000000-0000-0000-0000-0000000a00' || lpad(n::text, 2, '0'))::uuid,
       'c5000000-0000-0000-0000-000000000001',
       '00000000-0000-0000-0000-0000000c5001',
       ('00000000-0000-0000-0000-0000000c51' || lpad(n::text, 2, '0'))::uuid,
       5000000, now() + interval '48 hours'
  from generate_series(1, 5) n;

-- Through the real functions: hires 1, 2 and 4 are paid and started. Hire 1 is
-- delivered, denied, delivered again and accepted; hire 2 is delivered and left to
-- the auto-release below; hire 4 has not delivered; hire 5 is approved and unpaid.
do $$
declare
  n integer;
  hire uuid;
  started jsonb;
begin
  foreach n in array array[1, 2, 4] loop
    hire := ('c5000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid;
    perform set_config('request.jwt.claims', '{"sub": "c5c5c5c5-0000-0000-0000-0000000c5001"}', true);
    started := public.start_payment(hire, true);
    perform public.record_card_payment(started ->> 'reference', (started ->> 'card_amount_kobo')::bigint,
      95406, 'evt-summary-' || n, '{}');
    perform set_config('request.jwt.claims', json_build_object('sub',
      'c5c5c5c5-0000-0000-0000-0000000c51' || lpad(n::text, 2, '0'))::text, true);
    perform public.start_engagement(hire);
  end loop;

  -- Hire 1: deliver, deny, deliver again, accept.
  hire := 'c5000000-0000-0000-0000-0000000e0001';
  perform set_config('request.jwt.claims', '{"sub": "c5c5c5c5-0000-0000-0000-0000000c5101"}', true);
  perform public.submit_work(hire, null, array['https://youtu.be/a1', 'https://youtu.be/a2'], null);
  perform set_config('request.jwt.claims', '{"sub": "c5c5c5c5-0000-0000-0000-0000000c5001"}', true);
  perform public.deny_submission(hire, array['Wrong product shown']);
  perform set_config('request.jwt.claims', '{"sub": "c5c5c5c5-0000-0000-0000-0000000c5101"}', true);
  perform public.submit_work(hire, null, array['https://youtu.be/a3', 'https://youtu.be/a4'], null);
  perform set_config('request.jwt.claims', '{"sub": "c5c5c5c5-0000-0000-0000-0000000c5001"}', true);
  perform public.accept_submission(hire);

  -- Hire 2: deliver once.
  hire := 'c5000000-0000-0000-0000-0000000e0002';
  perform set_config('request.jwt.claims', '{"sub": "c5c5c5c5-0000-0000-0000-0000000c5102"}', true);
  perform public.submit_work(hire, null, array['https://youtu.be/b1', 'https://youtu.be/b2'], null);
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Hire 3 lapsed without being paid.
update public.engagements set status = 'cancelled', cancelled_at = now(), cancel_reason = 'payment_expired'
 where id = 'c5000000-0000-0000-0000-0000000e0003';

-- Times, as the test owner (now() is fixed inside a transaction): hire 1 started 5 days
-- ago and first delivered 3 days ago (2.0 days); hire 2 started 4 days ago and delivered
-- 3 days ago (1.0 days), with its review deadline past so the job auto-releases it.
update public.engagements set started_at = now() - interval '5 days'
 where id = 'c5000000-0000-0000-0000-0000000e0001';
update public.engagements set started_at = now() - interval '4 days'
 where id = 'c5000000-0000-0000-0000-0000000e0002';
update public.submissions set created_at = now() - interval '3 days'
 where engagement_id in ('c5000000-0000-0000-0000-0000000e0001', 'c5000000-0000-0000-0000-0000000e0002')
   and round = 1;
update public.submissions set created_at = now() - interval '1 day'
 where engagement_id = 'c5000000-0000-0000-0000-0000000e0001' and round = 2;
update public.submissions set review_deadline_at = now() - interval '1 hour'
 where engagement_id = 'c5000000-0000-0000-0000-0000000e0002';
select public.release_overdue_submissions();

select ok(
  not has_function_privilege('anon', 'public.campaign_ugc_summary(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.campaign_ugc_summary(uuid)', 'execute'),
  'the function is for signed-in people only');
select is(
  (select p.provolatile::text from pg_proc p where p.oid = 'public.campaign_ugc_summary(uuid)'::regprocedure),
  's', 'it is stable, so it cannot write');

set local role authenticated;

-- The campaign's business ----------------------------------------------------------------
set local request.jwt.claims = '{"sub": "c5c5c5c5-0000-0000-0000-0000000c5001"}';
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001')) k),
  array['approved', 'avg_delivery_days', 'cost_per_deliverable_kobo', 'deliverables_expected', 'denials', 'hired',
        'paid', 'revision_rate', 'spent_kobo', 'submissions', 'submitted'],
  'the answer has exactly the agreed keys');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'hired')::integer, 4,
  'hired counts hires 1, 2, 4 and 5, not the cancelled one');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'paid')::integer, 3,
  'paid counts the funded hires: 1, 2 and 4');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'deliverables_expected')::integer, 6,
  'deliverables expected is paid hires times deliverables per creator');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'submitted')::integer, 2,
  'two hires have delivered');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'approved')::integer, 2,
  'one hire accepted and one auto-released are approved');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'submissions')::integer, 3,
  'three submissions in all: two from hire 1, one from hire 2');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'denials')::integer, 1,
  'one submission was denied');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'revision_rate')::numeric, 0.333,
  'revision rate is denials per submission, a ratio to 3 decimals');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'avg_delivery_days')::numeric, 1.5,
  'average delivery is 2.0 and 1.0 days from the start to the first submission');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'spent_kobo')::bigint, 10000000::bigint,
  'spent is what was released: two full releases of ₦50,000');
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'cost_per_deliverable_kobo')::bigint, 2500000::bigint,
  'cost per deliverable is spent over approved hires times 2, in whole kobo');

-- A campaign with no hires: zeros, and nothing to divide by.
select is(public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000003'),
  '{"hired": 0, "paid": 0, "deliverables_expected": 0, "submitted": 0, "approved": 0, "submissions": 0,
    "denials": 0, "revision_rate": null, "avg_delivery_days": null, "spent_kobo": 0,
    "cost_per_deliverable_kobo": null}'::jsonb,
  'a campaign with no hires has zero counts and null ratios');

-- Refusals, all the same --------------------------------------------------------------------
select throws_ok($$ select public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000002') $$,
  'P0001', 'no_such_campaign', 'an influencer campaign is refused, even to its own business');
select throws_ok($$ select public.campaign_ugc_summary('c5000000-0000-0000-0000-0000000000ff') $$,
  'P0001', 'no_such_campaign', 'a campaign that does not exist is refused');

set local request.jwt.claims = '{"sub": "c5c5c5c5-0000-0000-0000-0000000c5002"}'; -- business B
select throws_ok($$ select public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') $$,
  'P0001', 'no_such_campaign', 'another business is refused');

set local request.jwt.claims = '{"sub": "c5c5c5c5-0000-0000-0000-0000000c5101"}'; -- a creator on the campaign
select throws_ok($$ select public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') $$,
  'P0001', 'no_such_campaign', 'a creator, even one hired on it, is refused');

set local request.jwt.claims = '';
select throws_ok($$ select public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') $$,
  'P0001', 'no_such_campaign', 'without a session it is refused the same way');

-- An admin ----------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "c5c5c5c5-0000-0000-0000-0000000c5003"}';
select is((public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') ->> 'paid')::integer, 3,
  'an admin reads the same figures');

-- Signed out ---------------------------------------------------------------------------------
reset role;
set local role anon;
select throws_ok($$ select public.campaign_ugc_summary('c5000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'a signed-out visitor may not call it');
reset role;

select * from finish();
rollback;
