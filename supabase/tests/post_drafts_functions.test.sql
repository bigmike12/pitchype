-- Proves the post draft functions (migration 20261222100100): the creator sends
-- a draft (1 to 5 https links, optional caption) only on a hire that is in
-- progress, with no final work yet, on a campaign that requires drafts, one at
-- a time and four at most; the business approves or sends it back (the fourth
-- can only be approved); a draft nobody answers in 3 days is approved for the
-- business, once, by whichever function reaches it first; a hire that has
-- ended takes no answer, no auto-approval and no notice, and its waiting draft
-- reads as closed; reasons exist only on sent-back drafts; the real
-- submit_work() passes the gate once a draft is approved and keeps passing
-- after a denial; strangers learn nothing. No money moves and no hire changes
-- status because of a draft.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(147);

-- Ada and Bola are businesses, Efe is an admin, creators 1..13 are hired by Ada
-- (hire 10 is on a campaign without the switch).
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d3001', 'd3d3d3d3-0000-0000-0000-0000000d3001', 'ada.draftfn@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d3002', 'd3d3d3d3-0000-0000-0000-0000000d3002', 'bola.draftfn@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d3003', 'd3d3d3d3-0000-0000-0000-0000000d3003', 'efe.draftfn@example.com', 'admin');
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000d31' || lpad(n::text, 2, '0'))::uuid,
       ('d3d3d3d3-0000-0000-0000-0000000d31' || lpad(n::text, 2, '0'))::uuid,
       'c' || n || '.draftfn@example.com', 'influencer'
  from generate_series(1, 13) n;
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d3001', 'Ada Drafts Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000d3002', 'Bola Drafts Shop', 'Bola A', 'Oyo', 'Ibadan');
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published)
select ('00000000-0000-0000-0000-0000000d31' || lpad(n::text, 2, '0'))::uuid,
       'Creator ' || n || ' Drafts', 'Lagos', 'Yaba', 'draftfn-creator-' || n, '{fashion}', true
  from generate_series(1, 13) n;

-- Campaign A requires drafts, campaign P does not.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('d3000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d3001', 'open', 'Drafts needed',
   'A brief that is long enough for the checks.', 5000000, 20, public.lagos_today() + 10, public.lagos_today() + 20, now(), now()),
  ('d3000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d3001', 'open', 'Drafts not needed',
   'A brief that is long enough for the checks.', 5000000, 20, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());
update public.campaigns set drafts_required = true where id = 'd3000000-0000-0000-0000-000000000001';

insert into public.applications (id, campaign_id, creator_id, status)
select ('d3000000-0000-0000-0000-0000000a00' || lpad(n::text, 2, '0'))::uuid,
       case when n = 10 then 'd3000000-0000-0000-0000-000000000002'::uuid else 'd3000000-0000-0000-0000-000000000001'::uuid end,
       ('00000000-0000-0000-0000-0000000d31' || lpad(n::text, 2, '0'))::uuid, 'approved'
  from generate_series(1, 13) n;
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by)
select ('d3000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
       ('d3000000-0000-0000-0000-0000000a00' || lpad(n::text, 2, '0'))::uuid,
       case when n = 10 then 'd3000000-0000-0000-0000-000000000002'::uuid else 'd3000000-0000-0000-0000-000000000001'::uuid end,
       '00000000-0000-0000-0000-0000000d3001',
       ('00000000-0000-0000-0000-0000000d31' || lpad(n::text, 2, '0'))::uuid, 5000000, now() + interval '48 hours'
  from generate_series(1, 13) n;

-- Fund every hire by card, then every creator but creator 8 starts work.
do $$
declare
  n integer;
  started jsonb;
begin
  for n in 1..13 loop
    perform set_config('request.jwt.claims', '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}', true);
    started := public.start_payment(('d3000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid, true);
    perform public.record_card_payment(started ->> 'reference', (started ->> 'card_amount_kobo')::bigint,
      95406, 'evt-draftfn-' || n, '{}');
    if n <> 8 then
      perform set_config('request.jwt.claims', json_build_object('sub',
        'd3d3d3d3-0000-0000-0000-0000000d31' || lpad(n::text, 2, '0'))::text, true);
      perform public.start_engagement(('d3000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid);
    end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

select is((select array_agg(status::text order by id) from public.engagements
            where id::text like 'd3000000-0000-0000-0000-0000000e00%'),
  array['in_progress','in_progress','in_progress','in_progress','in_progress','in_progress','in_progress','funded',
        'in_progress','in_progress','in_progress','in_progress','in_progress'],
  'hire 8 is funded, the rest are in progress');

-- How many draft notices of one kind a person has for one hire.
create function pg_temp.cnt(k text, who uuid, hire integer)
returns integer language sql as $$
  select count(*)::integer from public.notifications n
   where n.kind::text = k and n.user_id = who
     and n.data ->> 'engagement_id' = ('d3000000-0000-0000-0000-0000000e00' || lpad(hire::text, 2, '0'))
$$;
create temporary table ids (hire integer, round integer, id uuid) on commit drop;
grant all on ids to authenticated;

create temporary table ledger_before on commit drop as
select count(*)::integer as n from public.ledger_entries;

-- Hire 1: sending a draft ----------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3102"}'; -- creator 2 (a stranger to hire 1)
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/f/1'], null) $$,
  'P0001', 'no_such_engagement', 'another creator cannot send a draft on hire 1');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}'; -- Ada
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/f/1'], null) $$,
  'P0001', 'no_such_engagement', 'the business cannot send a draft');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e00ff', array['https://drive.google.com/f/1'], null) $$,
  'P0001', 'no_such_engagement', 'a hire that does not exist reads the same');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3110"}'; -- creator 10 (no switch)
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0010', array['https://drive.google.com/f/1'], null) $$,
  'P0001', 'drafts_not_required', 'a campaign without the switch takes no draft');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3108"}'; -- creator 8 (funded, not started)
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0008', array['https://drive.google.com/f/1'], null) $$,
  'P0001', 'engagement_locked', 'no draft before work has started');

set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3101"}'; -- creator 1
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', null, null) $$,
  'P0001', 'draft_invalid', 'no links array is refused');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', '{}', null) $$,
  'P0001', 'draft_invalid', 'zero links are refused');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array[null]::text[], null) $$,
  'P0001', 'draft_invalid', 'a null link is refused');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001',
                      array(select 'https://drive.google.com/f/' || n from generate_series(1, 6) n), null) $$,
  'P0001', 'draft_invalid', 'six links are refused');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['http://drive.google.com/f/1'], null) $$,
  'P0001', 'draft_invalid', 'an http link is refused');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/f/1', 'https://drive.google.com/f/1'], null) $$,
  'P0001', 'draft_invalid', 'the same link twice is refused');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/a b'], null) $$,
  'P0001', 'draft_invalid', 'a link with a space in it is refused');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/' || repeat('a', 500)], null) $$,
  'P0001', 'draft_invalid', 'a link over 500 characters is refused');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/f/1'], repeat('c', 1001)) $$,
  'P0001', 'draft_invalid', 'a caption over 1,000 characters is refused');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/f/1'], 'Call me on 0803 123 4567') $$,
  'P0001', 'contact_details', 'a phone number in the caption is refused');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/f/1'], 'write to me@example.com') $$,
  'P0001', 'contact_details', 'an email address in the caption is refused');
reset role;
select is((select count(*)::integer from public.post_drafts where engagement_id = 'd3000000-0000-0000-0000-0000000e0001'), 0,
  'refused drafts wrote nothing');
select is((select count(*)::integer from public.moderation_events where user_id = '00000000-0000-0000-0000-0000000d3101'), 0,
  'and a refused caption is not a strike');

set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3101"}';
select lives_ok($$ insert into ids select 1, 1, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001',
                     array['  https://drive.google.com/f/1  ', 'https://youtu.be/abc'], '  First cut  ') $$,
  'creator 1 sends draft 1');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/f/2'], null) $$,
  'P0001', 'draft_pending', 'a second draft while one waits is refused');
reset role;

select is((select array[round::text, status, caption, links::text] from public.post_drafts
            where engagement_id = 'd3000000-0000-0000-0000-0000000e0001'),
  array['1', 'pending_review', 'First cut', '{https://drive.google.com/f/1,https://youtu.be/abc}'],
  'draft 1 is pending, with its links and caption trimmed');
select is((select review_by - created_at from public.post_drafts where engagement_id = 'd3000000-0000-0000-0000-0000000e0001'),
  interval '3 days', 'review_by is exactly three days after it was sent');
select is(pg_temp.cnt('draft_submitted', '00000000-0000-0000-0000-0000000d3001', 1), 1, 'Ada is told once');
select is((select data from public.notifications where kind = 'draft_submitted'
             and user_id = '00000000-0000-0000-0000-0000000d3001'
             and data ->> 'engagement_id' = 'd3000000-0000-0000-0000-0000000e0001') - 'review_by',
  jsonb_build_object('engagement_id', 'd3000000-0000-0000-0000-0000000e0001',
                     'campaign_id', 'd3000000-0000-0000-0000-000000000001',
                     'campaign_title', 'Drafts needed', 'name', 'Creator 1 Drafts'),
  'the notice carries the hire, the campaign, its title and the creator''s name');
select is((select (data ->> 'review_by')::timestamptz from public.notifications where kind = 'draft_submitted'
             and data ->> 'engagement_id' = 'd3000000-0000-0000-0000-0000000e0001'),
  (select review_by from public.post_drafts where engagement_id = 'd3000000-0000-0000-0000-0000000e0001'),
  'and the answer-by date');
select is((select count(*)::integer from public.notifications where user_id = '00000000-0000-0000-0000-0000000d3101'
             and kind::text like 'draft_%'), 0, 'the creator who sent it is not told');
select is((select status::text from public.engagements where id = 'd3000000-0000-0000-0000-0000000e0001'), 'in_progress',
  'the hire stays in progress');

-- Answering: strangers and the creator read no draft --------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3002"}'; -- Bola
select throws_ok($$ select public.approve_post_draft((select id from ids where hire = 1 and round = 1)) $$,
  'P0002', 'no_such_draft', 'another business cannot approve it');
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 1 and round = 1), array['Too dark']) $$,
  'P0002', 'no_such_draft', 'nor send it back');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3101"}'; -- creator 1
select throws_ok($$ select public.approve_post_draft((select id from ids where hire = 1 and round = 1)) $$,
  'P0002', 'no_such_draft', 'the creator cannot approve their own draft');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}'; -- Ada
select throws_ok($$ select public.approve_post_draft('d3000000-0000-0000-0000-000000000abc') $$,
  'P0002', 'no_such_draft', 'a draft that does not exist reads the same');
select throws_ok($$ select public.request_draft_changes('d3000000-0000-0000-0000-000000000abc', array['Too dark']) $$,
  'P0002', 'no_such_draft', 'for sending back too');

select is(public.approve_post_draft((select id from ids where hire = 1 and round = 1)), 'approved', 'Ada approves draft 1');
select throws_ok($$ select public.approve_post_draft((select id from ids where hire = 1 and round = 1)) $$,
  'P0001', 'draft_decided', 'approving twice is refused');
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 1 and round = 1), array['Too dark']) $$,
  'P0001', 'draft_decided', 'sending an approved draft back is refused');
reset role;

select is((select array[status, decided_by::text, (decided_at is not null)::text, change_reasons::text]
             from public.post_drafts where engagement_id = 'd3000000-0000-0000-0000-0000000e0001'),
  array['approved', '00000000-0000-0000-0000-0000000d3001', 'true', null],
  'the draft is approved by Ada, with a time and no reasons');
select is(pg_temp.cnt('draft_approved', '00000000-0000-0000-0000-0000000d3101', 1), 1, 'the creator is told once');
select is((select data from public.notifications where kind = 'draft_approved'
             and user_id = '00000000-0000-0000-0000-0000000d3101'),
  jsonb_build_object('engagement_id', 'd3000000-0000-0000-0000-0000000e0001',
                     'campaign_id', 'd3000000-0000-0000-0000-000000000001',
                     'campaign_title', 'Drafts needed', 'name', 'Ada Drafts Kitchen'),
  'with the hire, the campaign and the business''s name and nothing else');
select is(pg_temp.cnt('draft_approved', '00000000-0000-0000-0000-0000000d3001', 1), 0, 'Ada, who acted, is not told');

-- The gate, through the real submit_work() ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3101"}';
select lives_ok($$ select public.submit_work('d3000000-0000-0000-0000-0000000e0001', null, array['https://instagram.com/p/abc'], null) $$,
  'with an approved draft the final work goes in');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/f/9'], null) $$,
  'P0001', 'engagement_locked', 'no draft once final work exists');
reset role;
select is((select status::text from public.engagements where id = 'd3000000-0000-0000-0000-0000000e0001'), 'submitted',
  'the hire is submitted by the final work, not by the draft');

-- Hire 2: sending back, reasons, and the fourth draft ---------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3102"}'; -- creator 2
select lives_ok($$ insert into ids select 2, 1, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0002', array['https://drive.google.com/f/a'], null) $$,
  'creator 2 sends draft 1');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}'; -- Ada
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 2 and round = 1), null) $$,
  'P0001', 'reasons_required', 'no reasons are refused');
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 2 and round = 1), '{}') $$,
  'P0001', 'reasons_required', 'an empty list of reasons is refused');
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 2 and round = 1), array['ok']) $$,
  'P0001', 'reasons_required', 'a two-character reason is refused');
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 2 and round = 1), array_fill('Too dark'::text, array[6])) $$,
  'P0001', 'reasons_required', 'six reasons are refused');
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 2 and round = 1), array['Too dark', null]) $$,
  'P0001', 'reasons_required', 'a null reason is refused');
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 2 and round = 1), array[repeat('r', 501)]) $$,
  'P0001', 'reasons_required', 'a reason over 500 characters is refused');
select is(public.request_draft_changes((select id from ids where hire = 2 and round = 1), array['  Too dark  ', 'Show the product']),
  'changes_requested', 'Ada sends draft 1 back');
reset role;
select is((select array[status, decided_by::text, change_reasons::text] from public.post_drafts
            where engagement_id = 'd3000000-0000-0000-0000-0000000e0002' and round = 1),
  array['changes_requested', '00000000-0000-0000-0000-0000000d3001', '{"Too dark","Show the product"}'],
  'the reasons are stored, trimmed, with Ada as the decider');
select is((select data from public.notifications where kind = 'draft_changes_requested'
             and user_id = '00000000-0000-0000-0000-0000000d3102'),
  jsonb_build_object('engagement_id', 'd3000000-0000-0000-0000-0000000e0002',
                     'campaign_id', 'd3000000-0000-0000-0000-000000000001',
                     'campaign_title', 'Drafts needed', 'name', 'Ada Drafts Kitchen',
                     'reasons', jsonb_build_array('Too dark', 'Show the product')),
  'the creator is told, with the reasons as a list');
select is(pg_temp.cnt('draft_changes_requested', '00000000-0000-0000-0000-0000000d3001', 2), 0, 'Ada is not told');

set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3102"}';
select lives_ok($$ insert into ids select 2, 2, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0002', array['https://drive.google.com/f/b'], null) $$,
  'after a change request the creator sends draft 2');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select is(public.request_draft_changes((select id from ids where hire = 2 and round = 2), array['Louder audio']), 'changes_requested',
  'draft 2 is sent back');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3102"}';
select lives_ok($$ insert into ids select 2, 3, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0002', array['https://drive.google.com/f/c'], null) $$,
  'creator 2 sends draft 3');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select is(public.request_draft_changes((select id from ids where hire = 2 and round = 3), array['Shorter']), 'changes_requested',
  'draft 3 is sent back');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3102"}';
select lives_ok($$ insert into ids select 2, 4, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0002', array['https://drive.google.com/f/d'], null) $$,
  'creator 2 sends draft 4');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 2 and round = 4), array['One more thing']) $$,
  'P0001', 'approval_only', 'the fourth draft cannot be sent back');
reset role;
select is((select array[status, change_reasons::text] from public.post_drafts
            where engagement_id = 'd3000000-0000-0000-0000-0000000e0002' and round = 4),
  array['pending_review', null], 'the refused request left draft 4 untouched');
select is(pg_temp.cnt('draft_changes_requested', '00000000-0000-0000-0000-0000000d3102', 2), 3,
  'and sent the creator no fourth notice');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select is(public.approve_post_draft((select id from ids where hire = 2 and round = 4)), 'approved', 'but it can be approved');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3102"}';
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0002', array['https://drive.google.com/f/e'], null) $$,
  'P0001', 'draft_already_approved', 'after the approval no further draft is accepted');
reset role;
select is((select count(*)::integer from public.post_drafts where engagement_id = 'd3000000-0000-0000-0000-0000000e0002'), 4,
  'hire 2 has four drafts');
select ok((select bool_and(change_reasons is not null) from public.post_drafts
            where engagement_id = 'd3000000-0000-0000-0000-0000000e0002' and status = 'changes_requested'),
  'every sent-back draft has reasons');
select ok((select bool_and(change_reasons is null) from public.post_drafts
            where engagement_id = 'd3000000-0000-0000-0000-0000000e0002' and status <> 'changes_requested'),
  'and no other draft has any');

-- Hire 3: past the review date, answered by approving ---------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3103"}';
select lives_ok($$ insert into ids select 3, 1, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0003', array['https://drive.google.com/f/a'], null) $$,
  'creator 3 sends a draft');
reset role;
update public.post_drafts set review_by = now() - interval '1 minute' where engagement_id = 'd3000000-0000-0000-0000-0000000e0003';
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select is(public.approve_post_draft((select id from ids where hire = 3 and round = 1)), 'auto_approved',
  'Ada approving after the date is answered auto_approved, not an error');
select throws_ok($$ select public.approve_post_draft((select id from ids where hire = 3 and round = 1)) $$,
  'P0001', 'draft_decided', 'and the draft is then decided');
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 3 and round = 1), array['Too late']) $$,
  'P0001', 'draft_decided', 'sending it back is refused');
reset role;
select is((select array[status, decided_by::text, (decided_at is not null)::text, change_reasons::text]
             from public.post_drafts where engagement_id = 'd3000000-0000-0000-0000-0000000e0003'),
  array['auto_approved', null, 'true', null], 'the draft is auto_approved with nobody as the decider and no reasons');
select is(pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3001', 3), 1, 'Ada gets one auto-approval notice');
select is(pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3103', 3), 1, 'and so does the creator');
select is((select data from public.notifications where kind = 'draft_auto_approved'
             and user_id = '00000000-0000-0000-0000-0000000d3103'),
  jsonb_build_object('engagement_id', 'd3000000-0000-0000-0000-0000000e0003',
                     'campaign_id', 'd3000000-0000-0000-0000-000000000001',
                     'campaign_title', 'Drafts needed', 'name', 'Ada Drafts Kitchen',
                     'review_by', to_jsonb((select review_by from public.post_drafts
                                             where engagement_id = 'd3000000-0000-0000-0000-0000000e0003'))),
  'the creator''s notice names the business and the lapsed date');
select is((select data ->> 'name' from public.notifications where kind = 'draft_auto_approved'
             and user_id = '00000000-0000-0000-0000-0000000d3001'), 'Creator 3 Drafts',
  'Ada''s names the creator');
select is(pg_temp.cnt('draft_approved', '00000000-0000-0000-0000-0000000d3103', 3), 0, 'nobody got an "approved" notice');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3103"}';
select lives_ok($$ select public.submit_work('d3000000-0000-0000-0000-0000000e0003', null, array['https://instagram.com/p/abc'], null) $$,
  'an auto-approved draft opens the gate too');
reset role;

-- Hire 4: past the review date, answered by sending back ------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3104"}';
select lives_ok($$ insert into ids select 4, 1, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0004', array['https://drive.google.com/f/a'], null) $$,
  'creator 4 sends a draft');
reset role;
update public.post_drafts set review_by = now() - interval '1 second' where engagement_id = 'd3000000-0000-0000-0000-0000000e0004';
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select is(public.request_draft_changes((select id from ids where hire = 4 and round = 1), array['Too late']), 'auto_approved',
  'sending back after the date is answered auto_approved');
reset role;
select is((select array[status, change_reasons::text] from public.post_drafts where engagement_id = 'd3000000-0000-0000-0000-0000000e0004'),
  array['auto_approved', null], 'the draft stays auto_approved with no reasons');
select is(pg_temp.cnt('draft_changes_requested', '00000000-0000-0000-0000-0000000d3104', 4), 0, 'no change-request notice went out');
select is(pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3001', 4)
        + pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3104', 4), 2,
  'exactly one auto-approval notice per person');

-- Hire 6: a denied final submission needs no new draft ---------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3106"}';
select lives_ok($$ insert into ids select 6, 1, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0006', array['https://drive.google.com/f/a'], null) $$,
  'creator 6 sends a draft');
select throws_ok($$ select public.submit_work('d3000000-0000-0000-0000-0000000e0006', null, array['https://instagram.com/p/abc'], null) $$,
  'P0001', 'draft_not_approved', 'final work is refused while the draft waits');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select is(public.approve_post_draft((select id from ids where hire = 6 and round = 1)), 'approved', 'Ada approves it');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3106"}';
select lives_ok($$ select public.submit_work('d3000000-0000-0000-0000-0000000e0006', null, array['https://instagram.com/p/abc'], null) $$,
  'the final work goes in');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select is(public.deny_submission('d3000000-0000-0000-0000-0000000e0006', array['Not what we agreed']), 'denied', 'Ada denies it');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3106"}';
select lives_ok($$ select public.submit_work('d3000000-0000-0000-0000-0000000e0006', null, array['https://instagram.com/p/def'], null) $$,
  'the creator resubmits with no new draft');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0006', array['https://drive.google.com/f/z'], null) $$,
  'P0001', 'engagement_locked', 'and cannot send another draft on a hire that is no longer in progress');
reset role;
select is((select count(*)::integer from public.post_drafts where engagement_id = 'd3000000-0000-0000-0000-0000000e0006'), 1,
  'hire 6 still has its one draft');

-- Hire 11: a lapsed draft counts as approved, so no new draft ----------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3111"}';
select lives_ok($$ insert into ids select 11, 1, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0011', array['https://drive.google.com/f/a'], null) $$,
  'creator 11 sends a draft');
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0011', array['https://drive.google.com/f/b'], null) $$,
  'P0001', 'draft_pending', 'while it waits and is inside its three days, draft_pending still answers first');
reset role;
update public.post_drafts set review_by = now() - interval '1 minute' where engagement_id = 'd3000000-0000-0000-0000-0000000e0011';
set local role authenticated;
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0011', array['https://drive.google.com/f/b'], null) $$,
  'P0001', 'draft_already_approved', 'once it has lapsed the lapse approves it and a new draft is refused');
reset role;
select is((select array_agg(round::text || ':' || status order by round) from public.post_drafts
            where engagement_id = 'd3000000-0000-0000-0000-0000000e0011'),
  array['1:pending_review'], 'the error undid the lapse (the job or an answer writes it), and no second draft was stored');
select is(pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3001', 11)
        + pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3111', 11), 0, 'so no notice went out yet');
-- Once the lapse is written (here by Ada answering), a new draft is still refused.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select is(public.approve_post_draft((select id from ids where hire = 11 and round = 1)), 'auto_approved',
  'Ada''s answer writes the lapse and is told auto_approved');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3111"}';
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0011', array['https://drive.google.com/f/b'], null) $$,
  'P0001', 'draft_already_approved', 'with the auto-approval stored, a new draft is still refused');
reset role;
select is(pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3001', 11)
        + pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3111', 11), 2, 'one notice each, from the one write');

-- Hire 9: a draft on any host is accepted by the database, by design ---------------------------------------------------------
-- The file and video host allow-list is checked only in the app (parseDraftForm),
-- as for delivered work. The database checks the shape: https, no spaces, 1 to 5
-- different links. This draft stays pending for the read tests below.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3109"}';
select lives_ok($$ insert into ids select 9, 1, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0009',
                     array['https://www.tiktok.com/@a/video/1'], null) $$,
  'an https link on a host that is not on the allow-list is accepted at the database layer (the app refuses it first)');
reset role;

-- Hire 13: the limit of four drafts is a backstop ---------------------------------------------------------------------------------
-- Every route to a fourth draft ends in approval, so four sent-back drafts cannot happen
-- through the functions; the owner writes them here to prove the limit still holds.
insert into public.post_drafts (engagement_id, round, links, review_by, status, decided_at, decided_by, change_reasons)
select 'd3000000-0000-0000-0000-0000000e0013', r, array['https://drive.google.com/f/' || r], now(), 'changes_requested', now(),
       '00000000-0000-0000-0000-0000000d3001', array['Too dark']
  from generate_series(1, 4) r;
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3113"}';
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0013', array['https://drive.google.com/f/9'], null) $$,
  'P0001', 'no_drafts_left', 'a fifth draft is refused by the limit when none is approved');
reset role;

-- Hire 12: lapsed and unanswered, only read ---------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3112"}';
select lives_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0012', array['https://drive.google.com/f/a'], null) $$,
  'creator 12 sends a draft');
reset role;
update public.post_drafts set review_by = now() - interval '1 minute' where engagement_id = 'd3000000-0000-0000-0000-0000000e0012';

-- No money moved and no hire changed status because of a draft ----------------------------------------------------------------
select is((select count(*)::integer from public.ledger_entries), (select n from ledger_before),
  'no ledger row was written by any draft step');
select is((select array_agg(status::text order by id) from public.engagements
            where id in ('d3000000-0000-0000-0000-0000000e0002', 'd3000000-0000-0000-0000-0000000e0004',
                         'd3000000-0000-0000-0000-0000000e0011', 'd3000000-0000-0000-0000-0000000e0012')),
  array['in_progress', 'in_progress', 'in_progress', 'in_progress'],
  'hires with drafts, answered or not, are still in progress');

-- Hires that ended: 5 withdrawn, 7 disputed -----------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3105"}';
select lives_ok($$ insert into ids select 5, 1, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0005', array['https://drive.google.com/f/a'], null) $$,
  'creator 5 sends a draft');
select lives_ok($$ select public.withdraw_from_engagement('d3000000-0000-0000-0000-0000000e0005') $$, 'then withdraws from the hire');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3107"}';
select lives_ok($$ insert into ids select 7, 1, public.submit_post_draft('d3000000-0000-0000-0000-0000000e0007', array['https://drive.google.com/f/a'], null) $$,
  'creator 7 sends a draft');
reset role;
update public.engagements set status = 'disputed' where id = 'd3000000-0000-0000-0000-0000000e0007';
update public.post_drafts set review_by = now() - interval '1 minute'
 where engagement_id in ('d3000000-0000-0000-0000-0000000e0005', 'd3000000-0000-0000-0000-0000000e0007');

set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select throws_ok($$ select public.approve_post_draft((select id from ids where hire = 5 and round = 1)) $$,
  'P0001', 'engagement_locked', 'a withdrawn hire''s draft cannot be approved, even past its date');
select throws_ok($$ select public.request_draft_changes((select id from ids where hire = 5 and round = 1), array['Too late']) $$,
  'P0001', 'engagement_locked', 'nor sent back');
select throws_ok($$ select public.approve_post_draft((select id from ids where hire = 7 and round = 1)) $$,
  'P0001', 'engagement_locked', 'a disputed hire''s draft cannot be approved');
select is((select (public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0005') -> 'drafts' -> 0 ->> 'effective_status')),
  'closed', 'a waiting draft on a withdrawn hire reads closed');
select is((select (public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0007') -> 'drafts' -> 0 ->> 'effective_status')),
  'closed', 'and on a disputed hire');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3105"}';
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0005', array['https://drive.google.com/f/z'], null) $$,
  'P0001', 'engagement_locked', 'a withdrawn creator cannot send another draft');
reset role;
select is((select array_agg(status order by engagement_id) from public.post_drafts
            where engagement_id in ('d3000000-0000-0000-0000-0000000e0005', 'd3000000-0000-0000-0000-0000000e0007')),
  array['pending_review', 'pending_review'], 'neither draft was approved by the refused answers or the reads');
select is((select count(*)::integer from public.notifications
            where kind::text in ('draft_auto_approved', 'draft_approved', 'draft_changes_requested', 'draft_reminder')
              and data ->> 'engagement_id' in ('d3000000-0000-0000-0000-0000000e0005', 'd3000000-0000-0000-0000-0000000e0007')), 0,
  'and nobody was sent a notice about them');

-- The internal helper has no grants ------------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select throws_ok($$ select public.auto_approve_post_draft_if_overdue((select id from ids where hire = 12 and round = 1)) $$,
  '42501', null, 'signed-in people cannot call the auto-approve helper');
reset role;
set local role service_role;
select throws_ok($$ select public.auto_approve_post_draft_if_overdue('d3000000-0000-0000-0000-000000000abc') $$,
  '42501', null, 'nor the service role');
reset role;
set local role anon;
select throws_ok($$ select public.submit_post_draft('d3000000-0000-0000-0000-0000000e0001', array['https://drive.google.com/f/1'], null) $$,
  '42501', null, 'a signed-out visitor cannot send a draft');
select throws_ok($$ select public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0001') $$,
  '42501', null, 'nor read the drafts');
reset role;

-- The helper itself, as the function owner ---------------------------------------------------------------------------------------
insert into ids select 12, 1, id from public.post_drafts where engagement_id = 'd3000000-0000-0000-0000-0000000e0012' and round = 1;
select is(public.auto_approve_post_draft_if_overdue((select id from ids where hire = 12 and round = 1)), true,
  'the helper approves a lapsed draft on a running hire');
select is(public.auto_approve_post_draft_if_overdue((select id from ids where hire = 12 and round = 1)), false,
  'a second call does nothing');
select is(pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3001', 12)
        + pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3112', 12), 2, 'one notice each, not two');
select is(public.auto_approve_post_draft_if_overdue('d3000000-0000-0000-0000-000000000abc'), false, 'a missing draft answers false');
select is(public.auto_approve_post_draft_if_overdue((select id from ids where hire = 5 and round = 1)), false,
  'a lapsed draft on a withdrawn hire answers false');
select is(public.auto_approve_post_draft_if_overdue((select id from ids where hire = 7 and round = 1)), false,
  'and on a disputed hire');
select is((select count(*)::integer from public.post_drafts where status = 'pending_review'
            and engagement_id in ('d3000000-0000-0000-0000-0000000e0005', 'd3000000-0000-0000-0000-0000000e0007')), 2,
  'both stay pending');
-- A draft not yet due is left alone.
select is(public.auto_approve_post_draft_if_overdue((select id from ids where hire = 9 and round = 1)), false,
  'a draft still inside its three days is left alone');

-- Reading ---------------------------------------------------------------------------------------------------------------------------
create temporary table reads (who text, hire integer, j jsonb) on commit drop;
grant all on reads to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3101"}'; -- creator 1
select lives_ok($$ insert into reads select 'creator1', 1, public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0001') $$,
  'the creator reads their hire''s drafts');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}'; -- Ada
select lives_ok($$ insert into reads select 'ada', 1, public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0001') $$,
  'the business reads them');
insert into reads select 'ada', 2, public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0002');
insert into reads select 'ada', 10, public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0010');
insert into reads select 'ada', 9, public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0009');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3003"}'; -- Efe, an admin
select lives_ok($$ insert into reads select 'admin', 1, public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0001') $$,
  'an admin reads them');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3002"}'; -- Bola
select throws_ok($$ select public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0001') $$,
  'P0001', 'no_such_engagement', 'another business cannot read them');
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3102"}'; -- creator 2
select throws_ok($$ select public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0001') $$,
  'P0001', 'no_such_engagement', 'another creator cannot read them');
select throws_ok($$ select public.hire_post_drafts('d3000000-0000-0000-0000-0000000e00ff') $$,
  'P0001', 'no_such_engagement', 'a hire that does not exist reads the same');
reset role;

select is((select j -> 'required' from reads where who = 'ada' and hire = 1), 'true'::jsonb, 'the read says drafts are required');
select is((select array[(j ->> 'rounds_used'), (j ->> 'rounds_left')] from reads where who = 'ada' and hire = 1),
  array['1', '3'], 'one round used, three left');
select is((select j -> 'drafts' -> 0 ->> 'effective_status' from reads where who = 'ada' and hire = 1), 'approved',
  'an approved draft keeps its status after the final work was sent');
select is((select j -> 'drafts' -> 0 -> 'links' from reads where who = 'creator1' and hire = 1),
  '["https://drive.google.com/f/1", "https://youtu.be/abc"]'::jsonb, 'the links come back as a list');
select is((select j from reads where who = 'creator1' and hire = 1), (select j from reads where who = 'admin' and hire = 1),
  'everyone allowed sees the same thing');
select is((select array[j ->> 'rounds_used', j ->> 'rounds_left'] from reads where who = 'ada' and hire = 2),
  array['4', '0'], 'hire 2 has used all four rounds');
select is((select array_agg(d ->> 'round' order by (d ->> 'round')::int) from reads, jsonb_array_elements(j -> 'drafts') d
            where who = 'ada' and hire = 2), array['1', '2', '3', '4'], 'drafts come in round order');
select is((select j -> 'drafts' -> 0 -> 'change_reasons' from reads where who = 'ada' and hire = 2),
  '["Too dark", "Show the product"]'::jsonb, 'sent-back drafts show their reasons');
select is((select j -> 'drafts' -> 3 -> 'change_reasons' from reads where who = 'ada' and hire = 2), 'null'::jsonb,
  'and an approved one shows none');
select is((select j from reads where who = 'ada' and hire = 10), '{"required": false, "rounds_used": 0, "rounds_left": 4, "drafts": []}'::jsonb,
  'a campaign without the switch reads not required, with no drafts');
select is((select j -> 'drafts' -> 0 ->> 'effective_status' from reads where who = 'ada' and hire = 9), 'pending_review',
  'a draft inside its three days reads pending_review');

-- A lapsed draft reads auto_approved without the read writing anything.
update public.post_drafts set review_by = now() - interval '1 minute'
 where engagement_id = 'd3000000-0000-0000-0000-0000000e0009' and round = 1;
set local role authenticated;
set local request.jwt.claims = '{"sub": "d3d3d3d3-0000-0000-0000-0000000d3001"}';
select is((select public.hire_post_drafts('d3000000-0000-0000-0000-0000000e0009') -> 'drafts' -> 0 ->> 'effective_status'),
  'auto_approved', 'a pending draft past its date reads auto_approved');
reset role;
select is((select status from public.post_drafts where engagement_id = 'd3000000-0000-0000-0000-0000000e0009' and round = 1),
  'pending_review', 'but the read left the stored status alone');
select is(pg_temp.cnt('draft_auto_approved', '00000000-0000-0000-0000-0000000d3001', 9), 0,
  'and sent no notice');

select * from finish();
rollback;
