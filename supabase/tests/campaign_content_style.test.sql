-- Proves the content style rule (migration 20261216100300): a campaign must say
-- what content it wants before it leaves draft, and the choice is fixed after.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(3);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000c5001', 'c5c5c5c5-0000-0000-0000-0000000c5001', 'ada.style@example.com', 'business');

insert into public.business_profiles (user_id, business_name, contact_name, state, city) values
  ('00000000-0000-0000-0000-0000000c5001', 'Ada Style Ltd', 'Ada Obi', 'Lagos', 'Ikeja');

insert into public.campaigns (id, business_id, status, title, brief, price_kobo, places,
                              applications_close_on, deliver_by)
values ('c5000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000c5001', 'draft', 'Style probe',
        'A brief that is long enough for the checks.', 500000, 1,
        public.lagos_today() + 5, public.lagos_today() + 10);

select throws_ok(
  $$ update public.campaigns set status = 'pending_review' where id = 'c5000000-0000-0000-0000-000000000001' $$,
  'P0001', 'content_style_required', 'a campaign with no content style cannot leave draft');

update public.campaigns set content_style = 'storytelling' where id = 'c5000000-0000-0000-0000-000000000001';
select is((select content_style from public.campaigns where id = 'c5000000-0000-0000-0000-000000000001'),
          'storytelling', 'a draft can take a content style');

update public.campaigns set status = 'pending_review' where id = 'c5000000-0000-0000-0000-000000000001';
select throws_ok(
  $$ update public.campaigns set content_style = 'reaction' where id = 'c5000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'the content style cannot change once the campaign is submitted');

select * from finish();
rollback;
