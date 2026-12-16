-- Proves the campaign requirement from 20261204100400_campaign_views_fit_only:
-- a draft stores "only creators whose views fit their audience", the switch is
-- locked once the campaign leaves draft, only an actual low_views flag on a
-- platform the campaign asks for is a problem (none and not_enough_posts
-- qualify), applying follows, and so does the count of qualifying creators.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

-- Setup, as the database owner ------------------------------------------------
-- Ada is a business; Bayo, Chidi and Dayo are listed creators on TikTok; Efe
-- is an admin. Bayo's and Chidi's TikToks are verified; Dayo's is not.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000af001', 'afafafaf-0000-0000-0000-0000000af001', 'ada.vf@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000af002', 'afafafaf-0000-0000-0000-0000000af002', 'bayo.vf@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000af003', 'afafafaf-0000-0000-0000-0000000af003', 'chidi.vf@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000af004', 'afafafaf-0000-0000-0000-0000000af004', 'dayo.vf@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000af005', 'afafafaf-0000-0000-0000-0000000af005', 'efe.vf@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city)
values ('00000000-0000-0000-0000-0000000af001', 'Ada Views Store', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000af002', 'Bayo Views', 'Oyo', 'Ibadan', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000af003', 'Chidi Views', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000af004', 'Dayo Views', 'Oyo', 'Ibadan', '{fashion}', true);

insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000af002', 'tiktok', 'bayo.views', '5k_10k'),
  ('00000000-0000-0000-0000-0000000af003', 'tiktok', 'chidi.views', '5k_10k'),
  ('00000000-0000-0000-0000-0000000af004', 'tiktok', 'dayo.views', '5k_10k');

insert into public.verification_requests
  (user_id, platform, handle, code, status, submitted_at, follower_count_seen, reviewed_by, reviewed_at, expires_at)
values
  ('00000000-0000-0000-0000-0000000af002', 'tiktok', 'bayo.views', 'pitchype-AF0001', 'verified',
   now() - interval '1 day', 7394, '00000000-0000-0000-0000-0000000af005', now() - interval '1 day', now()),
  ('00000000-0000-0000-0000-0000000af003', 'tiktok', 'chidi.views', 'pitchype-AF0002', 'verified',
   now() - interval '1 day', 7394, '00000000-0000-0000-0000-0000000af005', now() - interval '1 day', now());

-- Two open TikTok campaigns, alike except for the switch.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, views_fit_only) values
  ('af000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000af001', 'open', 'Views must fit',
   'A brief that is long enough for the checks.', 5000000, 3,
   public.lagos_today() + 10, public.lagos_today() + 20, now(), true),
  ('af000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000af001', 'open', 'Any views',
   'A brief that is long enough for the checks.', 5000000, 3,
   public.lagos_today() + 10, public.lagos_today() + 20, now(), false);

insert into public.campaign_platforms (campaign_id, platform, min_followers) values
  ('af000000-0000-0000-0000-000000000001', 'tiktok', null),
  ('af000000-0000-0000-0000-000000000002', 'tiktok', null);

-- Efe records the checks and sets a 4% TikTok cut-off: Bayo's median of 260
-- on 7,394 followers (3.5%) is low; Chidi has only four posts.
set local role authenticated;
set local request.jwt.claims = '{"sub": "afafafaf-0000-0000-0000-0000000af005"}';
select public.record_audience_check('00000000-0000-0000-0000-0000000af002', 'tiktok', 7394, '{250,300,200,280,260}');
select public.record_audience_check('00000000-0000-0000-0000-0000000af003', 'tiktok', 7394, '{250,300,200,280}');
select public.set_audience_cutoff('tiktok', 400);
reset role;

select is(
  (select array_agg(audience_state order by user_id) from public.creator_platform_status
    where user_id in ('00000000-0000-0000-0000-0000000af002', '00000000-0000-0000-0000-0000000af003',
                      '00000000-0000-0000-0000-0000000af004')),
  array['low_views', 'not_enough_posts', 'none'],
  'Bayo is flagged, Chidi has too few posts, Dayo has no check');

-- The draft ------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "afafafaf-0000-0000-0000-0000000af001"}';

select isnt(
  public.save_campaign_draft(
    campaign_id => null, title => 'Draft with fitting views', brief => 'Show our new product to your followers.',
    guidelines => null, niches => '{}', states => '{}', verified_only => false,
    price_kobo => 5000000, places => 2,
    applications_close_on => public.lagos_today() + 5, post_from => public.lagos_today() + 6,
    deliver_by => public.lagos_today() + 30,
    platforms => '[{"platform": "tiktok", "min_followers": null}]',
    deliverables => '[{"platform": "tiktok", "kind": "video", "quantity": 1}]',
    ends_on => public.lagos_today() + 40, views_fit_only => true
  ),
  null, 'Ada saves a draft that asks for views that fit');
select is((select views_fit_only from public.campaigns where title = 'Draft with fitting views'), true,
  'the draft stores the switch');

select lives_ok(
  $$ select public.save_campaign_draft(
       campaign_id => (select id from public.campaigns where title = 'Draft with fitting views'),
       title => 'Draft with fitting views', brief => 'Show our new product to your followers.',
       guidelines => null, niches => '{}', states => '{}', verified_only => false,
       price_kobo => 5000000, places => 2,
       applications_close_on => public.lagos_today() + 5, post_from => public.lagos_today() + 6,
       deliver_by => public.lagos_today() + 30,
       platforms => '[{"platform": "tiktok", "min_followers": null}]',
       deliverables => '[{"platform": "tiktok", "kind": "video", "quantity": 1}]',
       ends_on => public.lagos_today() + 40
     ) $$,
  'saving the draft again without the switch');
select is((select views_fit_only from public.campaigns where title = 'Draft with fitting views'), false,
  'turns it off: it defaults to off');

-- Locked once live -------------------------------------------------------------------

reset role;
update public.campaigns set content_style = 'storytelling' where status = 'draft' and content_style is null;
update public.campaigns set status = 'open', published_at = now(), submitted_at = now()
 where title = 'Draft with fitting views';

set local role authenticated;
set local request.jwt.claims = '{"sub": "afafafaf-0000-0000-0000-0000000af001"}';
select throws_ok(
  $$ update public.campaigns set views_fit_only = true where title = 'Draft with fitting views' $$,
  '42501', 'price, requirements and posting dates are locked once a campaign is submitted',
  'the switch is locked once live, like "verified creators only"');
reset role;

-- Who qualifies ----------------------------------------------------------------------

select is(public.campaign_problems('af000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000af002'),
  '[{"code": "low_views", "platform": "tiktok"}]'::jsonb,
  'Bayo''s low views are a problem when the campaign asks for views that fit');
select is(public.campaign_problems('af000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000af003'),
  '[]'::jsonb, 'too few posts to judge still qualifies');
select is(public.campaign_problems('af000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000af004'),
  '[]'::jsonb, 'no check still qualifies');
select is(public.campaign_problems('af000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000af002'),
  '[]'::jsonb, 'with the switch off, Bayo qualifies');

select is(
  (select public.campaign_card(k, null)->'views_fit_only' from public.campaigns k
    where k.id = 'af000000-0000-0000-0000-000000000001'),
  'true'::jsonb, 'the campaign card carries the switch');

set local role authenticated;
set local request.jwt.claims = '{"sub": "afafafaf-0000-0000-0000-0000000af002"}';
select throws_ok(
  $$ select public.apply_to_campaign('af000000-0000-0000-0000-000000000001', null, null) $$,
  'P0001', 'not_eligible', 'Bayo cannot apply to the campaign that asks for views that fit');
select isnt(public.apply_to_campaign('af000000-0000-0000-0000-000000000002', null, null), null,
  'but he can apply to the one that does not');

set local request.jwt.claims = '{"sub": "afafafaf-0000-0000-0000-0000000af001"}';
select is(
  public.count_qualifying_creators('af000000-0000-0000-0000-000000000001'),
  public.count_qualifying_creators('af000000-0000-0000-0000-000000000002') - 1,
  'the qualifying count leaves Bayo out only when the switch is on');

select * from finish();
rollback;
