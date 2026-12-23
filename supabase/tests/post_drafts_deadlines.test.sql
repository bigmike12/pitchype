-- Proves the draft deadlines (migration 20261223100300): the daily job
-- auto-approves a draft nobody answered in 3 days and reminds the business
-- once when 2 days or less remain, each exactly once however often it runs,
-- never on a hire that has ended; apply_draft_deadline() lets the creator's
-- submit action apply the same rule on the spot (and is no one else's);
-- non_delivery_dispute_at() waits 2 days after the latest draft event and is
-- otherwise today's value. Drafts are real: hires are paid and started through
-- the real functions, drafts sent through submit_post_draft(). No money moves.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(88);

-- Ada is the business, Bola another, creators 1..15 are hired by Ada.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d4001', 'd4d4d4d4-0000-0000-0000-0000000d4001', 'ada.draftdl@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d4002', 'd4d4d4d4-0000-0000-0000-0000000d4002', 'bola.draftdl@example.com', 'business');
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000d41' || lpad(n::text, 2, '0'))::uuid,
       ('d4d4d4d4-0000-0000-0000-0000000d41' || lpad(n::text, 2, '0'))::uuid,
       'c' || n || '.draftdl@example.com', 'influencer'
  from generate_series(1, 15) n;
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d4001', 'Ada Deadline Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000d4002', 'Bola Deadline Shop', 'Bola A', 'Oyo', 'Ibadan');
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published)
select ('00000000-0000-0000-0000-0000000d41' || lpad(n::text, 2, '0'))::uuid,
       'Creator ' || n || ' Deadline', 'Lagos', 'Yaba', 'draftdl-creator-' || n, '{fashion}', true
  from generate_series(1, 15) n;

-- Campaign A requires drafts and delivers in the future. Campaign C requires
-- drafts and its deliver-by date is long past, so the old dispute date is in
-- the past and the draft rule is what decides it. Campaign D has no switch and
-- the same past date.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('d4000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d4001', 'open', 'Deadlines A',
   'A brief that is long enough for the checks.', 5000000, 20, public.lagos_today() + 10, public.lagos_today() + 20, now(), now()),
  ('d4000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000d4001', 'open', 'Deadlines C',
   'A brief that is long enough for the checks.', 5000000, 20, public.lagos_today() - 10, public.lagos_today() - 5, now(), now()),
  ('d4000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000d4001', 'open', 'Deadlines D',
   'A brief that is long enough for the checks.', 5000000, 20, public.lagos_today() - 10, public.lagos_today() - 5, now(), now());
-- Campaign E requires drafts and has checkpoints, to prove the two rules compose.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, post_from, ends_on, deliver_by, published_at, submitted_at,
                              checkpoints_enabled, checkpoint_interval_days, checkpoint_evidence) values
  ('d4000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000d4001', 'open', 'Deadlines E',
   'A brief that is long enough for the checks.', 5000000, 20, public.lagos_today() + 10,
   public.lagos_today() - 5, public.lagos_today() + 40, public.lagos_today() + 30, now(), now(),
   true, 7, '{progress_update}');
insert into public.campaign_checkpoints (campaign_id, seq, due_on) values
  ('d4000000-0000-0000-0000-000000000005', 1, public.lagos_today() + 5),
  ('d4000000-0000-0000-0000-000000000005', 2, public.lagos_today() + 12);
update public.campaigns set drafts_required = true
 where id in ('d4000000-0000-0000-0000-000000000001', 'd4000000-0000-0000-0000-000000000003',
              'd4000000-0000-0000-0000-000000000005');

-- Hires 1..8 on A; 9, 10, 11, 13 on C; 12 on D; 14 and 15 on E (with checkpoints).
create function pg_temp.campaign_of(n integer) returns uuid language sql as $$
  select case when n <= 8 then 'd4000000-0000-0000-0000-000000000001'
              when n = 12 then 'd4000000-0000-0000-0000-000000000004'
              when n >= 14 then 'd4000000-0000-0000-0000-000000000005'
              else 'd4000000-0000-0000-0000-000000000003' end::uuid
$$;
insert into public.applications (id, campaign_id, creator_id, status)
select ('d4000000-0000-0000-0000-0000000a00' || lpad(n::text, 2, '0'))::uuid, pg_temp.campaign_of(n),
       ('00000000-0000-0000-0000-0000000d41' || lpad(n::text, 2, '0'))::uuid, 'approved'
  from generate_series(1, 15) n;
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by)
select ('d4000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
       ('d4000000-0000-0000-0000-0000000a00' || lpad(n::text, 2, '0'))::uuid, pg_temp.campaign_of(n),
       '00000000-0000-0000-0000-0000000d4001',
       ('00000000-0000-0000-0000-0000000d41' || lpad(n::text, 2, '0'))::uuid, 5000000, now() + interval '48 hours'
  from generate_series(1, 15) n;

do $$
declare
  n integer;
  started jsonb;
begin
  for n in 1..15 loop
    perform set_config('request.jwt.claims', '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4001"}', true);
    started := public.start_payment(('d4000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid, true);
    perform public.record_card_payment(started ->> 'reference', (started ->> 'card_amount_kobo')::bigint,
      95406, 'evt-draftdl-' || n, '{}');
    perform set_config('request.jwt.claims', json_build_object('sub',
      'd4d4d4d4-0000-0000-0000-0000000d41' || lpad(n::text, 2, '0'))::text, true);
    perform public.start_engagement(('d4000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid);
  end loop;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

select is((select count(*)::integer from public.engagements
            where id::text like 'd4000000-0000-0000-0000-0000000e00%' and status = 'in_progress'), 15,
  'all fifteen hires are in progress');

create function pg_temp.hire(n integer) returns uuid language sql as $$
  select ('d4000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid
$$;
create function pg_temp.person(n integer) returns uuid language sql as $$
  select ('00000000-0000-0000-0000-0000000d41' || lpad(n::text, 2, '0'))::uuid
$$;
-- How many notices of one kind a person has for one hire.
create function pg_temp.cnt(k text, who uuid, hire_n integer)
returns integer language sql as $$
  select count(*)::integer from public.notifications n
   where n.kind::text = k and n.user_id = who and n.data ->> 'engagement_id' = pg_temp.hire(hire_n)::text
$$;
create function pg_temp.ada() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000d4001'::uuid $$;
-- A security definer lookup: nobody but the owner reads post_drafts directly.
create function pg_temp.draft(hire_n integer, r integer default 1) returns uuid language sql security definer as $$
  select id from public.post_drafts where engagement_id = pg_temp.hire(hire_n) and round = r
$$;
create function pg_temp.send(hire_n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub',
    'd4d4d4d4-0000-0000-0000-0000000d41' || lpad(hire_n::text, 2, '0'))::text, true);
  perform public.submit_post_draft(pg_temp.hire(hire_n), array['https://drive.google.com/f/' || hire_n], null);
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Hires 4 and 5 withdraw below, which settles them; every other ledger row
-- must be untouched by drafts.
create temporary table ledger_before on commit drop as
select count(*)::integer as n from public.ledger_entries
 where engagement_id is distinct from pg_temp.hire(4) and engagement_id is distinct from pg_temp.hire(5);

-- The creators of hires 1..11 send a first draft, as the creator. Hires 12 and
-- 13 never send one.
select pg_temp.send(n) from generate_series(1, 11) n;
select is((select count(*)::integer from public.post_drafts), 11, 'eleven drafts are waiting');
select is((select count(*)::integer from public.notifications where kind = 'draft_submitted'), 11,
  'each told Ada once');

-- Set the clocks the tests need (as the owner; the functions never do this).
update public.post_drafts set review_by = now() - interval '1 hour'  where engagement_id in (pg_temp.hire(1), pg_temp.hire(4), pg_temp.hire(7));
update public.post_drafts set review_by = now() + interval '36 hours' where engagement_id in (pg_temp.hire(2), pg_temp.hire(5));
update public.post_drafts set review_by = now() + interval '4 days'   where engagement_id = pg_temp.hire(3);
-- Hire 6 keeps its fresh three days.

-- Hires 4 and 5 end (the creator withdraws) with their draft still waiting.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4104"}';
select lives_ok($$ select public.withdraw_from_engagement(pg_temp.hire(4)) $$, 'creator 4 withdraws with a draft waiting (past due)');
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4105"}';
select lives_ok($$ select public.withdraw_from_engagement(pg_temp.hire(5)) $$, 'creator 5 withdraws with a draft waiting (36 hours left)');
reset role;

-- Grants ------------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.run_draft_deadlines()', 'execute')
      and not has_function_privilege('authenticated', 'public.run_draft_deadlines()', 'execute')
      and has_function_privilege('service_role', 'public.run_draft_deadlines()', 'execute'),
  'only the service role can run the job');
select ok(not has_function_privilege('anon', 'public.apply_draft_deadline(uuid)', 'execute')
      and has_function_privilege('authenticated', 'public.apply_draft_deadline(uuid)', 'execute'),
  'signed-in people can apply a deadline, signed-out visitors cannot');
select ok(not has_function_privilege('authenticated', 'public.remind_post_draft_if_due(uuid)', 'execute')
      and not has_function_privilege('service_role', 'public.remind_post_draft_if_due(uuid)', 'execute'),
  'the reminder helper has no grants');
set local role authenticated;
select throws_ok($$ select public.run_draft_deadlines() $$, '42501', null, 'a signed-in person cannot run the job');
reset role;
set local role anon;
select throws_ok($$ select public.run_draft_deadlines() $$, '42501', null, 'nor a visitor');
reset role;

-- apply_draft_deadline ---------------------------------------------------------------------------------------------
-- Hire 6: not yet due. Hire 7: past due. Hire 4: ended.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4106"}';
select is(public.apply_draft_deadline(pg_temp.hire(6)), false, 'before review_by it applies nothing');
select throws_ok($$ select public.submit_work(pg_temp.hire(6), null, array['https://instagram.com/p/abc'], null) $$,
  'P0001', 'draft_not_approved', 'and the final work is still refused');
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4001"}'; -- Ada, the business
select is(public.apply_draft_deadline(pg_temp.hire(6)), false, 'the business gets the same answer');
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4002"}'; -- Bola, a stranger
select throws_ok($$ select public.apply_draft_deadline(pg_temp.hire(7)) $$, 'P0001', 'no_such_engagement', 'a stranger is refused');
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4106"}'; -- creator 6, not hire 7's creator
select throws_ok($$ select public.apply_draft_deadline(pg_temp.hire(7)) $$, 'P0001', 'no_such_engagement', 'another creator is refused');
select throws_ok($$ select public.apply_draft_deadline('d4000000-0000-0000-0000-0000000e00ff') $$,
  'P0001', 'no_such_engagement', 'a hire that does not exist reads the same');
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4104"}';
select is(public.apply_draft_deadline(pg_temp.hire(4)), false, 'a withdrawn hire applies nothing, though its draft is past due');
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4107"}';
select throws_ok($$ select public.submit_work(pg_temp.hire(7), null, array['https://instagram.com/p/abc'], null) $$,
  'P0001', 'draft_not_approved', 'a lapsed but unapplied draft does not yet open the gate');
select is(public.apply_draft_deadline(pg_temp.hire(7)), true, 'past review_by the creator applies it');
select is(public.apply_draft_deadline(pg_temp.hire(7)), false, 'a second call applies nothing');
select lives_ok($$ select public.submit_work(pg_temp.hire(7), null, array['https://instagram.com/p/abc'], null) $$,
  'and the real submit_work now succeeds');
reset role;
select is((select array[status, decided_by::text, (decided_at is not null)::text] from public.post_drafts where engagement_id = pg_temp.hire(7)),
  array['auto_approved', null, 'true'], 'the draft is stored auto_approved with nobody as the decider');
select is(pg_temp.cnt('draft_auto_approved', pg_temp.ada(), 7), 1, 'Ada has exactly one auto-approval notice');
select is(pg_temp.cnt('draft_auto_approved', pg_temp.person(7), 7), 1, 'so does the creator');
select is((select status from public.post_drafts where engagement_id = pg_temp.hire(4)), 'pending_review',
  'the withdrawn hire''s draft is untouched');
-- The business can apply it too: hire 6 gets a backdated clock.
update public.post_drafts set review_by = now() - interval '1 minute' where engagement_id = pg_temp.hire(6);
set local role authenticated;
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4001"}';
select is(public.apply_draft_deadline(pg_temp.hire(6)), true, 'the business can apply a lapsed draft too');
reset role;
select is(pg_temp.cnt('draft_auto_approved', pg_temp.ada(), 6) + pg_temp.cnt('draft_auto_approved', pg_temp.person(6), 6), 2,
  'one notice each');
-- Hires 6 and 7 now have approved drafts and take no part in the job tests.

-- The daily job -------------------------------------------------------------------------------------------------------
-- Waiting now: hire 1 (1 hour past due), 2 (36 hours), 3 (4 days), 4 and 5 (ended), 8 to 11 (fresh, 3 days).
-- The fresh drafts have exactly three days left, so they are not within the reminder window.
select is(public.run_draft_deadlines(), '{"reminded": 1, "auto_approved": 1, "failed": 0}'::jsonb,
  'the first run approves the past-due draft and reminds the 36-hour one');
select is(public.run_draft_deadlines(), '{"reminded": 0, "auto_approved": 0, "failed": 0}'::jsonb,
  'the second run does nothing');

select is((select status from public.post_drafts where engagement_id = pg_temp.hire(1)), 'auto_approved', 'the draft 1 hour late is auto_approved');
select is((select decided_by from public.post_drafts where engagement_id = pg_temp.hire(1)), null, 'with nobody as the decider');
select is(pg_temp.cnt('draft_auto_approved', pg_temp.ada(), 1), 1, 'Ada has one notice, though the job ran twice');
select is(pg_temp.cnt('draft_auto_approved', pg_temp.person(1), 1), 1, 'so does the creator');
select is(pg_temp.cnt('draft_reminder', pg_temp.ada(), 1), 0, 'a draft already past due is approved, not reminded');

select is(pg_temp.cnt('draft_reminder', pg_temp.ada(), 2), 1, 'the draft with 36 hours left got exactly one reminder across two runs');
select is((select data - 'review_by' from public.notifications where kind = 'draft_reminder' and user_id = pg_temp.ada()
             and data ->> 'engagement_id' = pg_temp.hire(2)::text),
  jsonb_build_object('engagement_id', pg_temp.hire(2), 'campaign_id', 'd4000000-0000-0000-0000-000000000001',
                     'campaign_title', 'Deadlines A', 'name', 'Creator 2 Deadline'),
  'the reminder carries the hire, the campaign and the creator''s name');
select is((select (data ->> 'review_by')::timestamptz from public.notifications where kind = 'draft_reminder'
             and data ->> 'engagement_id' = pg_temp.hire(2)::text),
  (select review_by from public.post_drafts where engagement_id = pg_temp.hire(2)), 'and the answer-by date');
select is(pg_temp.cnt('draft_reminder', pg_temp.person(2), 2), 0, 'the creator is not sent the reminder');
select is((select status from public.post_drafts where engagement_id = pg_temp.hire(2)), 'pending_review', 'the reminded draft is still waiting');
select ok((select reminded_at is not null from public.post_drafts where engagement_id = pg_temp.hire(2)), 'and marked reminded');

select is(pg_temp.cnt('draft_reminder', pg_temp.ada(), 3), 0, 'a draft with 4 days left gets no reminder');
select ok((select reminded_at is null and status = 'pending_review' from public.post_drafts where engagement_id = pg_temp.hire(3)), 'and is untouched');
select is((select count(*)::integer from public.notifications where kind = 'draft_reminder'
            and data ->> 'engagement_id' in (select pg_temp.hire(n)::text from generate_series(9, 11) n)), 0,
  'drafts with their full three days get none');

select ok((select bool_and(status = 'pending_review' and reminded_at is null and decided_at is null)
             from public.post_drafts where engagement_id in (pg_temp.hire(4), pg_temp.hire(5))),
  'the withdrawn hires'' drafts are untouched, past due or inside the window');
select is((select count(*)::integer from public.notifications
            where kind::text in ('draft_auto_approved', 'draft_reminder')
              and data ->> 'engagement_id' in (pg_temp.hire(4)::text, pg_temp.hire(5)::text)), 0,
  'and nobody was told about them');

-- Later, hire 2 passes its date: the job approves it (after its reminder) and
-- a disputed hire is skipped the same way an ended one is.
update public.post_drafts set review_by = now() - interval '1 minute' where engagement_id = pg_temp.hire(2);
update public.engagements set status = 'disputed' where id = pg_temp.hire(3);
update public.post_drafts set review_by = now() - interval '1 minute' where engagement_id = pg_temp.hire(3);
select is(public.run_draft_deadlines(), '{"reminded": 0, "auto_approved": 1, "failed": 0}'::jsonb,
  'a reminded draft that then lapses is approved, and a disputed hire''s lapsed draft is skipped');
select is((select status from public.post_drafts where engagement_id = pg_temp.hire(3)), 'pending_review', 'the disputed hire''s draft stays pending');
select is(pg_temp.cnt('draft_reminder', pg_temp.ada(), 2), 1, 'hire 2 still has the one reminder');
select is(pg_temp.cnt('draft_auto_approved', pg_temp.ada(), 2), 1, 'and one auto-approval notice');
select is(pg_temp.cnt('draft_auto_approved', pg_temp.ada(), 3), 0, 'nothing for the disputed hire');
-- Put hire 3 back as it was (running, four days left).
update public.engagements set status = 'in_progress' where id = pg_temp.hire(3);
update public.post_drafts set review_by = now() + interval '4 days' where engagement_id = pg_temp.hire(3);

-- A draft whose review_by is within 2 days and not reminded, on a hire that
-- reaches the job as the service role does.
update public.post_drafts set review_by = now() + interval '2 days' where engagement_id = pg_temp.hire(9);
set local role service_role;
select is(public.run_draft_deadlines(), '{"reminded": 1, "auto_approved": 0, "failed": 0}'::jsonb,
  'the service role runs the job; exactly two days left is inside the window');
select is(public.run_draft_deadlines(), '{"reminded": 0, "auto_approved": 0, "failed": 0}'::jsonb, 'and a second run adds nothing');
reset role;
select is(pg_temp.cnt('draft_reminder', pg_temp.ada(), 9), 1, 'hire 9 has its one reminder');

-- No money moved and no hire changed because of a draft -----------------------------------------------------------------
select is((select count(*)::integer from public.ledger_entries
            where engagement_id is distinct from pg_temp.hire(4) and engagement_id is distinct from pg_temp.hire(5)),
  (select n from ledger_before), 'no ledger row was written for any other hire');
select is((select array_agg(status::text order by id) from public.engagements
            where id in (pg_temp.hire(1), pg_temp.hire(2), pg_temp.hire(6), pg_temp.hire(9))),
  array['in_progress', 'in_progress', 'in_progress', 'in_progress'], 'auto-approving and reminding changed no hire status');

-- The dispute date ----------------------------------------------------------------------------------------------------
-- Hires on C and D started long ago; their deliver-by date is long past, so the
-- old value is in the past and only a draft can move it.
update public.engagements set started_at = now() - interval '30 days'
 where id in (select pg_temp.hire(n) from generate_series(9, 13) n);

-- The old rule without any checkpoint term: the hires compared with it (9..13) are on
-- campaigns without checkpoints, so that term is null for them. Hires 14 and 15 test it.
create function pg_temp.old_rule(hire_n integer) returns timestamptz language sql as $$
  select greatest(timezone('Africa/Lagos', (k.deliver_by + 1)::timestamp), e.started_at + interval '7 days')
    from public.engagements e join public.campaigns k on k.id = e.campaign_id
   where e.id = pg_temp.hire(hire_n)
$$;
create function pg_temp.dispute_at(hire_n integer) returns timestamptz language sql as $$
  select public.non_delivery_dispute_at((select e from public.engagements e where e.id = pg_temp.hire(hire_n)))
$$;

-- Hire 12 (campaign without the switch, no drafts) and 13 (switch, no drafts).
select is(pg_temp.dispute_at(12), pg_temp.old_rule(12), 'a hire without the switch and without drafts has exactly today''s value');
select is(pg_temp.dispute_at(13), pg_temp.old_rule(13), 'a drafts-campaign hire with no draft yet has exactly today''s value');
select ok(pg_temp.old_rule(12) < now(), 'the old value is in the past in this fixture, so a draft is what could move it');

-- Hire 9: a draft pending (review_by two days away after the reminder test).
update public.post_drafts set review_by = now() + interval '2 days' where engagement_id = pg_temp.hire(9);
select is(pg_temp.dispute_at(9), (select review_by + interval '2 days' from public.post_drafts where engagement_id = pg_temp.hire(9)),
  'with a pending draft the date is its review_by plus two days');
select ok(pg_temp.dispute_at(9) >= pg_temp.old_rule(9), 'never earlier than today''s value');

-- Hire 10: draft approved yesterday.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4001"}';
select is(public.approve_post_draft(pg_temp.draft(10)), 'approved', 'Ada approves hire 10''s draft');
reset role;
update public.post_drafts set decided_at = now() - interval '1 day' where engagement_id = pg_temp.hire(10);
select is(pg_temp.dispute_at(10), (select decided_at + interval '2 days' from public.post_drafts where engagement_id = pg_temp.hire(10)),
  'with a draft approved yesterday the date is decided_at plus two days');
select ok(pg_temp.dispute_at(10) > now(), 'so the business cannot dispute yet');

-- Hire 11: sent back three days ago, so the grace has passed.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d4d4d4d4-0000-0000-0000-0000000d4001"}';
select is(public.request_draft_changes(pg_temp.draft(11), array['Too dark']), 'changes_requested', 'Ada sends hire 11''s draft back');
reset role;
update public.post_drafts set decided_at = now() - interval '3 days' where engagement_id = pg_temp.hire(11);
select is(pg_temp.dispute_at(11), (select decided_at + interval '2 days' from public.post_drafts where engagement_id = pg_temp.hire(11)),
  'a sent-back draft holds the date until two days after the answer');
select ok(pg_temp.dispute_at(11) < now() and pg_temp.dispute_at(11) >= pg_temp.old_rule(11),
  'which has passed by now, and is never earlier than today''s value');

-- An answered draft's own answer time counts, not its (earlier) review_by.
update public.post_drafts set decided_at = now() - interval '5 days', review_by = now() - interval '8 days'
 where engagement_id = pg_temp.hire(10);
select is(pg_temp.dispute_at(10), (select decided_at + interval '2 days' from public.post_drafts where engagement_id = pg_temp.hire(10)),
  'five days after approval the date is decided_at plus two days, not review_by plus two days');
select ok(pg_temp.dispute_at(10) < now(), 'which has passed, so the business can dispute');

-- Composition with the checkpoint rule, and the checkpoint notice ---------------------------------------------------------------
-- Hires 14 and 15 (campaign E, fixed price with checkpoints) have an overdue kickoff,
-- warned two days ago and due four days ago: the checkpoint rule opens a dispute from
-- one day ago. Hire 14 also has a draft.
update public.hire_checkpoints set status = 'overdue', due_at = now() - interval '4 days'
 where engagement_id in (pg_temp.hire(14), pg_temp.hire(15)) and kind = 'kickoff';
insert into public.checkpoint_events (hire_checkpoint_id, engagement_id, event, detail, created_at)
select c.id, c.engagement_id, 'warned', '{}', now() - interval '2 days'
  from public.hire_checkpoints c
 where c.engagement_id in (pg_temp.hire(14), pg_temp.hire(15)) and c.kind = 'kickoff';
select pg_temp.send(14);
update public.post_drafts set review_by = now() + interval '1 day' where engagement_id = pg_temp.hire(14);

select is(pg_temp.dispute_at(15), now() - interval '1 day',
  'without a draft the checkpoint rule alone sets the date (the least of the old rule and the checkpoint branch)');
select is(pg_temp.dispute_at(14), now() + interval '3 days',
  'with a pending draft the date is the greatest of that and review_by plus two days');

-- The checkpoint notice must not say "you can dispute" while a draft holds the date.
select is(public.run_checkpoint_notices() ->> 'dispute_available', '1',
  'only the hire without a draft is told it can dispute');
select is(pg_temp.cnt('checkpoint_dispute_available', pg_temp.ada(), 15), 1, 'hire 15 (no draft) is told, as before');
select is(pg_temp.cnt('checkpoint_dispute_available', pg_temp.ada(), 14), 0, 'hire 14 (draft pending) is not told');
select is((select count(*)::integer from public.checkpoint_events
            where engagement_id = pg_temp.hire(14) and event = 'dispute_available'), 0,
  'and no dispute_available entry is written, so the notice can still go out');
select is(public.run_checkpoint_notices() ->> 'dispute_available', '0', 'a second run changes nothing');

-- The draft window passes: 3 days after it was sent, plus 2 days, is now behind us.
update public.post_drafts set review_by = now() - interval '3 days' where engagement_id = pg_temp.hire(14);
select is(pg_temp.dispute_at(14), now() - interval '1 day', 'once the draft window has passed the checkpoint date stands again');
select is(public.run_checkpoint_notices() ->> 'dispute_available', '1', 'a later run tells the business, once the date is past');
select is(pg_temp.cnt('checkpoint_dispute_available', pg_temp.ada(), 14), 1, 'hire 14 has exactly one notice');
select is(public.run_checkpoint_notices() ->> 'dispute_available', '0', 'and a further run sends nothing more');

-- Recording an auto-approval does not move the date.
select is(public.run_draft_deadlines() ->> 'auto_approved', '1', 'the job auto-approves hire 14''s lapsed draft');
select is(pg_temp.dispute_at(14), now() - interval '1 day', 'and the date is the same after the approval was recorded');
update public.post_drafts set review_by = now() + interval '1 day', status = 'pending_review', decided_at = null
 where engagement_id = pg_temp.hire(14);
select is(pg_temp.dispute_at(14), now() + interval '3 days', 'a pending draft with a day left holds the date three days out');
update public.post_drafts set review_by = now() - interval '1 minute' where engagement_id = pg_temp.hire(14);
select is(pg_temp.dispute_at(14), (select review_by + interval '2 days' from public.post_drafts where engagement_id = pg_temp.hire(14)),
  'the date for a pending lapsed draft is review_by plus two days');
select is(public.run_draft_deadlines() ->> 'auto_approved', '1', 'the job approves it');
select is(pg_temp.dispute_at(14), (select review_by + interval '2 days' from public.post_drafts where engagement_id = pg_temp.hire(14)),
  'and the date is exactly the same after the approval');

-- Every draft event across all hires: the date is never earlier than today's value.
select ok((select bool_and(pg_temp.dispute_at(n) >= pg_temp.old_rule(n)) from generate_series(9, 13) n),
  'for every hire the date is at least today''s value');
-- The function keeps its shape and grants.
select ok(not has_function_privilege('authenticated', 'public.non_delivery_dispute_at(public.engagements)', 'execute')
      and not has_function_privilege('service_role', 'public.non_delivery_dispute_at(public.engagements)', 'execute')
      and not has_function_privilege('anon', 'public.non_delivery_dispute_at(public.engagements)', 'execute'),
  'non_delivery_dispute_at still has no grants');
select is((select provolatile::text from pg_proc where oid = 'public.non_delivery_dispute_at(public.engagements)'::regprocedure),
  's', 'and is still stable');

select * from finish();
rollback;
