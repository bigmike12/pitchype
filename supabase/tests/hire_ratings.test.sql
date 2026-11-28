-- Proves the rules from 20261205100000_hire_ratings: a hire can be rated by
-- its business and its creator once work started and the money settled, and
-- only if it settled on or after the ratings launch; each side has one rating
-- per hire, editable and deletable until the reveal and fixed after it; the
-- reveal is both sides rating or 14 days after settlement, and rating closes
-- then; nobody but the author and an admin sees a rating before the reveal;
-- contact details are refused; a block doesn't stop rating; and nobody reads
-- or writes the tables directly.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(72);

-- Setup, as the database owner ------------------------------------------------
-- Ada and Kemi are businesses, Bayo is a creator, Efe is an admin. Every hire
-- is Ada's, with Bayo, one campaign each. Ratings launched 30 days ago here.
--   hire 1: started, settled now          (the reveal by both rating)
--   hire 2: started, settled a day ago    (moved back 15 days later: the reveal by time)
--   hire 3: settled now, never started    (a refund before the start)
--   hire 4: started, settled 40 days ago  (before the launch)
--   hire 5: started, not settled
--   hire 6: started, settled now          (comments and deleting)

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ad001', 'adadadad-0000-0000-0000-0000000ad001', 'ada.rate@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ad002', 'adadadad-0000-0000-0000-0000000ad002', 'bayo.rate@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ad003', 'adadadad-0000-0000-0000-0000000ad003', 'kemi.rate@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ad004', 'adadadad-0000-0000-0000-0000000ad004', 'efe.rate@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000ad001', 'Ada Rate Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000ad003', 'Kemi Rate Shop', 'Kemi A', 'Oyo', 'Ibadan');

insert into public.influencer_profiles (user_id, display_name, state, city) values
  ('00000000-0000-0000-0000-0000000ad002', 'Bayo Rates', 'Oyo', 'Ibadan');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at)
select ('ad000000-0000-0000-0000-00000000c00' || n)::uuid, '00000000-0000-0000-0000-0000000ad001', 'open',
       'Ratings test ' || n, 'A brief that is long enough for the checks.', 5000000, 5,
       public.lagos_today() + 10, public.lagos_today() + 20, now(), now()
  from generate_series(1, 6) n;

insert into public.applications (id, campaign_id, creator_id, status)
select ('ad000000-0000-0000-0000-00000000a00' || n)::uuid, ('ad000000-0000-0000-0000-00000000c00' || n)::uuid,
       '00000000-0000-0000-0000-0000000ad002', 'approved'
  from generate_series(1, 6) n;

insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by,
                                status, started_at, settled_at, settle_outcome, released_kobo, refunded_kobo)
select ('ad000000-0000-0000-0000-00000000e00' || n)::uuid, ('ad000000-0000-0000-0000-00000000a00' || n)::uuid,
       ('ad000000-0000-0000-0000-00000000c00' || n)::uuid,
       '00000000-0000-0000-0000-0000000ad001', '00000000-0000-0000-0000-0000000ad002', 5000000, now() + interval '48 hours',
       s::public.engagement_status, st, se,
       case when se is not null then o end, case when se is not null then r end, case when se is not null then 5000000 - r end
  from (values
    (1, 'accepted', now() - interval '5 days', now(), 'release', 5000000),
    (2, 'accepted', now() - interval '5 days', now() - interval '1 day', 'release', 5000000),
    (3, 'refunded', null, now(), 'refund', 0),
    (4, 'accepted', now() - interval '45 days', now() - interval '40 days', 'release', 5000000),
    (5, 'in_progress', now() - interval '2 days', null, null, null),
    (6, 'accepted', now() - interval '3 days', now(), 'release', 5000000)
  ) as t (n, s, st, se, o, r);

update public.ratings_launch set launched_at = now() - interval '30 days';

-- Ada has blocked Bayo; it must not stop either of them rating.
insert into public.user_blocks (blocker_id, blocked_id)
values ('00000000-0000-0000-0000-0000000ad001', '00000000-0000-0000-0000-0000000ad002');

select is((select count(*)::integer from public.ratings_launch), 1, 'the migration records one launch time');
select ok(public.is_blocked_between('00000000-0000-0000-0000-0000000ad001', '00000000-0000-0000-0000-0000000ad002'),
  'Ada and Bayo are blocked from each other');

-- The rateable rule, as the owner ---------------------------------------------
select is(public.hire_rateable('ad000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000ad001'), null,
  'the business may rate a started, settled hire');
select is(public.hire_rateable('ad000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000ad002'), null,
  'the creator may rate it too');
select is(public.hire_rateable('ad000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000ad003'), 'not_party',
  'another business is not a party');
select is(public.hire_rateable('ad000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000ad004'), 'not_party',
  'an admin is not a party');
select is(public.hire_rateable('ad000000-0000-0000-0000-00000000e00f', '00000000-0000-0000-0000-0000000ad001'), 'not_party',
  'a hire that doesn''t exist reads as not yours');
select is(public.hire_rateable('ad000000-0000-0000-0000-00000000e003', '00000000-0000-0000-0000-0000000ad001'), 'not_rateable',
  'a hire that never started can''t be rated');
select is(public.hire_rateable('ad000000-0000-0000-0000-00000000e004', '00000000-0000-0000-0000-0000000ad001'), 'not_rateable',
  'a hire settled before the launch can''t be rated');
select is(public.hire_rateable('ad000000-0000-0000-0000-00000000e005', '00000000-0000-0000-0000-0000000ad002'), 'not_rateable',
  'a hire that hasn''t settled can''t be rated');
select ok(not public.hire_rating_revealed('ad000000-0000-0000-0000-00000000e001'), 'nothing is revealed before anyone rates');

-- The business rates first (hire 1) -------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad001"}'; -- Ada
select lives_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e001', 4, 'Great work') $$,
  'Ada rates Bayo 4 stars, blocked or not');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'mine',
  '{"stars": 4, "comment": "Great work", "reply": null, "hidden": false}'::jsonb, 'Ada sees her own rating');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'rateable', 'true'::jsonb,
  'Ada can still change it');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') ->> 'closes_at',
  (select to_jsonb(settled_at + interval '14 days') #>> '{}' from public.engagements where id = 'ad000000-0000-0000-0000-00000000e001'),
  'rating closes 14 days after settlement at the latest');

set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad002"}'; -- Bayo
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'theirs', 'null'::jsonb,
  'Bayo can''t see Ada''s rating before he rates');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'mine', 'null'::jsonb,
  'Bayo has no rating of his own yet');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'rateable', 'true'::jsonb,
  'Bayo can rate');

set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad003"}'; -- Kemi
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e001', 5) $$,
  'P0001', 'not_party', 'Kemi can''t rate Ada''s hire');
select throws_ok($$ select public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') $$,
  'P0001', 'not_party', 'Kemi can''t read the ratings on Ada''s hire');
select throws_ok($$ select public.delete_hire_rating('ad000000-0000-0000-0000-00000000e001') $$,
  'P0001', 'not_party', 'Kemi can''t delete a rating on Ada''s hire');

set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad004"}'; -- Efe
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'business',
  '{"stars": 4, "comment": "Great work", "reply": null, "hidden_at": null}'::jsonb,
  'an admin sees the business''s rating before the reveal');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'creator', 'null'::jsonb,
  'and that the creator hasn''t rated');
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e001', 5) $$,
  'P0001', 'not_party', 'an admin can''t rate a hire');

set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad001"}'; -- Ada
select lives_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e001', 5, 'Great work') $$,
  'Ada changes her rating to 5 before the reveal');
reset role;

select is((select array[count(*)::integer, max(stars)::integer] from public.hire_ratings
            where engagement_id = 'ad000000-0000-0000-0000-00000000e001'
              and rater_id = '00000000-0000-0000-0000-0000000ad001'),
  array[1, 5], 'the change updates Ada''s one row');
select is((select array[rated_id::text, rater_role::text] from public.hire_ratings
            where engagement_id = 'ad000000-0000-0000-0000-00000000e001'),
  array['00000000-0000-0000-0000-0000000ad002', 'business'], 'Ada''s rating is of Bayo, as the business');
select throws_ok($$ insert into public.hire_ratings (engagement_id, rater_id, rated_id, rater_role, stars)
                    values ('ad000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000ad001',
                            '00000000-0000-0000-0000-0000000ad002', 'business', 3) $$,
  '23505', null, 'one rating per person per hire');

-- The creator rates: both are revealed and closed -----------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad002"}'; -- Bayo
select lives_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e001', 3) $$,
  'Bayo rates Ada 3 stars');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'theirs',
  '{"stars": 5, "comment": "Great work", "reply": null}'::jsonb, 'Bayo now sees Ada''s rating');
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e001', 4) $$,
  'P0001', 'rating_closed', 'Bayo can''t change his rating after the reveal');

set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad001"}'; -- Ada
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'theirs',
  '{"stars": 3, "comment": null, "reply": null}'::jsonb, 'Ada sees Bayo''s 3 stars');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'rateable', 'false'::jsonb,
  'Ada can no longer rate');
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e001', 2, 'Changed my mind') $$,
  'P0001', 'rating_closed', 'Ada can''t change her rating after the reveal');
select throws_ok($$ select public.delete_hire_rating('ad000000-0000-0000-0000-00000000e001') $$,
  'P0001', 'rating_closed', 'Ada can''t delete her rating after the reveal');
reset role;

select is((select array[rated_id::text, rater_role::text] from public.hire_ratings
            where engagement_id = 'ad000000-0000-0000-0000-00000000e001'
              and rater_id = '00000000-0000-0000-0000-0000000ad002'),
  array['00000000-0000-0000-0000-0000000ad001', 'influencer'], 'Bayo''s rating is of Ada, as the creator');
select ok(public.hire_rating_revealed('ad000000-0000-0000-0000-00000000e001'), 'two ratings reveal the hire');

-- A rating an admin hid is not shown to the other side.
select set_config('test.bayo_rating', id::text, true) from public.hire_ratings
 where engagement_id = 'ad000000-0000-0000-0000-00000000e001' and rater_id = '00000000-0000-0000-0000-0000000ad002';
set local role authenticated;
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad004"}'; -- Efe
select lives_ok($$ select public.hide_rating(current_setting('test.bayo_rating')::uuid, 'Abusive words') $$,
  'an admin hides Bayo''s rating of Ada');
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad001"}'; -- Ada
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'theirs', 'null'::jsonb,
  'a hidden rating isn''t shown to the person it rates');
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad002"}'; -- Bayo
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') -> 'mine',
  '{"stars": 3, "comment": null, "reply": null, "hidden": true}'::jsonb, 'its author still sees it, marked hidden');
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad004"}'; -- Efe
select ok((public.hire_rating_state('ad000000-0000-0000-0000-00000000e001') #>> '{creator,hidden_at}') is not null,
  'an admin sees the hidden rating, marked hidden');
reset role;

-- The reveal by time (hire 2) -------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad001"}'; -- Ada
select lives_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e002', 2, 'Delivered late') $$,
  'Ada rates hire 2');
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad002"}'; -- Bayo
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e002') -> 'theirs', 'null'::jsonb,
  'Bayo can''t see it yet');
reset role;

alter table public.engagements disable trigger user;
update public.engagements set settled_at = now() - interval '15 days'
 where id = 'ad000000-0000-0000-0000-00000000e002';
alter table public.engagements enable trigger user;

select ok(public.hire_rating_revealed('ad000000-0000-0000-0000-00000000e002'),
  '14 days after settlement the hire is revealed with one rating');

set local role authenticated;
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad002"}'; -- Bayo
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e002', 5) $$,
  'P0001', 'rating_closed', 'Bayo can''t rate after reading Ada''s revealed rating');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e002') -> 'theirs',
  '{"stars": 2, "comment": "Delivered late", "reply": null}'::jsonb, 'Bayo sees Ada''s rating after 14 days');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e002') -> 'rateable', 'false'::jsonb,
  'and can no longer rate');
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad001"}'; -- Ada
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e002') -> 'theirs', 'null'::jsonb,
  'Ada sees no rating from Bayo, who never rated');

-- Hires that can't be rated ---------------------------------------------------
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e003', 4) $$,
  'P0001', 'not_rateable', 'a hire that never started can''t be rated');
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e004', 4) $$,
  'P0001', 'not_rateable', 'a hire settled before the launch can''t be rated');
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e005', 4) $$,
  'P0001', 'not_rateable', 'a hire that hasn''t settled can''t be rated');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e003') -> 'rateable', 'false'::jsonb,
  'the state says a hire that never started can''t be rated');

-- Stars and comments (hire 6) -------------------------------------------------
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e006', 0) $$,
  '22023', null, '0 stars is refused');
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e006', 6) $$,
  '22023', null, '6 stars is refused');
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e006', null) $$,
  '22023', null, 'stars are required');
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e006', 4, repeat('a', 501)) $$,
  '22023', null, 'a comment over 500 characters is refused');
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e006', 4, 'call 08012345678') $$,
  'P0001', 'rating_contact_details', 'a comment with a phone number is refused');
select lives_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e006', 4, E'  \n ') $$,
  'a blank comment is fine');
reset role;

select is((select comment from public.hire_ratings where engagement_id = 'ad000000-0000-0000-0000-00000000e006'),
  null, 'a blank comment is stored as no comment');
select is((select count(*)::integer from public.moderation_events where user_id = '00000000-0000-0000-0000-0000000ad001'),
  0, 'a refused comment is not a strike');

set local role authenticated;
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad001"}'; -- Ada
select lives_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e006', 4, '  Good brief, fair review  ') $$,
  'Ada adds a comment');
reset role;
select is((select comment from public.hire_ratings where engagement_id = 'ad000000-0000-0000-0000-00000000e006'),
  'Good brief, fair review', 'the comment is trimmed');

-- Deleting before and after the reveal (hire 6) --------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad001"}'; -- Ada
select lives_ok($$ select public.delete_hire_rating('ad000000-0000-0000-0000-00000000e006') $$,
  'Ada deletes her rating before the reveal');
select is(public.hire_rating_state('ad000000-0000-0000-0000-00000000e006') -> 'mine', 'null'::jsonb,
  'it is gone');
select lives_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e006', 3) $$, 'Ada rates again');
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad002"}'; -- Bayo
select lives_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e006', 4) $$, 'Bayo rates hire 6');
set local request.jwt.claims = '{"sub": "adadadad-0000-0000-0000-0000000ad001"}'; -- Ada
select throws_ok($$ select public.delete_hire_rating('ad000000-0000-0000-0000-00000000e006') $$,
  'P0001', 'rating_closed', 'Ada can''t delete it after the reveal');

-- No direct access ------------------------------------------------------------
select throws_ok($$ select count(*) from public.hire_ratings $$, '42501', null,
  'a signed-in person can''t read the ratings table');
select throws_ok($$ insert into public.hire_ratings (engagement_id, rater_id, rated_id, rater_role, stars)
                    values ('ad000000-0000-0000-0000-00000000e003', '00000000-0000-0000-0000-0000000ad001',
                            '00000000-0000-0000-0000-0000000ad002', 'business', 5) $$,
  '42501', null, 'a signed-in person can''t write the ratings table');
select throws_ok($$ select launched_at from public.ratings_launch $$, '42501', null,
  'a signed-in person can''t read the launch time');
select throws_ok($$ select public.hire_rateable('ad000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000ad001') $$,
  '42501', null, 'the rateable rule is internal');
reset role;

set local role anon;
select throws_ok($$ select public.rate_hire('ad000000-0000-0000-0000-00000000e001', 5) $$, '42501', null,
  'signed out, nobody can rate');
reset role;

select * from finish();
rollback;
