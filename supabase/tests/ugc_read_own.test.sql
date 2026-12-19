-- Proves a business can read back its own UGC campaign and terms
-- (migration 20261220100400), and that nobody else can.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d8001', 'd8d8d8d8-0000-0000-0000-0000000d8001', 'read-own-biz@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d8002', 'd8d8d8d8-0000-0000-0000-0000000d8002', 'read-own-other@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d8003', 'd8d8d8d8-0000-0000-0000-0000000d8003', 'read-own-admin@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000d8101', 'd8d8d8d8-0000-0000-0000-0000000d8101', 'read-own-creator@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d8001', 'Read Own Ltd', 'Rola Own', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000d8002', 'Other Ltd', 'Obi Other', 'Lagos', 'Ikeja');

insert into public.campaigns (id, business_id, status, campaign_type, title, brief, guidelines, niches, states,
                              price_kobo, places, applications_close_on, deliver_by, content_style)
values
  ('d8000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d8001', 'draft', 'ugc', 'Own ugc',
   'A brief that is long enough for the checks.', 'Keep it bright', '{beauty-and-skincare}', '{Lagos}',
   500000, 3, public.lagos_today() + 5, public.lagos_today() + 10, 'product_demo'),
  ('d8000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d8001', 'draft', 'influencer', 'Own influencer',
   'A brief that is long enough for the checks.', null, '{}', '{}',
   500000, 1, public.lagos_today() + 5, public.lagos_today() + 10, null),
  ('d8000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000d8001', 'draft', 'ugc', 'Own ugc without terms',
   'A brief that is long enough for the checks.', null, '{}', '{}',
   500000, 1, public.lagos_today() + 5, public.lagos_today() + 10, null);
insert into public.ugc_campaign_terms (campaign_id, product, objective, content_format, usage_platforms, deliverables_per_creator,
                                       talking_points, script_mode, languages, rights_organic_social, rights_paid_ads,
                                       rights_months, rights_territory)
values ('d8000000-0000-0000-0000-000000000001', 'Shea body butter', 'Show how it feels', 'video', '{instagram,tiktok}', 2,
        '{Soft skin,No stickiness}', 'creator_writes', '{english}', true, true, 6, 'africa');

set local role authenticated;

set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8001"}'; -- the owner
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000001') ->> 'status', 'draft',
  'the owner reads the status');
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000001') -> 'shared' ->> 'title', 'Own ugc',
  'the owner reads the shared fields');
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000001') -> 'shared' -> 'niches', '["beauty-and-skincare"]'::jsonb,
  'niches come back as a list');
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000001') -> 'shared' ->> 'price_kobo', '500000',
  'the price comes back in kobo');
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000001') -> 'terms' ->> 'rights_months', '6',
  'the owner reads the terms');
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000001') -> 'terms' -> 'talking_points', '["Soft skin", "No stickiness"]'::jsonb,
  'lists in the terms come back as lists');
select ok(not (public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000001') -> 'terms' ? 'campaign_id'),
  'the terms do not repeat the campaign id');
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000002'), null,
  'an influencer campaign answers null');
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000003'), null,
  'a campaign with no terms row answers null');

set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8002"}'; -- another business
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000001'), null,
  'another business gets nothing');

set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8101"}'; -- a creator
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000001'), null,
  'a creator gets nothing');

set local request.jwt.claims = '{"sub": "d8d8d8d8-0000-0000-0000-0000000d8003"}'; -- an admin
select is(public.get_own_ugc_campaign('d8000000-0000-0000-0000-000000000001') -> 'shared' ->> 'title', 'Own ugc',
  'an admin can read it');

select * from finish();
rollback;
