-- Proves migration 20261219100000_business_domains: a business adds a domain and
-- gets a stable token; only the server marks it verified; people read only their
-- own rows; destination_verified() covers the domain, its subdomains and www but
-- never a look-alike; a campaign with a destination can't be sent for listing
-- until its domain is verified, and a campaign without one is unaffected.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(42);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d0a01', 'd0d0d0d0-0000-0000-0000-0000000d0a01', 'ada.domain@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d0a02', 'd0d0d0d0-0000-0000-0000-0000000d0a02', 'bola.domain@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000d0b01', 'd0d0d0d0-0000-0000-0000-0000000d0b01', 'chi.domain@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000d0c01', 'd0d0d0d0-0000-0000-0000-0000000d0c01', 'zed.domain@example.com', 'admin');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000d0a01', 'Ada Domain Kitchen', 'Ada Obi', 'Lagos', 'Ikeja'),
  ('00000000-0000-0000-0000-0000000d0a02', 'Bola Domain Shop', 'Bola A', 'Oyo', 'Ibadan');

-- Ada's drafts: one with a destination, one without; both ready to submit otherwise.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places, applications_close_on,
                              deliver_by, post_from, ends_on, content_style, destination_url) values
  ('d0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000d0a01', 'draft', 'With link',
   'A brief that is long enough for the checks.', 5000000, 2, public.lagos_today() + 10, public.lagos_today() + 20,
   public.lagos_today() + 12, public.lagos_today() + 30, 'storytelling', 'https://shop.adakitchen.com/sale'),
  ('d0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000d0a01', 'draft', 'No link',
   'A brief that is long enough for the checks.', 5000000, 2, public.lagos_today() + 10, public.lagos_today() + 20,
   public.lagos_today() + 12, public.lagos_today() + 30, 'storytelling', null);
-- Trusted: Ada has had a campaign approved, so a plain fixed-price campaign goes live unreviewed.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places, applications_close_on,
                              deliver_by, post_from, ends_on, content_style, destination_url, approved_at) values
  ('d0000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000d0a01', 'open', 'Approved before',
   'A brief that is long enough for the checks.', 5000000, 2, public.lagos_today() + 10, public.lagos_today() + 20,
   public.lagos_today() + 12, public.lagos_today() + 30, 'storytelling', null, now());
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places, applications_close_on,
                              deliver_by, post_from, ends_on, content_style, destination_url) values
  ('d0000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000d0a01', 'draft', 'Instagram link',
   'A brief that is long enough for the checks.', 5000000, 2, public.lagos_today() + 10, public.lagos_today() + 20,
   public.lagos_today() + 12, public.lagos_today() + 30, 'storytelling', 'https://www.instagram.com/adakitchen/'),
  ('d0000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-0000000d0a01', 'draft', 'Unscanned link',
   'A brief that is long enough for the checks.', 5000000, 2, public.lagos_today() + 10, public.lagos_today() + 20,
   public.lagos_today() + 12, public.lagos_today() + 30, 'storytelling', 'https://adakitchen.com/unscanned'),
  ('d0000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-0000000d0a01', 'draft', 'Flagged link',
   'A brief that is long enough for the checks.', 5000000, 2, public.lagos_today() + 10, public.lagos_today() + 20,
   public.lagos_today() + 12, public.lagos_today() + 30, 'storytelling', 'https://adakitchen.com/flagged'),
  ('d0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-0000000d0a01', 'draft', 'Own site link',
   'A brief that is long enough for the checks.', 5000000, 2, public.lagos_today() + 10, public.lagos_today() + 20,
   public.lagos_today() + 12, public.lagos_today() + 30, 'storytelling', 'https://ownsite-unverified.com/sale');
insert into public.campaign_platforms (campaign_id, platform) values
  ('d0000000-0000-0000-0000-000000000001', 'instagram'), ('d0000000-0000-0000-0000-000000000002', 'instagram'),
  ('d0000000-0000-0000-0000-000000000003', 'instagram'), ('d0000000-0000-0000-0000-000000000004', 'instagram'),
  ('d0000000-0000-0000-0000-000000000005', 'instagram'), ('d0000000-0000-0000-0000-000000000006', 'instagram');
insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity) values
  ('d0000000-0000-0000-0000-000000000001', 1, 'instagram', 'reel', 1),
  ('d0000000-0000-0000-0000-000000000002', 1, 'instagram', 'reel', 1),
  ('d0000000-0000-0000-0000-000000000003', 1, 'instagram', 'reel', 1),
  ('d0000000-0000-0000-0000-000000000004', 1, 'instagram', 'reel', 1),
  ('d0000000-0000-0000-0000-000000000005', 1, 'instagram', 'reel', 1),
  ('d0000000-0000-0000-0000-000000000006', 1, 'instagram', 'reel', 1);

-- Adding a domain ----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0a01"}'; -- Ada
select matches(public.add_business_domain('adakitchen.com'), '^[0-9a-f]{32}$', 'a business gets a 32-character token');
select is(public.add_business_domain('adakitchen.com'), (select token from public.business_domains where domain = 'adakitchen.com'),
  'adding the same domain again returns the same token');
select throws_ok($$ select public.add_business_domain('localhost') $$, '23514', null, 'a name that is not a domain is refused');
select throws_ok($$ select public.add_business_domain('Ada.COM') $$, '23514', null, 'an upper-case name is refused (the app lower-cases it)');
select throws_ok($$ insert into public.business_domains (user_id, domain) values ('00000000-0000-0000-0000-0000000d0a01', 'x.com') $$,
  '42501', null, 'nobody writes the table directly');
select throws_ok($$ select public.mark_business_domain_checked('00000000-0000-0000-0000-0000000d0a01', 'adakitchen.com', true) $$,
  '42501', null, 'a business cannot mark its own domain verified');
select is((select count(*)::int from public.business_domains), 1, 'Ada reads her own domain');

set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0a02"}'; -- Bola
select is((select count(*)::int from public.business_domains), 0, 'Bola reads none of Ada''s');
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0b01"}'; -- a creator
select throws_ok($$ select public.add_business_domain('chi.com') $$, '42501', null, 'a creator cannot add a domain');
reset role;

-- Submitting -------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0a01"}';
select throws_ok($$ select public.transition_campaign('d0000000-0000-0000-0000-000000000001', 'submit') $$,
  'P0001', 'destination_unverified', 'a link on an unverified domain cannot be sent for listing');
select is(public.transition_campaign('d0000000-0000-0000-0000-000000000002', 'submit')::text, 'open',
  'a campaign with no link is unaffected: a trusted business goes live unreviewed');
reset role;

set local role service_role;
select lives_ok($$ select public.mark_business_domain_checked('00000000-0000-0000-0000-0000000d0a01', 'adakitchen.com', true) $$,
  'the server records that the record was found');
reset role;
select ok((select verified_at is not null from public.business_domains where domain = 'adakitchen.com'), 'the domain is verified');
select ok(public.destination_verified('00000000-0000-0000-0000-0000000d0a01', 'https://www.adakitchen.com/x')
      and public.destination_verified('00000000-0000-0000-0000-0000000d0a01', 'https://shop.adakitchen.com/sale'),
  'the domain, www and a subdomain are covered');
select ok(not public.destination_verified('00000000-0000-0000-0000-0000000d0a01', 'https://notadakitchen.com/')
      and not public.destination_verified('00000000-0000-0000-0000-0000000d0a01', 'https://adakitchen.com.evil.io/')
      and not public.destination_verified('00000000-0000-0000-0000-0000000d0a02', 'https://adakitchen.com/'),
  'a look-alike is not covered, and another business''s domain is not Bola''s');

-- The server scans each link when a campaign is sent and records the answer.
set local role service_role;
select lives_ok($$ select public.record_link_scan('https://shop.adakitchen.com/sale', 'clean', '{}', 'test') $$,
  'the server records a clean scan');
select public.record_link_scan('https://adakitchen.com/flagged', 'unsafe', '{MALWARE}', 'test');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0a01"}';
select is(public.transition_campaign('d0000000-0000-0000-0000-000000000001', 'submit')::text, 'open',
  'once the domain is verified the campaign goes live unreviewed, as a trusted business''s does');
reset role;

-- A verified link with no clean scan waits for an admin; a flagged link is refused.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0a01"}';
select is(public.transition_campaign('d0000000-0000-0000-0000-000000000005', 'submit')::text, 'pending_review',
  'a link with no scan sends even a trusted business''s campaign to an admin');
select throws_ok($$ select public.transition_campaign('d0000000-0000-0000-0000-000000000006', 'submit') $$,
  'P0001', 'link_unsafe', 'a link the scanner flagged refuses the campaign');
select is((select count(*)::int from public.link_scans), 0, 'a business cannot read the scan results');
reset role;

-- The platform list is the admin''s to change.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0c01"}'; -- Zed
select lives_ok($$ select public.add_platform_domain('jumia.com.ng', 'Marketplace') $$, 'an admin adds a platform');
select is((select count(*)::int from public.platform_domains where domain = 'jumia.com.ng'), 1, 'and reads it');
select throws_ok($$ select public.destination_state('00000000-0000-0000-0000-0000000d0a01', 'https://www.jumia.com.ng/x') $$, '42501', null, 'the state function stays server-only');
reset role;
select is(public.destination_state('00000000-0000-0000-0000-0000000d0a01', 'https://www.jumia.com.ng/x'), 'platform', 'the new platform''s links are allowed for review');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0a01"}'; -- Ada
select throws_ok($$ select public.add_platform_domain('evil.com', null) $$, '42501', null, 'a business cannot change the list');
select throws_ok($$ select public.remove_platform_domain('jumia.com.ng') $$, '42501', null, 'nor remove from it');
reset role;

-- A record seen missing clears the verification.
set local role service_role;
select public.mark_business_domain_checked('00000000-0000-0000-0000-0000000d0a01', 'adakitchen.com', false);
reset role;
select ok(not public.destination_verified('00000000-0000-0000-0000-0000000d0a01', 'https://adakitchen.com/'),
  'a record seen missing clears the verification');

-- Removing a domain: only the owner, and campaigns already sent are untouched.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0b01"}'; -- a creator
select throws_ok($$ select public.remove_business_domain('adakitchen.com') $$, '42501', null, 'a creator cannot remove a domain');
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0a02"}'; -- Bola
select lives_ok($$ select public.remove_business_domain('adakitchen.com') $$, 'Bola removing Ada''s domain does nothing');
reset role;
select is((select count(*)::int from public.business_domains where domain = 'adakitchen.com'), 1, 'Ada''s domain is still there');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0a01"}'; -- Ada
select public.remove_business_domain('adakitchen.com');
reset role;
select is((select count(*)::int from public.business_domains where domain = 'adakitchen.com'), 0, 'the owner removes it');
select is((select status::text from public.campaigns where id = 'd0000000-0000-0000-0000-000000000001'), 'open',
  'a campaign already sent is unaffected');

-- Platform pages: allowed, but always reviewed; other unverified sites are refused.
select is(public.destination_state('00000000-0000-0000-0000-0000000d0a01', 'https://www.instagram.com/x'), 'platform', 'an Instagram page is a platform link');
select is(public.destination_state('00000000-0000-0000-0000-0000000d0a01', 'https://kemi.myshopify.com/'), 'platform', 'a myshopify store is a platform link');
select is(public.destination_state('00000000-0000-0000-0000-0000000d0a01', 'https://notinstagram.com/'), 'unverified', 'a look-alike of a platform is unverified');
select is(public.destination_state('00000000-0000-0000-0000-0000000d0a01', 'https://ownsite-unverified.com/'), 'unverified', 'an unlisted site that is not verified is unverified');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0a01"}';
select is(public.transition_campaign('d0000000-0000-0000-0000-000000000003', 'submit')::text, 'pending_review',
  'a platform link is accepted but waits for an admin, even from a trusted business');
select throws_ok($$ select public.transition_campaign('d0000000-0000-0000-0000-000000000004', 'submit') $$,
  'P0001', 'destination_unverified', 'a business''s own unverified site is still refused');
reset role;
select is((select status::text from public.campaigns where id = 'd0000000-0000-0000-0000-000000000003'), 'pending_review', 'and it is in the queue');

-- The creator's page asks by campaign id, through the server only.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0d0d0d0-0000-0000-0000-0000000d0b01"}';
select throws_ok($$ select public.campaign_destination_state('d0000000-0000-0000-0000-000000000003') $$,
  '42501', null, 'a signed-in person cannot call the state function directly');
reset role;
set local role service_role;
select is(public.campaign_destination_state('d0000000-0000-0000-0000-000000000003'), 'platform', 'the server reads a platform link''s state');
select is(public.campaign_destination_state('d0000000-0000-0000-0000-000000000002'), null, 'and nothing for a campaign with no link');
reset role;

select * from finish();
rollback;
