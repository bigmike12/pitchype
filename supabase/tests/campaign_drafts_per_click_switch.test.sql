-- Proves the database sequence the campaign save action relies on when a draft
-- that requires post drafts is saved as pay per click: the save alone is refused
-- by campaigns_drafts_fixed_check (the drafts switch is still on), and clearing
-- the switch first (set_campaign_drafts_required(.., false), allowed because the
-- stored model is still fixed) lets the same save succeed. Nothing here moves money.
-- Run with: psql -f supabase/tests/campaign_drafts_per_click_switch.test.sql
begin;

create extension if not exists pgtap with schema extensions;

select plan(5);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000de001', 'dededede-0000-0000-0000-0000000de001', 'ada.switch@example.com', 'business');
insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000de001', 'Ada Switch Kitchen', 'Ada Obi', 'Lagos', 'Ikeja');

-- A fixed-price draft with the approval switch on, as a business leaves it after ticking the box.
insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by, drafts_required) values
  ('de000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000de001', 'draft', 'Switch draft',
   'A brief that is long enough for the checks.', 5000000, 5, public.lagos_today() + 10, public.lagos_today() + 20, true);

set local role authenticated;
set local request.jwt.claims = '{"sub": "dededede-0000-0000-0000-0000000de001"}';

-- The same save the action makes after the person picks pay per click.
create function pg_temp.save_as_per_click() returns uuid language sql as $$
  select public.save_campaign_draft(
    campaign_id => 'de000000-0000-0000-0000-000000000001', title => 'Switch draft',
    brief => 'A brief that is long enough for the checks.',
    guidelines => null, niches => '{}', states => '{}', verified_only => false,
    price_kobo => 2500000, places => 3,
    applications_close_on => public.lagos_today() + 10, post_from => null,
    deliver_by => public.lagos_today() + 20,
    platforms => '[{"platform": "instagram", "min_followers": null}]',
    deliverables => '[{"platform": "instagram", "kind": "story", "quantity": 1}]',
    payment_model => 'per_click', cpc_kobo => 5000,
    destination_url => 'https://www.konga.com/xmas', utm_tags => true,
    blocked_channels => '{}')
$$;

select throws_ok($$ select pg_temp.save_as_per_click() $$, '23514', null,
  'saving the draft as per click while the switch is still on is refused by the check');
select lives_ok($$ select public.set_campaign_drafts_required('de000000-0000-0000-0000-000000000001', false) $$,
  'clearing the switch first is allowed while the stored model is fixed');
select lives_ok($$ select pg_temp.save_as_per_click() $$,
  'the same per-click save then succeeds');
select is((select payment_model::text from public.campaigns where id = 'de000000-0000-0000-0000-000000000001'), 'per_click',
  'the draft is now per click');
select is((select drafts_required from public.campaigns where id = 'de000000-0000-0000-0000-000000000001'), false,
  'and the switch is off');

select * from finish();
rollback;
