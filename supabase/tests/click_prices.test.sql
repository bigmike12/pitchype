-- Cost per click by niche (click_prices migration): an admin keeps a minimum and
-- a suggested price per niche with a general fallback; a per-click campaign needs
-- a niche and must pay the highest minimum among its niches; that minimum is
-- stored when the campaign leaves draft, so later price changes don't touch it;
-- and a creator can't propose a rate under it.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(29);

-- Ada (business), Chidi (creator), Efe (admin).
insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cb001', 'cbcbcbcb-0000-0000-0000-0000000cb001', 'ada.cp@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cb002', 'cbcbcbcb-0000-0000-0000-0000000cb002', 'chidi.cp@example.com', 'influencer'),
  ('00000000-0000-0000-0000-0000000cb003', 'cbcbcbcb-0000-0000-0000-0000000cb003', 'efe.cp@example.com', 'admin');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000cb001', 'Ada Price Store', 'Ada Obi', 'Lagos', 'Ikeja');
insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000cb002', 'Chidi Price Test', 'Lagos', 'Yaba', '{fashion,finance-and-business}', true);
insert into public.identity_checks (user_id, kind, status, reference, legal_name_entered, legal_name_on_record,
                                    id_last3, id_fingerprint, counted, decided_at)
select u.id, case u.role when 'influencer' then 'creator_nin' else 'owner_nin' end, 'verified',
       'pit_id_fx_' || replace(u.id::text, '-', ''), 'Fixture Person', 'FIXTURE PERSON', '000',
       'v1:fx-' || u.id::text, true, now()
  from public.users u
 where u.created_at = now() and u.role in ('influencer', 'business');

-- The starting prices, set here so the assertions don't depend on admin changes.
delete from public.click_prices where niche_slug is not null;
update public.click_prices set min_kobo = 5000, suggested_kobo = 10000 where niche_slug is null;
insert into public.click_prices (niche_slug, min_kobo, suggested_kobo) values
  ('finance-and-business', 10000, 20000);

-- Drafts, as the database owner: per-click ones on a platform page, so no
-- domain fixture is needed and each waits for review once sent.
create function pg_temp.draft(name text, niches text[], cpc bigint)
returns void language sql as $$
  insert into public.campaigns (business_id, title, brief, payment_model, cpc_kobo, price_kobo, places,
                                niches, destination_url, content_style,
                                applications_close_on, post_from, deliver_by, ends_on)
  values ('00000000-0000-0000-0000-0000000cb001', name, 'A brief that is long enough for the checks.',
          case when cpc is null then 'fixed' else 'per_click' end::public.payment_model,
          cpc, 2000000, 3, niches,
          case when cpc is not null then 'https://www.instagram.com/adaprices' end, 'storytelling',
          public.lagos_today() + 5, public.lagos_today() + 6,
          public.lagos_today() + 10, public.lagos_today() + 20);
  insert into public.campaign_platforms (campaign_id, platform)
  select id, 'instagram' from public.campaigns where title = name;
  insert into public.campaign_deliverables (campaign_id, position, platform, kind, quantity)
  select id, 1, 'instagram', 'story', 1 from public.campaigns where title = name;
$$;
select pg_temp.draft('CP no niche', '{}', 5000);
select pg_temp.draft('CP too cheap', '{fashion,finance-and-business}', 5000);
select pg_temp.draft('CP fair', '{fashion,finance-and-business}', 10000);
select pg_temp.draft('CP general', '{fashion}', 5000);
select pg_temp.draft('CP fixed', '{}', null);

-- Security definer: a creator can't read the table to find an id.
create function pg_temp.campaign(name text) returns uuid language sql security definer as $$
  select id from public.campaigns where title = name
$$;

-- Who can do what ----------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.set_click_price(text, bigint, bigint)', 'execute'),
  'signed-out people cannot set a price');
select ok(not has_function_privilege('anon', 'public.remove_click_price(text)', 'execute'),
  'signed-out people cannot remove a price');
select ok(not has_table_privilege('anon', 'public.click_prices', 'select'),
  'signed-out people cannot read prices');

set local role authenticated;
set local request.jwt.claims = '{"sub": "cbcbcbcb-0000-0000-0000-0000000cb002"}';
select is((select count(*) from public.click_prices), 0::bigint, 'a creator reads no prices');

set local request.jwt.claims = '{"sub": "cbcbcbcb-0000-0000-0000-0000000cb001"}';
select is((select count(*) from public.click_prices), 2::bigint, 'a business reads the prices');
select throws_ok($$ update public.click_prices set min_kobo = 5000 $$, '42501', null,
  'a business cannot write the table');
select throws_ok($$ select public.set_click_price(null, 5000, 5000) $$, '42501', null,
  'a business cannot set a price');
select throws_ok($$ select public.remove_click_price('finance-and-business') $$, '42501', null,
  'a business cannot remove a price');
select throws_ok($$ update public.campaigns set min_cpc_kobo = 5000 where title = 'CP general' $$, '42501', null,
  'a business cannot write a campaign''s stored minimum');

-- Sending drafts ------------------------------------------------------------------
select throws_ok($$ select public.transition_campaign(pg_temp.campaign('CP no niche'), 'submit') $$,
  'P0001', 'niche_required', 'a per-click campaign needs a niche');
select throws_ok($$ select public.transition_campaign(pg_temp.campaign('CP too cheap'), 'submit') $$,
  'P0001', 'cpc_below_minimum', 'the highest minimum among the niches applies');
select is(public.transition_campaign(pg_temp.campaign('CP fair'), 'submit'),
  'pending_review'::public.campaign_status, 'at that minimum it is sent');
select is((select min_cpc_kobo from public.campaigns where title = 'CP fair'), 10000::bigint,
  'the minimum is stored on the campaign');
select is(public.transition_campaign(pg_temp.campaign('CP general'), 'submit'),
  'pending_review'::public.campaign_status, 'a niche without its own price uses the general one');
select is((select min_cpc_kobo from public.campaigns where title = 'CP general'), 5000::bigint,
  'and stores it');
select lives_ok($$ select public.transition_campaign(pg_temp.campaign('CP fixed'), 'submit') $$,
  'a fixed-price campaign needs no niche');
select is((select min_cpc_kobo from public.campaigns where title = 'CP fixed'), null,
  'and stores no minimum');

-- The admin changes prices ---------------------------------------------------------
set local request.jwt.claims = '{"sub": "cbcbcbcb-0000-0000-0000-0000000cb003"}';
select throws_ok($$ select public.set_click_price(null, 4900, 10000) $$, '23514', null,
  'no minimum under ₦50');
select throws_ok($$ select public.set_click_price(null, 10000, 9900) $$, '23514', null,
  'the suggestion is never under the minimum');
select lives_ok($$ select public.set_click_price('finance-and-business', 30000, 50000) $$,
  'an admin raises a niche''s price');
select lives_ok($$ select public.set_click_price(null, 20000, 30000) $$,
  'an admin raises the general price');
select is((select min_cpc_kobo from public.campaigns where title = 'CP fair'), 10000::bigint,
  'a campaign already sent keeps its minimum');
select is(public.transition_campaign(pg_temp.campaign('CP fair'), 'approve'),
  'open'::public.campaign_status, 'and is still approved at it');
select lives_ok($$ select public.remove_click_price('finance-and-business') $$,
  'a niche''s price can be removed');
select throws_ok($$ select public.remove_click_price(null) $$, 'P0001', 'general_price_required',
  'the general price cannot');
select public.transition_campaign(pg_temp.campaign('CP general'), 'approve');

-- A creator proposes a rate ---------------------------------------------------------
reset role;
insert into public.applications (id, campaign_id, creator_id, status) values
  ('cb000000-0000-0000-0000-0000000000a1', pg_temp.campaign('CP fair'), '00000000-0000-0000-0000-0000000cb002', 'submitted');

set local role authenticated;
set local request.jwt.claims = '{"sub": "cbcbcbcb-0000-0000-0000-0000000cb002"}';
select throws_ok($$ select public.set_application_rate('cb000000-0000-0000-0000-0000000000a1', 8000) $$,
  'P0001', 'rate_below_minimum', 'a creator cannot propose under the campaign''s minimum');
select lives_ok($$ select public.set_application_rate('cb000000-0000-0000-0000-0000000000a1', 20000) $$,
  'at or above it is fine');
select is((public.get_campaign(pg_temp.campaign('CP fair')))->>'min_cpc_kobo', '10000',
  'the creator sees the campaign''s minimum');
select is(public.my_applications()->0->'campaign'->>'min_cpc_kobo', '10000',
  'and it is on their application, for changing the rate later');

select * from finish();
rollback;
