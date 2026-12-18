-- Proves the tracked links on fixed-price hires (migration 20261216100000):
-- a fixed-price link counts human visits and never a preview or bot, repeats
-- are not counted, clicks stop when the hire settles, and recording a click
-- never writes money. Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000cf001', 'cfcfcfcf-0000-0000-0000-0000000cf001', 'ada.fixed@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000cf011', 'cfcfcfcf-0000-0000-0000-0000000cf011', 'chidi.fixed@example.com', 'influencer');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000cf001', 'Ada Fixed Ltd', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.influencer_profiles (user_id, display_name, state, city, niches, published) values
  ('00000000-0000-0000-0000-0000000cf011', 'Chidi Fixed', 'Lagos', 'Yaba', '{fashion}', true);

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places, destination_url,
                              applications_close_on, deliver_by, published_at, submitted_at, approved_at) values
  ('cf000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cf001', 'open', 'Fixed link',
   'A brief that is long enough for the checks.', 500000, 3, 'https://shop.example.com/fixed',
   public.lagos_today() + 2, public.lagos_today() + 5, now(), now(), now());

insert into public.applications (id, campaign_id, creator_id, status) values
  ('cf000000-0000-0000-0000-0000000000a1', 'cf000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cf011', 'approved');

insert into public.engagements (id, application_id, campaign_id, business_id, creator_id, status, agreed_price_kobo,
                                pay_by, funded_at, started_at, business_fee_kobo, creator_fee_bps, creator_min_fee_kobo, fee_config_id)
values ('cf000000-0000-0000-0000-0000000000e1', 'cf000000-0000-0000-0000-0000000000a1',
        'cf000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000cf001',
        '00000000-0000-0000-0000-0000000cf011', 'in_progress', 500000, now() + interval '48 hours', now(), now(),
        50000, 500, 50000, (select id from public.fee_config order by created_at limit 1));

insert into public.tracked_links (code, engagement_id, campaign_id, business_id, creator_id)
values ('FXLNK01', 'cf000000-0000-0000-0000-0000000000e1', 'cf000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-0000000cf001', '00000000-0000-0000-0000-0000000cf011');

create temp table ledger_before as select count(*) as n from public.ledger_entries;

select is(
  (public.record_click('FXLNK01', 'fv1', 'fu1', null, 'unknown', 'human'))->>'billable', 'true',
  'a human visit to a fixed-price link is counted');
select is(
  (public.record_click('FXLNK01', 'fv1', 'fu1', null, 'unknown', 'human'))->>'reason', 'repeat',
  'the same visitor again within 24 hours is not counted');
select is(
  (public.record_click('FXLNK01', 'fv2', 'fu2', null, 'unknown', 'preview'))->>'reason', 'preview',
  'a link preview is not counted');
select is(
  (public.record_click('FXLNK01', 'fv3', 'fu3', null, 'unknown', 'bot'))->>'reason', 'bot',
  'a bot is not counted');
select is(
  (public.record_click('FXLNK01', 'fv4', 'fu4', null, 'unknown', 'human'))->>'destination',
  'https://shop.example.com/fixed', 'the visitor is sent to the destination');
select is(
  (select billable_clicks from public.tracked_links where code = 'FXLNK01'), 2::integer,
  'two human visits are counted on the link');
select is(
  (select total_hits from public.tracked_links where code = 'FXLNK01'), 5::integer,
  'every hit is stored, counted or not');
select is(
  (select count(*) from public.ledger_entries), (select n from ledger_before),
  'recording a click writes no money');

update public.engagements set status = 'accepted', settled_at = now(), settle_outcome = 'release',
       released_kobo = 500000, refunded_kobo = 0
 where id = 'cf000000-0000-0000-0000-0000000000e1';
select is(
  (public.record_click('FXLNK01', 'fv5', 'fu5', null, 'unknown', 'human'))->>'reason', 'hire_ended',
  'after the hire settles, clicks stop counting');

select * from finish();
rollback;
