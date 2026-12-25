-- Proves campaign_card() carries `drafts_required` and nothing else changed
-- (migration 20261223100700): the key set is exactly the previous definition's
-- (20261220100200_ugc_browse) plus the new key, the old values are the same, a
-- campaign from before drafts reads false, and the grants are as they were.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000e6001', 'e6e6e6e6-0000-0000-0000-0000000e6001', 'card-drafts-biz@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000e6101', 'e6e6e6e6-0000-0000-0000-0000000e6101', 'card-drafts-creator@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000e6001', 'Card Drafts Ltd', 'Cara Card', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000e6101', 'Cleo Card', 'Oyo', 'Ibadan', '{beauty-and-skincare}', true);

-- One open fixed-price campaign with the switch on, one without it, one UGC.
insert into public.campaigns (id, business_id, status, campaign_type, title, brief, price_kobo, places,
                              niches, applications_close_on, deliver_by, published_at, approved_at, submitted_at)
values
  ('e6000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000e6001', 'open', 'influencer', 'Card with drafts',
   'A brief that is long enough for the checks.', 500000, 2, '{beauty-and-skincare}',
   public.lagos_today() + 5, public.lagos_today() + 10, now(), now(), now()),
  ('e6000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000e6001', 'open', 'influencer', 'Card without drafts',
   'A brief that is long enough for the checks.', 500000, 2, '{beauty-and-skincare}',
   public.lagos_today() + 5, public.lagos_today() + 10, now(), now(), now()),
  ('e6000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000e6001', 'open', 'ugc', 'Card ugc',
   'A brief that is long enough for the checks.', 500000, 2, '{beauty-and-skincare}',
   public.lagos_today() + 5, public.lagos_today() + 10, now(), now(), now());
insert into public.campaign_platforms (campaign_id, platform, min_followers) values
  ('e6000000-0000-0000-0000-000000000001', 'instagram', null),
  ('e6000000-0000-0000-0000-000000000002', 'instagram', null);
insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, deliverables_per_creator,
                                       script_mode, rights_organic_social, rights_territory)
values ('e6000000-0000-0000-0000-000000000003', 'Shea body butter', 'Show how it feels', 'video', 2,
        'creator_writes', true, 'nigeria');
update public.campaigns set drafts_required = true where id = 'e6000000-0000-0000-0000-000000000001';

-- The card, as the function owner (nobody else may call it) ---------------------------------------
select is(
  (select array_agg(key order by key)
     from jsonb_object_keys(public.campaign_card(
       (select k from public.campaigns k where k.id = 'e6000000-0000-0000-0000-000000000002'),
       '00000000-0000-0000-0000-0000000e6101')) as key),
  (select array_agg(key order by key) from unnest(array[
     -- every key of the previous definition (20261220100200_ugc_browse)
     'id', 'title', 'status', 'content_style', 'campaign_type', 'ugc', 'business_name', 'business_city',
     'business_state', 'business_rating', 'niches', 'states', 'verified_only', 'views_fit_only',
     'payment_model', 'price_kobo', 'cpc_kobo', 'min_cpc_kobo', 'destination_host', 'utm_tags', 'blocked_channels',
     'places', 'places_taken', 'applications_close_on', 'post_from', 'deliver_by', 'ends_on',
     'checkpoints_enabled', 'checkpoint_interval_days', 'checkpoint_evidence', 'checkpoint_dates',
     'final_requirements', 'published_at', 'platforms', 'deliverables', 'problems',
     -- the one new key
     'drafts_required']) as key),
  'the card has every previous key and drafts_required, and no other');

select is(
  (select public.campaign_card(k, '00000000-0000-0000-0000-0000000e6101') -> 'drafts_required'
     from public.campaigns k where k.id = 'e6000000-0000-0000-0000-000000000001'),
  'true'::jsonb, 'a campaign that asks for drafts says so');
select is(
  (select public.campaign_card(k, '00000000-0000-0000-0000-0000000e6101') -> 'drafts_required'
     from public.campaigns k where k.id = 'e6000000-0000-0000-0000-000000000002'),
  'false'::jsonb, 'a campaign made without the switch reads false');
select is(
  (select public.campaign_card(k, '00000000-0000-0000-0000-0000000e6101') -> 'drafts_required'
     from public.campaigns k where k.id = 'e6000000-0000-0000-0000-000000000003'),
  'false'::jsonb, 'a ugc campaign reads false too');

-- The other values are what they were.
select is(
  (select (public.campaign_card(k, '00000000-0000-0000-0000-0000000e6101') - 'drafts_required' - 'id' - 'title')
     from public.campaigns k where k.id = 'e6000000-0000-0000-0000-000000000001'),
  (select (public.campaign_card(k, '00000000-0000-0000-0000-0000000e6101') - 'drafts_required' - 'id' - 'title')
     from public.campaigns k where k.id = 'e6000000-0000-0000-0000-000000000002'),
  'apart from the switch, id and title, two campaigns with the same terms have the same card');
select is(
  (select public.campaign_card(k, '00000000-0000-0000-0000-0000000e6101') ->> 'business_name'
     from public.campaigns k where k.id = 'e6000000-0000-0000-0000-000000000001'),
  'Card Drafts Ltd', 'the business name is still there');
select is(
  (select (public.campaign_card(k, '00000000-0000-0000-0000-0000000e6101') -> 'ugc') ->> 'product'
     from public.campaigns k where k.id = 'e6000000-0000-0000-0000-000000000003'),
  'Shea body butter', 'a ugc card still carries its terms');
select is(
  (select jsonb_array_length(public.campaign_card(k, '00000000-0000-0000-0000-0000000e6101') -> 'platforms')
     from public.campaigns k where k.id = 'e6000000-0000-0000-0000-000000000001'),
  1, 'the platforms are still there');

-- Through the two functions a creator reaches it by ---------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "e6e6e6e6-0000-0000-0000-0000000e6101"}'; -- creator

select is(
  (select public.get_campaign('e6000000-0000-0000-0000-000000000001') -> 'drafts_required'),
  'true'::jsonb, 'get_campaign carries it for a creator reading the terms');
select is(
  (select public.get_campaign('e6000000-0000-0000-0000-000000000001') ->> 'brief'),
  'A brief that is long enough for the checks.', 'get_campaign still adds the brief');
select is(
  (select c.campaign -> 'drafts_required' from public.list_open_campaigns() c
    where c.campaign ->> 'title' = 'Card with drafts'),
  'true'::jsonb, 'the browse list carries it');
select is(
  (select c.campaign -> 'drafts_required' from public.list_open_campaigns() c
    where c.campaign ->> 'title' = 'Card without drafts'),
  'false'::jsonb, 'the browse list reads false for one without it');

-- The grants did not change ---------------------------------------------------------------------------
select is(
  has_function_privilege('authenticated', 'public.campaign_card(public.campaigns, uuid)', 'execute'),
  false, 'campaign_card is still not callable by a signed-in person');
select is(
  has_function_privilege('anon', 'public.campaign_card(public.campaigns, uuid)', 'execute'),
  false, 'campaign_card is still not callable by anon');

select * from finish();
rollback;
