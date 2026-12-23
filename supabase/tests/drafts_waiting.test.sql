-- Proves drafts_waiting_for_me() (migration 20261223100800): the business's
-- "Needs you" list of drafts waiting for its answer. Only a business gets rows,
-- and only its own; a creator, an admin, another business and a signed-out
-- caller get an empty array; a draft whose time is up, one already answered and
-- one on a hire that has ended are left out; the soonest answer-by leads; the
-- keys are exactly the ones the screen reads. The function writes nothing.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

-- Ada and Bola are businesses, Efe is an admin, creators 1..6 are hired by Ada
-- and creator 7 by Bola.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d7001', 'd7d7d7d7-0000-0000-0000-0000000d7001', 'ada.waiting@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d7002', 'd7d7d7d7-0000-0000-0000-0000000d7002', 'bola.waiting@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d7003', 'd7d7d7d7-0000-0000-0000-0000000d7003', 'efe.waiting@example.com', 'admin');
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000d71' || lpad(n::text, 2, '0'))::uuid,
       ('d7d7d7d7-0000-0000-0000-0000000d71' || lpad(n::text, 2, '0'))::uuid,
       'c' || n || '.waiting@example.com', 'influencer'
  from generate_series(1, 7) n;
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d7001', 'Ada Waiting Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000d7002', 'Bola Waiting Shop', 'Bola A', 'Oyo', 'Ibadan');
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published)
select ('00000000-0000-0000-0000-0000000d71' || lpad(n::text, 2, '0'))::uuid,
       'Creator ' || n || ' Waiting', 'Lagos', 'Yaba', 'waiting-creator-' || n, '{fashion}', true
  from generate_series(1, 7) n;

-- Ada's campaign (drafts required) and Bola's (drafts required).
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('d7000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d7001', 'open', 'Waiting Ada campaign',
   'A brief that is long enough for the checks.', 5000000, 20, public.lagos_today() + 10, public.lagos_today() + 20, now(), now()),
  ('d7000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d7002', 'open', 'Waiting Bola campaign',
   'A brief that is long enough for the checks.', 5000000, 20, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());
update public.campaigns set drafts_required = true
 where id in ('d7000000-0000-0000-0000-000000000001', 'd7000000-0000-0000-0000-000000000002');

insert into public.applications (id, campaign_id, creator_id, status)
select ('d7000000-0000-0000-0000-0000000a00' || lpad(n::text, 2, '0'))::uuid,
       case when n = 7 then 'd7000000-0000-0000-0000-000000000002'::uuid else 'd7000000-0000-0000-0000-000000000001'::uuid end,
       ('00000000-0000-0000-0000-0000000d71' || lpad(n::text, 2, '0'))::uuid, 'approved'
  from generate_series(1, 7) n;
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by)
select ('d7000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
       ('d7000000-0000-0000-0000-0000000a00' || lpad(n::text, 2, '0'))::uuid,
       case when n = 7 then 'd7000000-0000-0000-0000-000000000002'::uuid else 'd7000000-0000-0000-0000-000000000001'::uuid end,
       case when n = 7 then '00000000-0000-0000-0000-0000000d7002'::uuid else '00000000-0000-0000-0000-0000000d7001'::uuid end,
       ('00000000-0000-0000-0000-0000000d71' || lpad(n::text, 2, '0'))::uuid, 5000000, now() + interval '48 hours'
  from generate_series(1, 7) n;

-- Fund every hire by card, then every creator starts work.
do $$
declare
  n integer;
  business text;
  started jsonb;
begin
  for n in 1..7 loop
    business := case when n = 7 then 'd7d7d7d7-0000-0000-0000-0000000d7002' else 'd7d7d7d7-0000-0000-0000-0000000d7001' end;
    perform set_config('request.jwt.claims', json_build_object('sub', business)::text, true);
    started := public.start_payment(('d7000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid, true);
    perform public.record_card_payment(started ->> 'reference', (started ->> 'card_amount_kobo')::bigint,
      95406, 'evt-waiting-' || n, '{}');
    perform set_config('request.jwt.claims', json_build_object('sub',
      'd7d7d7d7-0000-0000-0000-0000000d71' || lpad(n::text, 2, '0'))::text, true);
    perform public.start_engagement(('d7000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid);
  end loop;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Every creator sends a first draft (3 days to answer).
do $$
declare
  n integer;
begin
  for n in 1..7 loop
    perform set_config('request.jwt.claims', json_build_object('sub',
      'd7d7d7d7-0000-0000-0000-0000000d71' || lpad(n::text, 2, '0'))::text, true);
    perform public.submit_post_draft(('d7000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
      array['https://drive.google.com/file/d/waiting' || n || '/view'], null);
  end loop;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Shape the cases (as the owner of the database, which can write the table).
--   hire 1: lapses in 2 days   hire 2: lapses in 1 day (soonest)
--   hire 3: time already up (reads auto_approved, stored still pending)
--   hire 4: already sent back  hire 5: creator withdrew (hire ended)
--   hire 6: lapses in 2 days too (ties are ordered by draft id)
update public.post_drafts set review_by = now() + interval '2 days'
 where engagement_id in ('d7000000-0000-0000-0000-0000000e0001', 'd7000000-0000-0000-0000-0000000e0006');
update public.post_drafts set review_by = now() + interval '1 day'
 where engagement_id = 'd7000000-0000-0000-0000-0000000e0002';
update public.post_drafts set review_by = now() - interval '1 minute'
 where engagement_id = 'd7000000-0000-0000-0000-0000000e0003';

create temporary table draft_ids on commit drop as
select engagement_id, id from public.post_drafts;
grant select on draft_ids to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "d7d7d7d7-0000-0000-0000-0000000d7001"}'; -- Ada
select lives_ok($$ select public.request_draft_changes((select id from draft_ids where engagement_id = 'd7000000-0000-0000-0000-0000000e0004'), array['Show the product label']) $$,
  'Ada sends hire 4''s draft back');
set local request.jwt.claims = '{"sub": "d7d7d7d7-0000-0000-0000-0000000d7105"}'; -- creator 5
select lives_ok($$ select public.withdraw_from_engagement('d7000000-0000-0000-0000-0000000e0005') $$,
  'creator 5 withdraws from hire 5, leaving its draft waiting on an ended hire');
reset role;

select is((select count(*)::integer from public.post_drafts
            where status = 'pending_review' and engagement_id::text like 'd7000000-%'), 6,
  'six drafts are stored as pending: hires 1, 2, 3, 5 and 6, and Bola''s hire 7');

create temporary table before_counts on commit drop as
select (select count(*) from public.post_drafts) as drafts,
       (select count(*) from public.ledger_entries) as ledger,
       (select count(*) from public.notifications) as notices,
       (select string_agg(status::text, ',' order by id) from public.engagements) as statuses;

-- Ada's list -------------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d7d7d7d7-0000-0000-0000-0000000d7001"}'; -- Ada
select is(jsonb_typeof(public.drafts_waiting_for_me()), 'array', 'the answer is an array');
select is(jsonb_array_length(public.drafts_waiting_for_me()), 3,
  'Ada has three drafts waiting: hires 1, 2 and 6');
select is(public.drafts_waiting_for_me() -> 0 ->> 'engagement_id', 'd7000000-0000-0000-0000-0000000e0002',
  'the one that lapses soonest leads (hire 2)');
select is((select array_agg(i ->> 'engagement_id' order by ord)
             from jsonb_array_elements(public.drafts_waiting_for_me()) with ordinality as t(i, ord)
            where ord > 1) @> array['d7000000-0000-0000-0000-0000000e0001', 'd7000000-0000-0000-0000-0000000e0006'], true,
  'hires 1 and 6, which lapse later, follow');
select ok(not exists (select 1 from jsonb_array_elements(public.drafts_waiting_for_me()) i
                       where i ->> 'engagement_id' = 'd7000000-0000-0000-0000-0000000e0003'),
  'a draft whose time is up is not waiting (it reads auto_approved)');
select ok(not exists (select 1 from jsonb_array_elements(public.drafts_waiting_for_me()) i
                       where i ->> 'engagement_id' = 'd7000000-0000-0000-0000-0000000e0004'),
  'a draft already sent back is not waiting');
select ok(not exists (select 1 from jsonb_array_elements(public.drafts_waiting_for_me()) i
                       where i ->> 'engagement_id' = 'd7000000-0000-0000-0000-0000000e0005'),
  'a draft on a withdrawn hire is not waiting (it is closed)');
select ok(not exists (select 1 from jsonb_array_elements(public.drafts_waiting_for_me()) i
                       where i ->> 'engagement_id' = 'd7000000-0000-0000-0000-0000000e0007'),
  'another business''s hire is not in Ada''s list');
select is((select i ->> 'creator_name' from jsonb_array_elements(public.drafts_waiting_for_me()) i
            where i ->> 'engagement_id' = 'd7000000-0000-0000-0000-0000000e0002'),
  'Creator 2 Waiting', 'the creator''s name is given');
select is((select i ->> 'campaign_title' from jsonb_array_elements(public.drafts_waiting_for_me()) i
            where i ->> 'engagement_id' = 'd7000000-0000-0000-0000-0000000e0002'),
  'Waiting Ada campaign', 'the campaign''s title is given');
select is((select array_agg(k order by k) from jsonb_object_keys(public.drafts_waiting_for_me() -> 0) k),
  array['campaign_title', 'creator_name', 'draft_id', 'engagement_id', 'review_by'],
  'each row has exactly the five keys the screen reads');
select is((select (i ->> 'draft_id')::uuid from jsonb_array_elements(public.drafts_waiting_for_me()) i
            where i ->> 'engagement_id' = 'd7000000-0000-0000-0000-0000000e0002'),
  (select id from draft_ids where engagement_id = 'd7000000-0000-0000-0000-0000000e0002'),
  'the draft id is the waiting draft''s');

-- Others -----------------------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "d7d7d7d7-0000-0000-0000-0000000d7002"}'; -- Bola
select is(jsonb_array_length(public.drafts_waiting_for_me()), 1, 'Bola sees only her own waiting draft');
select is(public.drafts_waiting_for_me() -> 0 ->> 'engagement_id', 'd7000000-0000-0000-0000-0000000e0007',
  'and it is hire 7');
set local request.jwt.claims = '{"sub": "d7d7d7d7-0000-0000-0000-0000000d7102"}'; -- creator 2, whose draft is waiting
select is(public.drafts_waiting_for_me(), '[]'::jsonb, 'a creator gets an empty array, even for their own draft');
set local request.jwt.claims = '{"sub": "d7d7d7d7-0000-0000-0000-0000000d7003"}'; -- Efe, admin
select is(public.drafts_waiting_for_me(), '[]'::jsonb, 'an admin gets an empty array');
set local request.jwt.claims = '{"sub": "d7d7d7d7-0000-0000-0000-0000000d7fff"}'; -- nobody
select is(public.drafts_waiting_for_me(), '[]'::jsonb, 'a signed-in account with no app user gets an empty array');
reset role;

set local role anon;
select throws_ok($$ select public.drafts_waiting_for_me() $$, '42501', null,
  'a signed-out caller cannot call it at all');
reset role;

-- Reads only ----------------------------------------------------------------------------------------------------
select is((select (select count(*) from public.post_drafts) = b.drafts
              and (select count(*) from public.ledger_entries) = b.ledger
              and (select count(*) from public.notifications) = b.notices
              and (select string_agg(status::text, ',' order by id) from public.engagements) = b.statuses
          from before_counts b), true,
  'reading the list wrote no draft, ledger row, notice or hire status');

select * from finish();
rollback;
