-- Proves the post drafts schema (migration 20261223100100): the campaign switch
-- (default off, only the owner of a draft campaign sets it, never on a
-- per-click campaign), the post_drafts table's shape and its closed doors (RLS
-- on, no policy, no grant to any role), and the gate on submissions: a hire on
-- a drafts-required campaign cannot send final work until a draft of its own
-- is approved or auto-approved. Nothing here moves money.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(52);

-- Ada owns the campaigns, Bola is another business, creators 1..7 are hired by Ada.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000dd001', 'dddddddd-0000-0000-0000-0000000dd001', 'ada.drafts@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000dd002', 'dddddddd-0000-0000-0000-0000000dd002', 'bola.drafts@example.com', 'business');
insert into public.users (id, auth_user_id, email, role)
select ('00000000-0000-0000-0000-0000000dd1' || lpad(n::text, 2, '0'))::uuid,
       ('dddddddd-0000-0000-0000-0000000dd1' || lpad(n::text, 2, '0'))::uuid,
       'c' || n || '.drafts@example.com', 'influencer'
  from generate_series(1, 7) n;
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000dd001', 'Ada Drafts Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000dd002', 'Bola Drafts Shop', 'Bola A', 'Oyo', 'Ibadan');

-- 1: fixed draft. 2: per-click draft. 3: open fixed campaign (not a draft).
-- 4: open fixed campaign created plainly (the switch stays off).
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by) values
  ('dd000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000dd001', 'draft', 'Drafts fixed draft',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20);
insert into public.campaigns (id, business_id, status, title, brief, payment_model, cpc_kobo, price_kobo, places,
                              destination_url, applications_close_on, deliver_by) values
  ('dd000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000dd001', 'draft', 'Drafts per-click draft',
   'A brief that is long enough for the checks.', 'per_click', 5000, 500000, 2, 'https://shop.example.com/x',
   public.lagos_today() + 10, public.lagos_today() + 20);
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('dd000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000dd001', 'open', 'Drafts open campaign',
   'A brief that is long enough for the checks.', 5000000, 20, public.lagos_today() + 10, public.lagos_today() + 20, now(), now()),
  ('dd000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000dd001', 'open', 'Drafts plain campaign',
   'A brief that is long enough for the checks.', 5000000, 20, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());

-- The switch ---------------------------------------------------------------------------------------------
select is((select drafts_required from public.campaigns where id = 'dd000000-0000-0000-0000-000000000001'), false,
  'a campaign made without the switch reads drafts_required = false');
select is((select is_nullable from information_schema.columns
            where table_schema = 'public' and table_name = 'campaigns' and column_name = 'drafts_required'), 'NO',
  'the column is not nullable');

set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd001"}'; -- Ada
select throws_ok($$ update public.campaigns set drafts_required = true where id = 'dd000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'the owner cannot write the column directly (no column grant)');
select throws_ok($$ select public.set_campaign_drafts_required('dd000000-0000-0000-0000-000000000002', true) $$,
  'P0001', 'drafts_not_available', 'a per-click campaign cannot require drafts');
select lives_ok($$ select public.set_campaign_drafts_required('dd000000-0000-0000-0000-000000000002', false) $$,
  'but switching it off is harmless');
select throws_ok($$ select public.set_campaign_drafts_required('dd000000-0000-0000-0000-000000000003', true) $$,
  'P0002', 'no draft campaign with that id', 'a campaign that has left draft cannot be changed');
select throws_ok($$ select public.set_campaign_drafts_required('dd000000-0000-0000-0000-0000000000ff', true) $$,
  'P0002', 'no draft campaign with that id', 'a campaign that does not exist is refused the same way');
select lives_ok($$ select public.set_campaign_drafts_required('dd000000-0000-0000-0000-000000000001', true) $$,
  'the owner switches drafts on for a fixed-price draft');
select is((select drafts_required from public.campaigns where id = 'dd000000-0000-0000-0000-000000000001'), true,
  'and it reads true');
select lives_ok($$ select public.set_campaign_drafts_required('dd000000-0000-0000-0000-000000000001', false) $$,
  'and off again');
select is((select drafts_required from public.campaigns where id = 'dd000000-0000-0000-0000-000000000001'), false,
  'and it reads false');

set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd002"}'; -- Bola
select throws_ok($$ select public.set_campaign_drafts_required('dd000000-0000-0000-0000-000000000001', true) $$,
  'P0002', 'no draft campaign with that id', 'another business cannot switch it');
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd101"}'; -- a creator
select throws_ok($$ select public.set_campaign_drafts_required('dd000000-0000-0000-0000-000000000001', true) $$,
  'P0002', 'no draft campaign with that id', 'a creator cannot switch it');
reset role;
select is((select drafts_required from public.campaigns where id = 'dd000000-0000-0000-0000-000000000001'), false,
  'none of the refusals changed the campaign');

set local role anon;
select throws_ok($$ select public.set_campaign_drafts_required('dd000000-0000-0000-0000-000000000001', true) $$,
  '42501', null, 'a signed-out visitor cannot call it');
reset role;

-- The database's own check, whoever writes (the function's refusal is not the only guard).
select throws_ok($$ update public.campaigns set drafts_required = true where id = 'dd000000-0000-0000-0000-000000000002' $$,
  '23514', null, 'the check refuses drafts on a per-click campaign even as the database owner');
select throws_like($$ update public.campaigns set drafts_required = true where id = 'dd000000-0000-0000-0000-000000000002' $$,
  '%campaigns_drafts_fixed_check%', 'by name');

-- The table's closed doors ------------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.post_drafts'::regclass), 'row level security is on');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'post_drafts'), 0,
  'and there is no policy');
select ok(not exists (
  select 1 from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'post_drafts'
     and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')),
  'no role has any grant on the table');

-- Hires: 1..6 on the drafts-required campaign (3 on a campaign switched on below), 7 on a plain campaign.
update public.campaigns set drafts_required = true where id = 'dd000000-0000-0000-0000-000000000003';
insert into public.applications (id, campaign_id, creator_id, status)
select ('dd000000-0000-0000-0000-0000000a00' || lpad(n::text, 2, '0'))::uuid,
       case when n = 7 then 'dd000000-0000-0000-0000-000000000004'::uuid else 'dd000000-0000-0000-0000-000000000003'::uuid end,
       ('00000000-0000-0000-0000-0000000dd1' || lpad(n::text, 2, '0'))::uuid, 'approved'
  from generate_series(1, 7) n;
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by)
select ('dd000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
       ('dd000000-0000-0000-0000-0000000a00' || lpad(n::text, 2, '0'))::uuid,
       case when n = 7 then 'dd000000-0000-0000-0000-000000000004'::uuid else 'dd000000-0000-0000-0000-000000000003'::uuid end,
       '00000000-0000-0000-0000-0000000dd001',
       ('00000000-0000-0000-0000-0000000dd1' || lpad(n::text, 2, '0'))::uuid, 5000000, now() + interval '48 hours'
  from generate_series(1, 7) n;

-- No role reads or writes the table directly.
set local role authenticated;
set local request.jwt.claims = '{"sub": "dddddddd-0000-0000-0000-0000000dd001"}';
select throws_ok($$ select * from public.post_drafts $$, '42501', null, 'a signed-in business cannot read drafts directly');
select throws_ok($$ insert into public.post_drafts (engagement_id, round, links, review_by)
                    values ('dd000000-0000-0000-0000-0000000e0001', 1, array['https://x.com/p/1'], now() + interval '3 days') $$,
  '42501', null, 'nor insert one');
select throws_ok($$ update public.post_drafts set caption = 'x' $$, '42501', null, 'nor update one');
reset role;
set local role service_role;
select throws_ok($$ select * from public.post_drafts $$, '42501', null, 'the service role cannot read the table either');
select throws_ok($$ insert into public.post_drafts (engagement_id, round, links, review_by)
                    values ('dd000000-0000-0000-0000-0000000e0001', 1, array['https://x.com/p/1'], now() + interval '3 days') $$,
  '42501', null, 'nor write it');
reset role;
set local role anon;
select throws_ok($$ select * from public.post_drafts $$, '42501', null, 'a signed-out visitor cannot read it');
reset role;

-- The table's own constraints, as the function owner ------------------------------------------------------
create function pg_temp.draft(hire integer, rnd integer, st text, links text[] default array['https://x.com/p/1'],
                              cap text default null, decided boolean default null, actor uuid default null,
                              reasons text[] default null)
returns void language sql as $$
  insert into public.post_drafts (engagement_id, round, status, links, caption, review_by, decided_at, decided_by, change_reasons)
  values (('dd000000-0000-0000-0000-0000000e00' || lpad(hire::text, 2, '0'))::uuid, rnd, st, links, cap,
          now() + interval '3 days',
          case when coalesce(decided, st <> 'pending_review') then now() end, actor, reasons)
$$;

select throws_ok($$ select pg_temp.draft(1, 0, 'pending_review') $$, '23514', null, 'round 0 is refused');
select throws_ok($$ select pg_temp.draft(1, 5, 'pending_review') $$, '23514', null, 'round 5 is refused');
select throws_ok($$ select pg_temp.draft(1, 1, 'pending_review', '{}') $$, '23514', null, 'a draft needs at least one link');
select throws_ok($$ select pg_temp.draft(1, 1, 'pending_review', array_fill('https://x.com/p'::text, array[6])) $$,
  '23514', null, 'six links are refused');
select throws_ok($$ select pg_temp.draft(1, 1, 'pending_review', cap => '') $$, '23514', null, 'an empty caption is refused');
select throws_ok($$ select pg_temp.draft(1, 1, 'pending_review', cap => ' padded ') $$, '23514', null, 'a padded caption is refused');
select throws_ok($$ select pg_temp.draft(1, 1, 'pending_review', cap => repeat('c', 1001)) $$, '23514', null,
  'a caption over 1,000 characters is refused');
select throws_ok($$ select pg_temp.draft(1, 1, 'rejected') $$, '23514', null, 'an unknown status is refused');
select throws_ok($$ select pg_temp.draft(1, 1, 'pending_review', decided => true) $$, '23514', null,
  'a pending draft cannot carry a decision time');
select throws_ok($$ select pg_temp.draft(1, 1, 'approved', actor => null) $$, '23514', null, 'an approval needs the person who made it');
select throws_ok($$ select pg_temp.draft(1, 1, 'auto_approved', actor => '00000000-0000-0000-0000-0000000dd001') $$,
  '23514', null, 'an auto-approval has no person');
select throws_ok($$ select pg_temp.draft(1, 1, 'changes_requested', actor => '00000000-0000-0000-0000-0000000dd001') $$,
  '23514', null, 'a change request needs reasons');
select throws_ok($$ select pg_temp.draft(1, 1, 'changes_requested', actor => '00000000-0000-0000-0000-0000000dd001',
                      reasons => array_fill('Too dark'::text, array[6])) $$, '23514', null, 'six reasons are refused');
select throws_ok($$ select pg_temp.draft(1, 1, 'approved', actor => '00000000-0000-0000-0000-0000000dd001', reasons => array['Too dark']) $$,
  '23514', null, 'an approval carries no reasons');

select lives_ok($$ select pg_temp.draft(1, 1, 'pending_review') $$, 'a valid pending draft is stored');
select throws_ok($$ select pg_temp.draft(1, 2, 'pending_review') $$, '23505', null, 'a hire has at most one pending draft');
select throws_ok($$ select pg_temp.draft(1, 1, 'auto_approved') $$, '23505', null, 'a round is used once per hire');

-- The gate on submissions ---------------------------------------------------------------------------------
select pg_temp.draft(3, 1, 'changes_requested', actor => '00000000-0000-0000-0000-0000000dd001', reasons => array['Too dark']);
select pg_temp.draft(4, 1, 'approved', actor => '00000000-0000-0000-0000-0000000dd001');
select pg_temp.draft(5, 1, 'auto_approved');
-- Hire 2 has no draft; hire 1 has a pending one; hire 3 was sent back; hire 6 has an approved draft on a different hire only.

create function pg_temp.submit(hire integer)
returns void language sql as $$
  insert into public.submissions (engagement_id, round, links, review_deadline_at)
  values (('dd000000-0000-0000-0000-0000000e00' || lpad(hire::text, 2, '0'))::uuid, 1,
          array['https://x.com/p/1'], now() + interval '7 days')
$$;

select throws_ok($$ select pg_temp.submit(2) $$, 'P0001', 'draft_not_approved', 'no draft: the final work is refused');
select throws_ok($$ select pg_temp.submit(1) $$, 'P0001', 'draft_not_approved', 'a pending draft: refused');
select throws_ok($$ select pg_temp.submit(3) $$, 'P0001', 'draft_not_approved', 'a draft sent back for changes: refused');
select throws_ok($$ select pg_temp.submit(6) $$, 'P0001', 'draft_not_approved',
  'another hire''s approved draft does not count');
select lives_ok($$ select pg_temp.submit(4) $$, 'an approved draft: the final work is accepted');
select lives_ok($$ select pg_temp.submit(5) $$, 'an auto-approved draft: accepted');
select lives_ok($$ select pg_temp.submit(7) $$, 'a campaign without the switch is unaffected');
select is((select count(*)::int from public.submissions where engagement_id::text like 'dd000000-0000-0000-0000-0000000e00%'), 3,
  'only the three allowed submissions were written');
select is((select count(*)::int from public.ledger_entries where engagement_id::text like 'dd000000-0000-0000-0000-0000000e00%'), 0,
  'and no money moved');

select * from finish();
rollback;
