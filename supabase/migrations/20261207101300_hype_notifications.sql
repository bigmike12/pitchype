-- Telling creators about Hypes (Creator Hub design §6.7, §7.4). Sent by
-- triggers, like the other money notices, so the reviewed money functions
-- aren't edited again:
--   hype_received      a Hype becomes held (once: only the first payment
--                      moves it out of started/abandoned)
--   hype_reversed      a Hype is reversed after a lost chargeback
--   hype_debt_cleared  a creator's debt reaches zero (clearing a Hype or
--                      paying it from the wallet)
-- The fan's email is never in the facts. Hype email has its own switch,
-- email_hypes (on by default); reversed and debt-cleared always email.

alter table public.notification_preferences
  add column email_hypes boolean not null default true;

-- Hypes changing state -------------------------------------------------------------------------

create function public.hypes_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  taken bigint;
begin
  if new.status = 'held' and old.status in ('started', 'abandoned') then
    perform public.notify(new.creator_id, 'hype_received', jsonb_build_object(
      'hypeId', new.id,
      'supporterName', new.supporter_name,
      'amountKobo', new.amount_kobo,
      'netKobo', new.net_kobo,
      'clearsAt', new.clears_at,
      'message', new.message));
  elsif new.status = 'reversed' and old.status <> 'reversed' then
    -- What came out of held money and the wallet (the rest became debt), from
    -- the reversal's own ledger group.
    select coalesce(sum(e.amount_kobo), 0) into taken
      from public.ledger_entries e
     where e.hype_id = new.id and e.event_type = 'hype_reversed'
       and e.account in ('creator_wallet_held', 'creator_wallet');
    perform public.notify(new.creator_id, 'hype_reversed', jsonb_build_object(
      'hypeId', new.id,
      'amountKobo', new.amount_kobo,
      'takenKobo', taken,
      'debtKobo', public.wallet_balance(new.creator_id, 'creator_debt')));
  end if;
  return null;
end;
$$;

create trigger hypes_notify
  after update of status on public.hypes
  for each row execute function public.hypes_notify();

-- Debt reaching zero ---------------------------------------------------------------------------

-- A creator_debt row that pays debt down (negative) and leaves none. Row
-- triggers run after the whole group is inserted, so the balance is final.
create function public.creator_debt_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.wallet_balance(new.owner_user_id, 'creator_debt') = 0 then
    perform public.notify(new.owner_user_id, 'hype_debt_cleared', '{}'::jsonb);
  end if;
  return null;
end;
$$;

create trigger creator_debt_notify
  after insert on public.ledger_entries
  for each row
  when (new.account = 'creator_debt' and new.amount_kobo < 0)
  execute function public.creator_debt_notify();

revoke all on function public.hypes_notify() from public, anon, authenticated;
revoke all on function public.creator_debt_notify() from public, anon, authenticated;

-- The switches ----------------------------------------------------------------------------------

-- As in 20261118100000_email_queue, plus the Hype switch. Callers that don't
-- send it (businesses, older code) leave it on.
drop function public.save_email_preferences(boolean, boolean, boolean);

create function public.save_email_preferences(applications boolean, campaigns boolean, messages boolean,
                                              hypes boolean default true)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
begin
  if me is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  insert into public.notification_preferences (user_id, email_applications, email_campaigns, email_messages,
                                                email_hypes)
  values (me, applications, campaigns, messages, hypes)
  on conflict (user_id) do update
    set email_applications = excluded.email_applications,
        email_campaigns = excluded.email_campaigns,
        email_messages = excluded.email_messages,
        email_hypes = excluded.email_hypes;
end;
$$;

revoke all on function public.save_email_preferences(boolean, boolean, boolean, boolean) from public, anon, service_role;
grant execute on function public.save_email_preferences(boolean, boolean, boolean, boolean) to authenticated;

-- As in 20261203100000_email_recipient_name, plus email_hypes.
drop function public.claim_due_emails(integer);

create function public.claim_due_emails(max integer)
returns table (
  id uuid,
  kind text,
  data jsonb,
  occurred_at timestamptz,
  read_at timestamptz,
  attempts integer,
  email text,
  role text,
  email_applications boolean,
  email_campaigns boolean,
  email_messages boolean,
  name text,
  email_hypes boolean
)
language sql
volatile
security definer
set search_path = ''
as $$
  with due as (
    select n.id
      from public.notifications n
     where n.emailed_at is null
       and n.email_due_at <= now()
       and n.email_attempts < 5
     order by n.email_due_at
     limit max
       for update skip locked
  ), claimed as (
    update public.notifications n
       set email_attempts = n.email_attempts + 1,
           email_due_at = now() + interval '5 minutes'
      from due
     where n.id = due.id
    returning n.id, n.user_id, n.kind, n.data, n.occurred_at, n.read_at, n.email_attempts
  )
  select c.id, c.kind::text, c.data, c.occurred_at, c.read_at, c.email_attempts,
         u.email, u.role::text,
         coalesce(p.email_applications, true),
         coalesce(p.email_campaigns, true),
         coalesce(p.email_messages, false),
         case u.role
           when 'business' then bp.contact_name
           when 'influencer' then ip.display_name
         end,
         coalesce(p.email_hypes, true)
    from claimed c
    join public.users u on u.id = c.user_id
    left join public.notification_preferences p on p.user_id = c.user_id
    left join public.business_profiles bp on bp.user_id = c.user_id
    left join public.influencer_profiles ip on ip.user_id = c.user_id
   order by c.occurred_at;
$$;

revoke all on function public.claim_due_emails(integer) from public, anon, authenticated;
grant execute on function public.claim_due_emails(integer) to service_role;
