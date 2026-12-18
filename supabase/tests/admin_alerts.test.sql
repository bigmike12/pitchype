-- Proves the rules from the create_admin_alerts migration: only the server
-- raises alerts and only admins read and resolve them; one alert stays open
-- per thing however many times it is raised; resolving needs a note and
-- happens once; nothing is written or deleted directly. Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(28);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000a1001', 'aaaaaaaa-0000-0000-0000-0000000a1001', 'ada.al@example.com', 'business'),
  ('00000000-0000-0000-0000-0000000a1002', 'aaaaaaaa-0000-0000-0000-0000000a1002', 'efe.al@example.com', 'admin'),
  ('00000000-0000-0000-0000-0000000a1003', 'aaaaaaaa-0000-0000-0000-0000000a1003', 'tola.al@example.com', 'admin');

-- Raising, as the server --------------------------------------------------------
set local role service_role;

select is(public.raise_admin_alert('payment_needs_review', 'pit_ref_one', 'Paystack confirmed it, but it could not be applied (payment_total_wrong).'),
  true, 'the server raises an alert');
select is(public.raise_admin_alert('payment_needs_review', 'pit_ref_one', 'Same payment seen again by the webhook.'),
  false, 'the same payment raised again opens nothing new');
select is((select count(*)::integer from public.admin_alerts), 1, 'so there is one alert');
select is((select detail from public.admin_alerts),
  'Paystack confirmed it, but it could not be applied (payment_total_wrong).',
  'and it keeps the first words');
select is(public.raise_admin_alert('payment_currency_mismatch', 'pit_ref_one', 'Paid in USD.'),
  true, 'another kind for the same reference is its own alert');
select is(public.raise_admin_alert('payment_needs_review', 'pit_ref_two', 'Another payment.'),
  true, 'and another reference too');

select throws_ok($$ select public.raise_admin_alert('made_up', 'ref', 'detail') $$,
  'P0001', 'alert_invalid', 'an unknown kind is refused');
select throws_ok($$ select public.raise_admin_alert('payment_needs_review', '  ', 'detail') $$,
  'P0001', 'alert_invalid', 'a blank reference is refused');
select throws_ok($$ select public.raise_admin_alert('payment_needs_review', 'ref', '') $$,
  'P0001', 'alert_invalid', 'a blank detail is refused');
select throws_ok(format($$ select public.raise_admin_alert('payment_needs_review', 'ref', %L) $$, repeat('a', 301)),
  'P0001', 'alert_invalid', 'a detail over 300 characters is refused');

select throws_ok($$ insert into public.admin_alerts (kind, reference, detail)
                    values ('payment_needs_review', 'sneaky', 'Written straight to the table.') $$,
  '42501', null, 'the server cannot insert directly');
select throws_ok($$ update public.admin_alerts set detail = 'changed' $$,
  '42501', null, 'the server cannot update directly');
select throws_ok($$ delete from public.admin_alerts $$,
  '42501', null, 'the server cannot delete');

-- Nobody else raises or reads ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000a1001"}';

select throws_ok($$ select public.raise_admin_alert('payment_needs_review', 'ref', 'detail') $$,
  '42501', null, 'a signed-in business cannot raise an alert');
select is((select count(*)::integer from public.admin_alerts), 0, 'a business sees no alerts');
select throws_ok($$ select public.resolve_admin_alert((select id from public.admin_alerts limit 1), 'A note here') $$,
  '42501', null, 'a business cannot resolve one');

-- Resolving, as an admin ---------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000a1002"}';

select throws_ok($$ select public.raise_admin_alert('payment_needs_review', 'ref', 'detail') $$,
  '42501', null, 'an admin cannot raise one either: only the server does');
select is((select count(*)::integer from public.admin_alerts), 3, 'an admin sees every alert');
select is((select count(*)::integer from public.admin_alerts where resolved_at is null), 3, 'all of them open');

select throws_ok($$ select public.resolve_admin_alert((select id from public.admin_alerts where reference = 'pit_ref_two'), 'no') $$,
  'P0001', 'alert_note_required', 'a note needs 3 characters');
select throws_ok($$ select public.resolve_admin_alert('00000000-0000-0000-0000-00000000dead', 'A note here') $$,
  'P0001', 'no_such_alert', 'an alert that does not exist is refused');
select lives_ok($$ select public.resolve_admin_alert((select id from public.admin_alerts where reference = 'pit_ref_two'), 'Checked in Paystack; refunded by hand.') $$,
  'an admin resolves an alert with a note');
select is((select resolution_note from public.admin_alerts where reference = 'pit_ref_two'),
  'Checked in Paystack; refunded by hand.', 'the note is kept');
select is((select resolved_by from public.admin_alerts where reference = 'pit_ref_two'),
  '00000000-0000-0000-0000-0000000a1002'::uuid, 'with who resolved it');

set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000a1003"}';
select throws_ok($$ select public.resolve_admin_alert((select id from public.admin_alerts where reference = 'pit_ref_two'), 'Second look') $$,
  'P0001', 'alert_resolved', 'a second admin cannot overwrite a resolved alert');
select throws_ok($$ update public.admin_alerts set resolution_note = 'rewritten' $$,
  '42501', null, 'an admin cannot edit an alert directly');

-- A resolved alert can come back ----------------------------------------------------------------
set local role service_role;
select is(public.raise_admin_alert('payment_needs_review', 'pit_ref_two', 'It came back.'),
  true, 'once resolved, the same payment can raise a fresh alert');
select is((select count(*)::integer from public.admin_alerts where reference = 'pit_ref_two'), 2,
  'and the resolved one stays as the record');

select * from finish();
rollback;
