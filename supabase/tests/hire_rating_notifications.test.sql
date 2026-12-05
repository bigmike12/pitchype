-- Proves the notices from 20261205100500_rating_notifications: both people are
-- asked to rate once when a started hire settles on or after the launch (not
-- for an unstarted or pre-launch hire); the second rater's rating tells the
-- first rater their rating is visible, never the caller; the daily step tells
-- each rated person once when a hire is revealed by time, and is safe twice;
-- the first reply (not an edit) tells the rater; an admin hiding a rating
-- tells both people with the reason, never the admin.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(35);

-- Setup, as the database owner ------------------------------------------------
-- Ada is a business, Bayo a creator, Efe an admin. Every hire is Ada's with Bayo.
--   hire 1: in progress, started 5 days ago; settled by the test
--   hire 2: funded, never started; settled (refunded) by the test
--   hire 3: in progress, started 45 days ago; settled 40 days ago (before launch) by the test
--   hire 4: in progress, started 5 days ago; settled by the test, then moved back 15 days
--   hire 5: settled 20 days ago at insert, both ratings written directly (never told)
--   hire 6: settled 20 days ago at insert, Ada's rating written directly and hidden

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ce001', 'cececece-0000-0000-0000-0000000ce001', 'ada.note@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ce011', 'cececece-0000-0000-0000-0000000ce011', 'bayo.note@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ce021', 'cececece-0000-0000-0000-0000000ce021', 'efe.note@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000ce001', 'Ada Note Kitchen', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.influencer_profiles (user_id, display_name, state, city) values
  ('00000000-0000-0000-0000-0000000ce011', 'Bayo Notes', 'Oyo', 'Ibadan');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at)
select ('ce000000-0000-0000-0000-00000000c00' || n)::uuid, '00000000-0000-0000-0000-0000000ce001', 'open',
       'Notices test ' || n, 'A brief that is long enough for the checks.', 5000000, 5,
       public.lagos_today() + 10, public.lagos_today() + 20, now(), now()
  from generate_series(1, 6) n;

insert into public.applications (id, campaign_id, creator_id, status)
select ('ce000000-0000-0000-0000-00000000a00' || n)::uuid, ('ce000000-0000-0000-0000-00000000c00' || n)::uuid,
       '00000000-0000-0000-0000-0000000ce011', 'approved'
  from generate_series(1, 6) n;

insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by,
                                status, started_at, settled_at, settle_outcome, released_kobo, refunded_kobo)
select ('ce000000-0000-0000-0000-00000000e00' || n)::uuid, ('ce000000-0000-0000-0000-00000000a00' || n)::uuid,
       ('ce000000-0000-0000-0000-00000000c00' || n)::uuid,
       '00000000-0000-0000-0000-0000000ce001', '00000000-0000-0000-0000-0000000ce011', 5000000, now() + interval '48 hours',
       s::public.engagement_status, st, se,
       case when se is not null then 'release' end, case when se is not null then 5000000 end,
       case when se is not null then 0 end
  from (values
    (1, 'in_progress', now() - interval '5 days', null::timestamptz),
    (2, 'funded', null, null),
    (3, 'in_progress', now() - interval '45 days', null),
    (4, 'in_progress', now() - interval '5 days', null),
    (5, 'accepted', now() - interval '25 days', now() - interval '20 days'),
    (6, 'accepted', now() - interval '25 days', now() - interval '20 days')
  ) as t (n, s, st, se);

update public.ratings_launch set launched_at = now() - interval '30 days';

-- How many notices of a kind a person has about a hire.
create function pg_temp.notices(person text, what text, hire int)
returns integer
language sql
as $$
  select count(*)::integer from public.notifications
   where user_id = person::uuid and kind::text = what
     and data->>'engagement_id' = 'ce000000-0000-0000-0000-00000000e00' || hire
$$;

-- Asked to rate ------------------------------------------------------------------
update public.engagements
   set status = 'accepted', settled_at = now(), settle_outcome = 'release', released_kobo = 5000000, refunded_kobo = 0
 where id = 'ce000000-0000-0000-0000-00000000e001';

select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_requested', 1), 1,
  'settling a started hire asks Ada to rate');
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_requested', 1), 1,
  'and asks Bayo to rate');
select is((select data from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000ce001' and kind = 'rating_requested'),
  '{"engagement_id": "ce000000-0000-0000-0000-00000000e001", "role": "business", "name": "Bayo Notes"}'::jsonb,
  'Ada''s notice names Bayo and her side');
select is((select data from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000ce011' and kind = 'rating_requested'),
  '{"engagement_id": "ce000000-0000-0000-0000-00000000e001", "role": "influencer", "name": "Ada Note Kitchen"}'::jsonb,
  'Bayo''s notice names Ada''s business and his side');

update public.engagements set released_kobo = 5000000, settled_at = now()
 where id = 'ce000000-0000-0000-0000-00000000e001';
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_requested', 1)
        + pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_requested', 1), 2,
  'a later update of a settled hire asks nobody again');

update public.engagements
   set status = 'refunded', settled_at = now(), settle_outcome = 'refund', released_kobo = 0, refunded_kobo = 5000000
 where id = 'ce000000-0000-0000-0000-00000000e002';
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_requested', 2)
        + pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_requested', 2), 0,
  'a hire that never started asks nobody');

update public.engagements
   set status = 'accepted', settled_at = now() - interval '40 days', settle_outcome = 'release',
       released_kobo = 5000000, refunded_kobo = 0
 where id = 'ce000000-0000-0000-0000-00000000e003';
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_requested', 3)
        + pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_requested', 3), 0,
  'a hire settled before the launch asks nobody');

update public.engagements
   set status = 'accepted', settled_at = now(), settle_outcome = 'release', released_kobo = 5000000, refunded_kobo = 0
 where id = 'ce000000-0000-0000-0000-00000000e004';
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_requested', 4)
        + pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_requested', 4), 2,
  'hire 4 asks both');

-- Revealed by the second rating --------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cececece-0000-0000-0000-0000000ce001"}'; -- Ada
select lives_ok($$ select public.rate_hire('ce000000-0000-0000-0000-00000000e001', 4, 'Good work') $$,
  'Ada rates Bayo on hire 1');
select lives_ok($$ select public.rate_hire('ce000000-0000-0000-0000-00000000e001', 5, 'Great work') $$,
  'and changes her rating');
reset role;
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_revealed', 1)
        + pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_revealed', 1), 0,
  'the first rating, or a change to it, reveals nothing and tells nobody');

set local role authenticated;
set local request.jwt.claims = '{"sub": "cececece-0000-0000-0000-0000000ce011"}'; -- Bayo
select lives_ok($$ select public.rate_hire('ce000000-0000-0000-0000-00000000e001', 4) $$,
  'Bayo rates Ada on hire 1, which reveals both');
reset role;
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_revealed', 1), 1,
  'Ada, the first rater, is told once');
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_revealed', 1), 0,
  'Bayo, who just rated, is not told');
select is((select data from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000ce001' and kind = 'rating_revealed'),
  '{"engagement_id": "ce000000-0000-0000-0000-00000000e001"}'::jsonb, 'the notice carries the hire');
select is((select count(*)::integer from public.hire_ratings
            where engagement_id = 'ce000000-0000-0000-0000-00000000e001' and reveal_notified_at is not null),
  2, 'both ratings on hire 1 are marked as told');

-- Revealed by time: the daily step --------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cececece-0000-0000-0000-0000000ce001"}'; -- Ada
select lives_ok($$ select public.rate_hire('ce000000-0000-0000-0000-00000000e004', 3, 'Fine') $$,
  'Ada rates Bayo on hire 4; Bayo never rates');
select throws_ok($$ select public.run_rating_reveals() $$,
  '42501', null, 'a signed-in person can''t run the daily step');
reset role;

update public.engagements set settled_at = now() - interval '15 days'
 where id = 'ce000000-0000-0000-0000-00000000e004';
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_requested', 4)
        + pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_requested', 4), 2,
  'moving settled_at back asks nobody again');

insert into public.hire_ratings (id, engagement_id, rater_id, rated_id, rater_role, stars, comment,
                                 hidden_at, hidden_by, hidden_reason) values
  ('ce000000-0000-0000-0000-00000000f051', 'ce000000-0000-0000-0000-00000000e005',
   '00000000-0000-0000-0000-0000000ce001', '00000000-0000-0000-0000-0000000ce011', 'business', 5, null, null, null, null),
  ('ce000000-0000-0000-0000-00000000f052', 'ce000000-0000-0000-0000-00000000e005',
   '00000000-0000-0000-0000-0000000ce011', '00000000-0000-0000-0000-0000000ce001', 'influencer', 4, null, null, null, null),
  ('ce000000-0000-0000-0000-00000000f061', 'ce000000-0000-0000-0000-00000000e006',
   '00000000-0000-0000-0000-0000000ce001', '00000000-0000-0000-0000-0000000ce011', 'business', 1, 'Rude words',
   now() - interval '1 day', '00000000-0000-0000-0000-0000000ce021', 'Abusive language');

set local role service_role;
select is(public.run_rating_reveals(), 3,
  'the daily step tells Bayo (hire 4) and both people on hire 5, and nobody about a hidden rating');
select is(public.run_rating_reveals(), 0, 'running it again tells nobody');
reset role;

select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_revealed', 4), 1,
  'Bayo is told once about the rating he received on hire 4');
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_revealed', 4), 0,
  'Ada received no rating on hire 4, so she isn''t told');
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_revealed', 5)
        + pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_revealed', 5), 2,
  'each rated person on hire 5 is told once');
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_revealed', 6), 0,
  'a hidden rating is not announced');
select is((select count(*)::integer from public.hire_ratings
            where engagement_id in ('ce000000-0000-0000-0000-00000000e004', 'ce000000-0000-0000-0000-00000000e005',
                                    'ce000000-0000-0000-0000-00000000e006')
              and reveal_notified_at is null),
  0, 'every rating the step looked at is marked, so it never comes up again');
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_revealed', 1), 1,
  'hire 1, told by the second rating, is not told again');

-- Replies ---------------------------------------------------------------------------
-- Ada's rating on hire 4, kept for the calls below (signed-in people can't read the table).
select set_config('test.hire4_rating',
  (select id::text from public.hire_ratings where engagement_id = 'ce000000-0000-0000-0000-00000000e004'), true);
set local role authenticated;
set local request.jwt.claims = '{"sub": "cececece-0000-0000-0000-0000000ce011"}'; -- Bayo
select lives_ok($$ select public.reply_to_rating(
    current_setting('test.hire4_rating')::uuid, 'Thanks, Ada') $$,
  'Bayo replies to Ada''s rating on hire 4');
select lives_ok($$ select public.reply_to_rating(
    current_setting('test.hire4_rating')::uuid, 'Thanks again, Ada') $$,
  'and changes his reply');
reset role;
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce001', 'rating_reply', 4), 1,
  'Ada is told about the first reply only');
select is((select data from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000ce001' and kind = 'rating_reply'),
  '{"engagement_id": "ce000000-0000-0000-0000-00000000e004", "name": "Bayo Notes"}'::jsonb,
  'the notice names the replier');
select is(pg_temp.notices('00000000-0000-0000-0000-0000000ce011', 'rating_reply', 4), 0,
  'Bayo isn''t told about his own reply');

-- Hiding ------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "cececece-0000-0000-0000-0000000ce021"}'; -- Efe
select lives_ok($$ select public.hide_rating(
    current_setting('test.hire4_rating')::uuid,
    'Not about the work') $$,
  'Efe hides Ada''s rating on hire 4');
reset role;
select is((select count(*)::integer from public.notifications
            where kind = 'rating_hidden'
              and data = '{"engagement_id": "ce000000-0000-0000-0000-00000000e004", "reason": "Not about the work"}'::jsonb
              and user_id in ('00000000-0000-0000-0000-0000000ce001', '00000000-0000-0000-0000-0000000ce011')),
  2, 'Ada and Bayo are each told, with the reason');
select is((select count(*)::integer from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000ce021'),
  0, 'the admin who acted is told nothing');

select * from finish();
rollback;
