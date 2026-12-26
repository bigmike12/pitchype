-- The campaign page once a campaign stops taking applications
-- (closed_campaign_page migration): a creator who applied or was hired can still
-- read it; anyone else is told it has stopped, with no details; drafts stay
-- unfindable, and a campaign an admin took down shows nobody its details.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(21);

-- Ada (business), Chidi (applied), Dayo (didn't), Efe (admin).
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cc001', 'cccccccc-0000-0000-0000-0000000cc001', 'ada.cc@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cc002', 'cccccccc-0000-0000-0000-0000000cc002', 'chidi.cc@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc003', 'cccccccc-0000-0000-0000-0000000cc003', 'dayo.cc@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cc004', 'cccccccc-0000-0000-0000-0000000cc004', 'efe.cc@example.com', 'admin');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000cc001', 'Ada Closed Store', 'Ada Obi', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000cc002', 'Chidi Closed Test', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000cc003', 'Dayo Closed Test', 'Lagos', 'Yaba', '{fashion}', true);

create function pg_temp.make(
  name text, status text, closes_in integer, published boolean,
  removed text default null, source text default 'campaign')
returns void language sql as $$
  insert into public.campaigns (business_id, title, brief, price_kobo, places, status, source,
                                applications_close_on, deliver_by, published_at, removed_reason)
  values ('00000000-0000-0000-0000-0000000cc001', name, 'A brief that is long enough for the checks.',
          2000000, 3, status::public.campaign_status, source,
          public.lagos_today() + closes_in, public.lagos_today() + 10,
          case when published then now() end, removed);
$$;
select pg_temp.make('CC open', 'open', 5, true);
select pg_temp.make('CC closed', 'closed', 5, true);
select pg_temp.make('CC paused', 'paused', 5, true);
select pg_temp.make('CC completed', 'completed', 5, true);
select pg_temp.make('CC past', 'open', -1, true);
select pg_temp.make('CC removed', 'closed', 5, true, 'Broke the rules.');
select pg_temp.make('CC draft', 'draft', 5, false);
select pg_temp.make('CC hidden', 'in_progress', 5, true, null, 'rate_card');

-- Chidi applied to every one of them.
insert into public.applications (campaign_id, creator_id, status)
select id, '00000000-0000-0000-0000-0000000cc002', 'submitted'
  from public.campaigns where title like 'CC %';

-- Security definer: creators can't read the table to find an id.
create function pg_temp.id(name text) returns uuid language sql security definer as $$
  select id from public.campaigns where title = name
$$;
create function pg_temp.page(name text) returns text language sql as $$
  select case when public.get_campaign(pg_temp.id(name)) is null then 'no page' else 'page' end
$$;

select ok(not has_function_privilege('anon', 'public.campaign_no_longer_open(uuid)', 'execute'),
  'signed-out people cannot ask');

set local role authenticated;

-- Chidi, who applied ----------------------------------------------------------------
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000cc002"}';
select is(pg_temp.page('CC open'), 'page', 'an open campaign has its page');
select is(pg_temp.page('CC closed'), 'page', 'an applicant keeps the page once it is closed');
select is(pg_temp.page('CC paused'), 'page', 'or paused');
select is(pg_temp.page('CC completed'), 'page', 'or completed');
select is(pg_temp.page('CC past'), 'page', 'or past its deadline');
select is(public.get_campaign(pg_temp.id('CC closed'))->>'status', 'closed', 'and it says so');
select is(pg_temp.page('CC removed'), 'no page', 'but not one an admin took down');
select is(public.campaign_no_longer_open(pg_temp.id('CC removed')), true, 'which reads as no longer open');
select is(pg_temp.page('CC draft'), 'no page', 'nor a draft');
select is(pg_temp.page('CC hidden'), 'no page', 'nor the hidden campaign behind a request');
select is(public.campaign_no_longer_open(pg_temp.id('CC hidden')), false, 'which is not announced either');

-- Dayo, who didn't apply ------------------------------------------------------------
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000cc003"}';
select is(pg_temp.page('CC closed'), 'no page', 'someone who did not apply gets no details');
select is(public.campaign_no_longer_open(pg_temp.id('CC closed')), true, 'only that it has stopped');
select is(public.campaign_no_longer_open(pg_temp.id('CC past')), true, 'also after the deadline');
select is(public.campaign_no_longer_open(pg_temp.id('CC open')), false, 'an open one has not');
select is(public.campaign_no_longer_open(pg_temp.id('CC draft')), false, 'a draft is never announced');
select is(public.campaign_no_longer_open(gen_random_uuid()), false, 'nor one that does not exist');

-- Others --------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000cc001"}';
select is(public.campaign_no_longer_open(pg_temp.id('CC closed')), false, 'the question is for creators');
select is(pg_temp.page('CC closed'), 'no page', 'get_campaign still gives a business nothing');

set local request.jwt.claims = '{"sub": "cccccccc-0000-0000-0000-0000000cc004"}';
select is(pg_temp.page('CC removed'), 'page', 'an admin still sees everything');

select * from finish();
rollback;
