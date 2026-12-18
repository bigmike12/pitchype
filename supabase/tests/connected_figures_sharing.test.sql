-- Proves who sees figures read through a platform's API (20261214200000,
-- docs/app-review-audit.md §9.1):
--   * the creator and admins always see them;
--   * YouTube-derived figures reach no business, consent or not;
--   * TikTok and Instagram figures reach a business only when the creator has
--     switched sharing on for that connection AND the business has an
--     application on one of its campaigns from that creator;
--   * what a business can't see falls back to the creator's own range, an
--     audience reads as "no check", and clicks per 1,000 followers needs
--     every verified count.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

-- Setup, as the database owner ------------------------------------------------
-- Ada and Bola are businesses; Chidi, Dayo and Efe are creators on TikTok,
-- Yemi on YouTube; Femi is an admin. Everyone's handle is verified by a
-- connection with 8,000 followers and has a connected check of 5 posts.

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000ae001', 'aeaeaeae-0000-0000-0000-0000000ae001', 'ada.cs@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ae002', 'aeaeaeae-0000-0000-0000-0000000ae002', 'bola.cs@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000ae003', 'aeaeaeae-0000-0000-0000-0000000ae003', 'chidi.cs@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ae004', 'aeaeaeae-0000-0000-0000-0000000ae004', 'dayo.cs@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ae005', 'aeaeaeae-0000-0000-0000-0000000ae005', 'efe.cs@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ae006', 'aeaeaeae-0000-0000-0000-0000000ae006', 'yemi.cs@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000ae007', 'aeaeaeae-0000-0000-0000-0000000ae007', 'femi.cs@example.com', 'admin');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000ae001', 'Ada Share Store', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000ae002', 'Bola Share Shop', 'Bola A', 'Oyo', 'Ibadan');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000ae003', 'Chidi Share', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000ae004', 'Dayo Share', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000ae005', 'Efe Share', 'Lagos', 'Yaba', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000ae006', 'Yemi Share', 'Lagos', 'Yaba', '{fashion}', true);

-- The creators' own figures: a range of 1k to 5k.
insert into public.influencer_platforms (user_id, platform, handle, follower_range) values
  ('00000000-0000-0000-0000-0000000ae003', 'tiktok', 'chidi.share', '1k_5k'),
  ('00000000-0000-0000-0000-0000000ae004', 'tiktok', 'dayo.share', '1k_5k'),
  ('00000000-0000-0000-0000-0000000ae005', 'tiktok', 'efe.share', '1k_5k'),
  ('00000000-0000-0000-0000-0000000ae006', 'youtube', 'yemi.share', '1k_5k');

-- Verified by connecting, with 8,000 followers read (range 5k to 10k).
insert into public.verification_requests
  (user_id, platform, handle, code, status, source, submitted_at, follower_count_seen, reviewed_at, expires_at)
select u::uuid, p::social_platform, h, 'pitchype-AE000' || row_number() over (), 'verified', 'connected', now(), 8000, now(), now()
  from (values
    ('00000000-0000-0000-0000-0000000ae003', 'tiktok', 'chidi.share'),
    ('00000000-0000-0000-0000-0000000ae004', 'tiktok', 'dayo.share'),
    ('00000000-0000-0000-0000-0000000ae005', 'tiktok', 'efe.share'),
    ('00000000-0000-0000-0000-0000000ae006', 'youtube', 'yemi.share')
  ) as v (u, p, h);

-- Chidi shares, Dayo does not, Efe shares but Ada has no application from
-- them, Yemi shares on YouTube.
insert into public.social_connections
  (user_id, platform, external_id, handle, access_token_enc, refresh_token_enc,
   access_expires_at, refresh_expires_at, sharing_consent_at)
values
  ('00000000-0000-0000-0000-0000000ae003', 'tiktok', 'ext-chidi', 'chidi.share', 'v1:a', 'v1:r', now(), now(), now()),
  ('00000000-0000-0000-0000-0000000ae004', 'tiktok', 'ext-dayo', 'dayo.share', 'v1:a', 'v1:r', now(), now(), null),
  ('00000000-0000-0000-0000-0000000ae005', 'tiktok', 'ext-efe', 'efe.share', 'v1:a', 'v1:r', now(), now(), now()),
  ('00000000-0000-0000-0000-0000000ae006', 'youtube', 'ext-yemi', 'yemi.share', 'v1:a', 'v1:r', now(), now(), now());

-- A connected check each: five posts of about 500 views.
insert into public.audience_checks
  (user_id, platform, handle, follower_count, recent_views, median_views, source, checked_by)
select u::uuid, p::social_platform, h, 9000, '{500,500,500,500,500}', 500, 'connected', u::uuid
  from (values
    ('00000000-0000-0000-0000-0000000ae003', 'tiktok', 'chidi.share'),
    ('00000000-0000-0000-0000-0000000ae004', 'tiktok', 'dayo.share'),
    ('00000000-0000-0000-0000-0000000ae005', 'tiktok', 'efe.share'),
    ('00000000-0000-0000-0000-0000000ae006', 'youtube', 'yemi.share')
  ) as c (u, p, h);

-- Ada's campaign has applications from Chidi, Dayo and Yemi; not from Efe.
-- Bola has none. (An application still waiting counts as a relationship.)
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, views_fit_only) values
  ('ae000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000ae001', 'open', 'Share',
   'A brief that is long enough for the checks.', 5000000, 5,
   public.lagos_today() + 10, public.lagos_today() + 20, now(), true);
insert into public.campaign_platforms (campaign_id, platform, min_followers) values
  ('ae000000-0000-0000-0000-000000000001', 'tiktok', null);
insert into public.applications (id, campaign_id, creator_id, status) values
  ('ae000000-0000-0000-0000-0000000a0001', 'ae000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000ae003', 'submitted'),
  ('ae000000-0000-0000-0000-0000000a0002', 'ae000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000ae004', 'submitted'),
  ('ae000000-0000-0000-0000-0000000a0003', 'ae000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000ae006', 'submitted');

-- What a reader gets for one creator: platform's range and audience state.
create function pg_temp.seen(creator uuid, as_user text) returns text
language plpgsql as $$
declare
  result text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', as_user)::text, true);
  -- creator_platforms_json() is internal (the profile and search functions call
  -- it), so it is read as the owner with the reader's identity set.
  select (p ->> 'follower_range') || '/' || (p -> 'audience' ->> 'state')
         || '/' || coalesce(p ->> 'verified_follower_count', 'hidden')
    into result
    from jsonb_array_elements(public.creator_platforms_json(creator, true)) p;
  return result;
end;
$$;
grant execute on function pg_temp.seen(uuid, text) to public;

-- The business's view ---------------------------------------------------------------

select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae003', 'aeaeaeae-0000-0000-0000-0000000ae001'),
  '5k_10k/fits/9000',
  'Ada sees Chidi''s connected figures: Chidi shares and has applied to Ada');
select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae004', 'aeaeaeae-0000-0000-0000-0000000ae001'),
  '1k_5k/none/hidden',
  'Ada sees only Dayo''s own range and no audience: Dayo has not agreed to share');
select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae005', 'aeaeaeae-0000-0000-0000-0000000ae001'),
  '1k_5k/none/hidden',
  'Ada sees only Efe''s own range: Efe shares, but has no application with Ada');
select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae006', 'aeaeaeae-0000-0000-0000-0000000ae001'),
  '1k_5k/none/hidden',
  'Ada never sees YouTube-derived figures, even from a creator who has applied and agreed');
select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae003', 'aeaeaeae-0000-0000-0000-0000000ae002'),
  '1k_5k/none/hidden',
  'Bola, with no relationship to Chidi, sees only his own range');

-- The creator and the admin ---------------------------------------------------------------

select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae004', 'aeaeaeae-0000-0000-0000-0000000ae007'),
  '5k_10k/fits/9000', 'an admin sees the figures whatever the creator chose');
select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae006', 'aeaeaeae-0000-0000-0000-0000000ae007'),
  '5k_10k/fits/9000', 'an admin sees YouTube figures too');
select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae006', 'aeaeaeae-0000-0000-0000-0000000ae006'),
  '5k_10k/fits/9000', 'a creator always sees their own');

-- The creator's choice --------------------------------------------------------------------

set local role service_role;
select is(public.set_social_sharing('00000000-0000-0000-0000-0000000ae004', 'tiktok', true), true,
  'a creator''s sharing can be switched on');
reset role;
select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae004', 'aeaeaeae-0000-0000-0000-0000000ae001'),
  '5k_10k/fits/9000', 'and Ada then sees Dayo''s figures');
select isnt((select sharing_consent_at from public.social_connections
              where user_id = '00000000-0000-0000-0000-0000000ae004'), null,
  'the time of the choice is kept');

set local role service_role;
select public.set_social_sharing('00000000-0000-0000-0000-0000000ae004', 'tiktok', false);
reset role;
select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae004', 'aeaeaeae-0000-0000-0000-0000000ae001'),
  '1k_5k/none/hidden', 'switching it off hides them again at once');
select is(
  (select sharing_consent_at from public.social_connections
    where user_id = '00000000-0000-0000-0000-0000000ae004'),
  null, 'and clears the stored consent');

set local role service_role;
select is(public.set_social_sharing('00000000-0000-0000-0000-0000000ae004', 'youtube', true), false,
  'switching sharing for a platform with no connection changes nothing');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub": "aeaeaeae-0000-0000-0000-0000000ae003"}';
select results_eq(
  $$ select platform::text, sharing from public.own_social_connections() $$,
  $$ values ('tiktok', true) $$,
  'a creator reads whether their connection is shared');
reset role;

select throws_ok(
  $$ set local role authenticated;
     select public.set_social_sharing('00000000-0000-0000-0000-0000000ae003', 'tiktok', false) $$,
  '42501', null, 'the choice is changed only by the server, which has checked who is asking');
reset role;

-- Consent needs the connection --------------------------------------------------------------
-- Disconnecting takes the consent with the row, so a reconnect starts at "off".

set local role service_role;
select public.delete_social_connection('00000000-0000-0000-0000-0000000ae003', 'tiktok');
reset role;
select is(pg_temp.seen('00000000-0000-0000-0000-0000000ae003', 'aeaeaeae-0000-0000-0000-0000000ae001'),
  '1k_5k/none/hidden',
  'once Chidi disconnects there is no consent to rely on, so Ada is back to his own range');

-- Search and click rates ---------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "aeaeaeae-0000-0000-0000-0000000ae001"}';
select is(
  (select count(*) from public.search_creators(on_platform => 'tiktok', min_followers => '5k_10k')),
  0::bigint, 'search can not filter by a figure the business can not see (all three creators read as 1k to 5k)');
reset role;

-- Dayo: three settled per-click hires of 100 clicks. A business that can see
-- his count gets a rate; one that can't gets none rather than a partial one.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, payment_model, cpc_kobo,
                              destination_url)
select ('ae000000-0000-0000-0000-00000000010' || n)::uuid, '00000000-0000-0000-0000-0000000ae001',
       'completed', 'Clicks ' || n, 'A brief that is long enough for the checks.', 500000, 1,
       public.lagos_today() - 20, public.lagos_today() - 10, now(), 'per_click', 5000,
       'https://shop.example.com/p'
  from generate_series(1, 3) n;
insert into public.campaign_platforms (campaign_id, platform, min_followers)
select ('ae000000-0000-0000-0000-00000000010' || n)::uuid, 'tiktok', null from generate_series(1, 3) n;
insert into public.applications (id, campaign_id, creator_id, status)
select ('ae000000-0000-0000-0000-0000000a010' || n)::uuid, ('ae000000-0000-0000-0000-00000000010' || n)::uuid,
       '00000000-0000-0000-0000-0000000ae004', 'approved'
  from generate_series(1, 3) n;
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by,
                                status, started_at, settled_at, settle_outcome, released_kobo, refunded_kobo)
select ('ae000000-0000-0000-0000-0000000e010' || n)::uuid,
       ('ae000000-0000-0000-0000-0000000a010' || n)::uuid,
       ('ae000000-0000-0000-0000-00000000010' || n)::uuid,
       '00000000-0000-0000-0000-0000000ae001', '00000000-0000-0000-0000-0000000ae004',
       500000, now() + interval '48 hours', 'accepted', now() - interval '5 days', now(),
       'release', 500000, 0
  from generate_series(1, 3) n;
insert into public.tracked_links (code, engagement_id, campaign_id, business_id, creator_id, billable_clicks, total_hits)
select 'CS' || lpad(n::text, 5, '0'),
       ('ae000000-0000-0000-0000-0000000e010' || n)::uuid,
       ('ae000000-0000-0000-0000-00000000010' || n)::uuid,
       '00000000-0000-0000-0000-0000000ae001', '00000000-0000-0000-0000-0000000ae004', 100, 100
  from generate_series(1, 3) n;

set local role authenticated;
set local request.jwt.claims = '{"sub": "aeaeaeae-0000-0000-0000-0000000ae001"}';
select is(
  (select rate_tenths from public.creator_click_rates('{00000000-0000-0000-0000-0000000ae004}')),
  null, 'a business that can not see Dayo''s follower count gets no clicks rate');
reset role;

set local role service_role;
select public.set_social_sharing('00000000-0000-0000-0000-0000000ae004', 'tiktok', true);
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "aeaeaeae-0000-0000-0000-0000000ae001"}';
select is(
  (select rate_tenths from public.creator_click_rates('{00000000-0000-0000-0000-0000000ae004}')),
  333::bigint, 'and once Dayo shares, the rate is 300 clicks over 9,000 followers');
reset role;

-- A low-views flag no longer gates applying ---------------------------------------------------
-- A 10% cut-off makes Efe's median of 500 on 9,000 followers a real flag, and
-- the campaign carries the old switch (hosted databases have the column).

set local role authenticated;
set local request.jwt.claims = '{"sub": "aeaeaeae-0000-0000-0000-0000000ae007"}';
select public.set_audience_cutoff('tiktok', 1000);
reset role;

select is(
  (select audience_state from public.creator_platform_status
    where user_id = '00000000-0000-0000-0000-0000000ae005'),
  'low_views', 'Efe is flagged');
select is(
  public.campaign_problems('ae000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-0000000ae005'),
  '[]'::jsonb, 'but a creator is not held back from a campaign by how their views compare');

select * from finish();
rollback;
