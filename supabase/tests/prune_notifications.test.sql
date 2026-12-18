-- prune_notifications(): read notifications go after 90 days, unread after
-- 180, money and dispute kinds never, and nothing whose email is still
-- queued. Only the service role may call it.
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

insert into public.users (id, auth_user_id, email, role) values
  ('00000000-0000-0000-0000-0000000d6001', 'd6d6d6d6-0000-0000-0000-0000000d6001', 'prune.ada@example.com', 'business');

-- One row per case. `ago` is how old the notification is, in days.
create temp table cases (tag text primary key, id uuid not null);
grant select on cases to service_role;

create function pg_temp.add(tag text, kind public.notification_kind, ago integer,
                            is_read boolean, queued boolean default false,
                            attempts integer default 0)
returns void language sql as $$
  with n as (
    insert into public.notifications
      (user_id, kind, occurred_at, read_at, email_due_at, emailed_at, email_attempts)
    values ('00000000-0000-0000-0000-0000000d6001', kind,
            now() - make_interval(days => ago),
            case when is_read then now() - make_interval(days => ago) end,
            case when queued then now() - make_interval(days => ago) end,
            null, attempts)
    returning id)
  insert into cases select tag, id from n;
$$;

select pg_temp.add('read_old',        'application_received', 91, true);
select pg_temp.add('read_recent',     'application_received', 89, true);
select pg_temp.add('unread_90',       'application_received', 100, false);
select pg_temp.add('unread_old',      'application_received', 181, false);
select pg_temp.add('unread_179',      'application_received', 179, false);
select pg_temp.add('money_read_old',  'payout_paid', 400, true);
select pg_temp.add('money_unread_old','engagement_settled', 400, false);
select pg_temp.add('dispute_old',     'dispute_opened', 400, true);
select pg_temp.add('hype_old',        'hype_received', 400, true);
select pg_temp.add('queued_old',      'application_received', 400, true, true, 0);
select pg_temp.add('gave_up_old',     'application_received', 400, true, true, 5);

set local role anon;
select throws_ok($$ select public.prune_notifications() $$, '42501', null,
  'an anonymous caller cannot prune');
reset role;
set local role authenticated;
select throws_ok($$ select public.prune_notifications() $$, '42501', null,
  'a signed-in person cannot prune');
reset role;

set local role service_role;
create temp table removed as select public.prune_notifications() as n;
reset role;

create function pg_temp.kept(tag text) returns boolean language sql as $$
  select exists (select 1 from public.notifications n join cases c on c.id = n.id where c.tag = kept.tag);
$$;

select is((select n from removed) >= 3, true, 'it removes at least the three test rows that are due (other old rows may go too)');
select is(pg_temp.kept('read_old'), false, 'a read notification past 90 days is removed');
select is(pg_temp.kept('read_recent'), true, 'a read notification under 90 days stays');
select is(pg_temp.kept('unread_90'), true, 'an unread one past 90 days stays');
select is(pg_temp.kept('unread_179'), true, 'an unread one under 180 days stays');
select is(pg_temp.kept('unread_old'), false, 'an unread one past 180 days is removed');
select is(pg_temp.kept('money_read_old'), true, 'a payout notice is never removed, read');
select is(pg_temp.kept('money_unread_old'), true, 'a settlement notice is never removed, unread');
select is(pg_temp.kept('dispute_old'), true, 'a dispute notice is never removed');
select is(pg_temp.kept('hype_old'), true, 'a Hype notice is never removed');
select is(pg_temp.kept('queued_old'), true, 'one whose email is still queued stays, however old');
select is(pg_temp.kept('gave_up_old'), false, 'one whose email gave up after 5 attempts can go');

-- A second run finds nothing more to remove from our rows.
set local role service_role;
select is((select count(*)::integer from (select public.prune_notifications()) x), 1, 'running again is harmless');
reset role;
select is((select count(*)::integer from public.notifications n join cases c on c.id = n.id), 8,
  'eight of the eleven rows are left: the three due ones are gone');

select * from finish();
rollback;
