-- Proves the rehire offers table (migration 20261221100000): its shape and
-- checks, the one-open-offer rule, who can read it, the widened hidden
-- campaign source and the notices that keep quiet for hidden campaigns.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(29);

-- Setup, as the database owner ---------------------------------------------------
-- Ada (business) and Bayo (creator) did a hire together; Cora (business) and
-- Dayo (creator) are strangers to the offer; Efua is an admin.
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000a7001', 'f7000000-0000-0000-0000-000000000001', 'ada.rehire@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000a7002', 'f7000000-0000-0000-0000-000000000002', 'cora.rehire@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000a7009', 'f7000000-0000-0000-0000-000000000009', 'efua.rehire@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000b7001', 'f7000000-0000-0000-0000-000000000011', 'bayo.rehire@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000b7002', 'f7000000-0000-0000-0000-000000000012', 'dayo.rehire@example.com', 'influencer');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000a7001', 'Ada Rehire', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000a7002', 'Cora Rehire', 'Cora C', 'Lagos', 'Yaba');
insert into public.influencer_profiles (user_id, display_name, state, city, slug, niches, published) values
  ('00000000-0000-0000-0000-0000000b7001', 'Bayo Rehire', 'Oyo', 'Ibadan', 'bayo-rehire', '{fashion}', true),
  ('00000000-0000-0000-0000-0000000b7002', 'Dayo Rehire', 'Oyo', 'Ibadan', 'dayo-rehire', '{fashion}', true);

-- The earlier hire the offers come from (a plain campaign, in progress is
-- enough for the foreign key).
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, published_at, submitted_at) values
  ('71000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000a7001', 'in_progress', 'First job',
   'A brief that is long enough for the checks.', 5000000, 1, public.lagos_today() + 10, public.lagos_today() + 20, now(), now());
insert into public.applications (id, campaign_id, creator_id, status) values
  ('71000000-0000-0000-0000-0000000a0001', '71000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-0000000b7001', 'approved');
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by) values
  ('71000000-0000-0000-0000-0000000e0001', '71000000-0000-0000-0000-0000000a0001',
   '71000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000a7001',
   '00000000-0000-0000-0000-0000000b7001', 5000000, now() + interval '48 hours');

-- Shape ---------------------------------------------------------------------------
select has_table('public', 'rehire_offers', 'the offers table exists');
select has_type('public', 'rehire_offer_status', 'the status type exists');
select is((select relrowsecurity from pg_class where oid = 'public.rehire_offers'::regclass), true,
          'row level security is on');
select is((select array_agg(e.enumlabel::text order by e.enumsortorder)
             from pg_enum e where e.enumtypid = 'public.rehire_offer_status'::regtype),
          array['pending', 'accepted', 'declined', 'lapsed', 'withdrawn'],
          'an offer is pending, accepted, declined, lapsed or withdrawn');
select is((select count(*)::int from pg_enum e
            where e.enumtypid = 'public.notification_kind'::regtype
              and e.enumlabel in ('rehire_offer_received', 'rehire_offer_accepted',
                                  'rehire_offer_declined', 'rehire_offer_lapsed')),
          4, 'the four offer notification kinds exist');

-- Checks ----------------------------------------------------------------------------
select lives_ok($$
  insert into public.rehire_offers
    (id, business_id, creator_id, source_engagement_id, campaign_type, title, brief,
     deliverables, price_kobo, deliver_by, expires_at)
  values ('71000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-0000000a7001',
          '00000000-0000-0000-0000-0000000b7001', '71000000-0000-0000-0000-0000000e0001',
          'influencer', 'Second job', 'Show our new range in a fun video this month.',
          '[{"platform":"instagram","kind":"reel","quantity":1}]', 500000,
          public.lagos_today() + 12, now() + interval '5 days')
$$, 'an influencer offer for the minimum price is stored');
select throws_ok($$
  insert into public.rehire_offers
    (business_id, creator_id, source_engagement_id, campaign_type, title, brief, price_kobo, deliver_by, expires_at)
  values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000b7002',
          '71000000-0000-0000-0000-0000000e0001', 'influencer', 'Cheap job',
          'Show our new range in a fun video this month.', 499900,
          public.lagos_today() + 12, now() + interval '5 days')
$$, '23514', null, 'a price under 5,000 naira is refused');
select throws_ok($$
  insert into public.rehire_offers
    (business_id, creator_id, source_engagement_id, campaign_type, title, brief, price_kobo, deliver_by, expires_at)
  values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000b7002',
          '71000000-0000-0000-0000-0000000e0001', 'influencer', 'Short brief', 'Too short', 500000,
          public.lagos_today() + 12, now() + interval '5 days')
$$, '23514', null, 'a brief under 20 characters is refused');
select throws_ok($$
  insert into public.rehire_offers
    (business_id, creator_id, source_engagement_id, campaign_type, title, brief, price_kobo, deliver_by, note, expires_at)
  values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000b7002',
          '71000000-0000-0000-0000-0000000e0001', 'influencer', 'Long note',
          'Show our new range in a fun video this month.', 500000,
          public.lagos_today() + 12, repeat('n', 501), now() + interval '5 days')
$$, '23514', null, 'a note over 500 characters is refused');
select throws_ok($$
  insert into public.rehire_offers
    (business_id, creator_id, source_engagement_id, campaign_type, title, brief, price_kobo, deliver_by, expires_at)
  values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000a7001',
          '71000000-0000-0000-0000-0000000e0001', 'influencer', 'Self offer',
          'Show our new range in a fun video this month.', 500000,
          public.lagos_today() + 12, now() + interval '5 days')
$$, '23514', null, 'a business cannot offer itself');
select throws_ok($$
  insert into public.rehire_offers
    (business_id, creator_id, source_engagement_id, campaign_type, title, brief, price_kobo, deliver_by, expires_at)
  values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000b7002',
          '71000000-0000-0000-0000-0000000e0001', 'ugc', 'UGC without terms',
          'Show our new range in a fun video this month.', 500000,
          public.lagos_today() + 12, now() + interval '5 days')
$$, '23514', null, 'a UGC offer must carry its rights terms');
select throws_ok($$
  insert into public.rehire_offers
    (business_id, creator_id, source_engagement_id, campaign_type, title, brief, terms, price_kobo, deliver_by, expires_at)
  values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000b7002',
          '71000000-0000-0000-0000-0000000e0001', 'influencer', 'Influencer with terms',
          'Show our new range in a fun video this month.', '{"a":1}', 500000,
          public.lagos_today() + 12, now() + interval '5 days')
$$, '23514', null, 'an influencer offer carries no rights terms');
select throws_ok($$
  insert into public.rehire_offers
    (business_id, creator_id, campaign_type, title, brief, price_kobo, deliver_by, expires_at)
  values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000b7002',
          'influencer', 'No earlier hire',
          'Show our new range in a fun video this month.', 500000,
          public.lagos_today() + 12, now() + interval '5 days')
$$, '23502', null, 'an offer must name the hire it comes from');
select throws_ok($$
  update public.rehire_offers set status = 'accepted' where id = '71000000-0000-0000-0000-00000000f001'
$$, '23514', null, 'an accepted offer must name its hire');

-- One open offer per business and creator --------------------------------------------
select throws_ok($$
  insert into public.rehire_offers
    (business_id, creator_id, source_engagement_id, campaign_type, title, brief, price_kobo, deliver_by, expires_at)
  values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000b7001',
          '71000000-0000-0000-0000-0000000e0001', 'influencer', 'Another job',
          'Show our new range in a fun video this month.', 500000,
          public.lagos_today() + 12, now() + interval '5 days')
$$, '23505', null, 'a second pending offer for the same pair is refused');
update public.rehire_offers set status = 'declined', decided_at = now()
 where id = '71000000-0000-0000-0000-00000000f001';
select lives_ok($$
  insert into public.rehire_offers
    (business_id, creator_id, source_engagement_id, campaign_type, title, brief, price_kobo, deliver_by, expires_at)
  values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000b7001',
          '71000000-0000-0000-0000-0000000e0001', 'influencer', 'Another job',
          'Show our new range in a fun video this month.', 500000,
          public.lagos_today() + 12, now() + interval '5 days')
$$, 'a new offer is allowed once the first was declined');

-- The hidden campaign source ----------------------------------------------------------
select lives_ok($$
  insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                                applications_close_on, deliver_by, published_at, submitted_at, source)
  values ('71000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000a7001', 'in_progress',
          'Second job', 'Show our new range in a fun video this month.', 500000, 1,
          public.lagos_today(), public.lagos_today() + 12, now(), now(), 'rehire')
$$, 'a campaign can have the source rehire');
select throws_ok($$
  insert into public.campaigns (business_id, status, title, brief, price_kobo, places,
                                applications_close_on, deliver_by, published_at, submitted_at, source)
  values ('00000000-0000-0000-0000-0000000a7001', 'in_progress',
          'Odd source', 'Show our new range in a fun video this month.', 500000, 1,
          public.lagos_today(), public.lagos_today() + 12, now(), now(), 'other')
$$, '23514', null, 'any other source is refused');

-- Notices stay quiet for a hidden rehire campaign --------------------------------------
-- (applications_notify, engagements_notify; the fact keeps the name rate_card.)
insert into public.applications (id, campaign_id, creator_id, status) values
  ('71000000-0000-0000-0000-0000000a0002', '71000000-0000-0000-0000-000000000002',
   '00000000-0000-0000-0000-0000000b7001', 'approved');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a7001' and kind = 'application_received'
              and data ->> 'campaign_id' = '71000000-0000-0000-0000-000000000001'),
          1, 'control: an ordinary campaign does tell its business about an application');
select is((select count(*)::int from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a7001' and kind = 'application_received'
              and data ->> 'campaign_id' = '71000000-0000-0000-0000-000000000002'),
          0, 'no new-application notice for a hidden rehire campaign');
insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, agreed_price_kobo, pay_by) values
  ('71000000-0000-0000-0000-0000000e0002', '71000000-0000-0000-0000-0000000a0002',
   '71000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000a7001',
   '00000000-0000-0000-0000-0000000b7001', 500000, now() + interval '48 hours');
update public.engagements set status = 'cancelled', cancel_reason = 'payment_expired', cancelled_at = now()
 where id = '71000000-0000-0000-0000-0000000e0002';
select is((select (data ->> 'rate_card')::boolean from public.notifications
            where user_id = '00000000-0000-0000-0000-0000000a7001' and kind = 'hire_lapsed'
              and data ->> 'engagement_id' = '71000000-0000-0000-0000-0000000e0002'),
          true, 'the lapsed-hire notice of a rehire hire carries the direct-order fact');

-- Who can read and write ----------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000001"}';
select is((select count(*)::int from public.rehire_offers), 2, 'the business sees the offers it sent');
select throws_ok($$
  insert into public.rehire_offers
    (business_id, creator_id, source_engagement_id, campaign_type, title, brief, price_kobo, deliver_by, expires_at)
  values ('00000000-0000-0000-0000-0000000a7001', '00000000-0000-0000-0000-0000000b7002',
          '71000000-0000-0000-0000-0000000e0001', 'influencer', 'Direct write',
          'Show our new range in a fun video this month.', 500000,
          public.lagos_today() + 12, now() + interval '5 days')
$$, '42501', null, 'nobody inserts an offer directly');
select throws_ok($$ update public.rehire_offers set price_kobo = 900000 $$, '42501', null,
                 'nobody updates an offer directly');
select throws_ok($$ delete from public.rehire_offers $$, '42501', null,
                 'nobody deletes an offer directly');

set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000011"}';
select is((select count(*)::int from public.rehire_offers), 2, 'the creator sees the offers made to them');

set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000002"}';
select is((select count(*)::int from public.rehire_offers), 0, 'another business sees none');

set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000012"}';
select is((select count(*)::int from public.rehire_offers), 0, 'another creator sees none');

set local request.jwt.claims = '{"sub": "f7000000-0000-0000-0000-000000000009"}';
select is((select count(*)::int from public.rehire_offers), 2, 'an admin sees all');

select * from finish();
rollback;
