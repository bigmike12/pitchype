-- Hypes: fans' tips on the Creator Hub (design §6.2–6.4,
-- docs/superpowers/specs/2026-12-02-creator-hub-design.md).
--
-- A fan pays A + S by card into our Paystack balance (reference pit_hy_…).
-- The creator's credit N = A − F is held for fee_config.hype_hold_days in
-- creator_wallet_held; F + S is Pitchype's. The amounts are frozen on the row
-- at start, from the latest fee_config, and never recomputed.
--
-- States: started → held → cleared; held → released_early;
-- held | cleared | released_early → reversed; started → abandoned (unpaid
-- after 24 hours); needs_review (paid a different amount or currency).
--
-- Lock order, as in the other money functions: the creator's users row, then
-- the Hype.

create type public.hype_status as enum
  ('started', 'held', 'cleared', 'released_early', 'reversed', 'abandoned', 'needs_review');

create table public.hypes (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.users (id) on delete restrict,
  reference text not null unique,
  amount_kobo bigint not null,
  charge_kobo bigint not null,
  fee_kobo bigint not null,
  net_kobo bigint not null,
  total_kobo bigint not null,
  fee_config_id uuid not null references public.fee_config (id) on delete restrict,
  -- Null when the fan chose to Hype anonymously.
  supporter_name text,
  anonymous boolean not null,
  message text,
  -- For the receipt only; never returned to the creator.
  email text not null,
  status public.hype_status not null default 'started',
  paid_at timestamptz,
  clears_at timestamptz,
  disputed_at timestamptz,
  reversed_at timestamptz,
  hidden_from_supporters boolean not null default false,
  receipt_sent_at timestamptz,
  created_at timestamptz not null default now(),

  constraint hypes_reference_check check (reference ~ '^pit_hy_[0-9a-f]{32}$'),
  constraint hypes_amounts_check check (
    amount_kobo > 0 and charge_kobo >= 0 and fee_kobo >= 0 and net_kobo > 0
    and net_kobo = amount_kobo - fee_kobo and total_kobo = amount_kobo + charge_kobo
  ),
  constraint hypes_name_check check (
    (anonymous and supporter_name is null)
    or (not anonymous and supporter_name = btrim(supporter_name)
        and char_length(supporter_name) between 1 and 60)
  ),
  constraint hypes_message_check check (message is null or char_length(message) between 1 and 280),
  constraint hypes_email_check check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  constraint hypes_paid_check check ((status in ('started', 'abandoned')) = (paid_at is null))
);

create index hypes_creator_status_idx on public.hypes (creator_id, status);
create index hypes_status_clears_idx on public.hypes (status, clears_at);

alter table public.ledger_entries
  add constraint ledger_entries_hype_fk
  foreign key (hype_id) references public.hypes (id) on delete restrict;

alter table public.hypes enable row level security;
-- Only the functions below read or write it.
revoke all on table public.hypes from anon, authenticated, service_role;

-- Starting ------------------------------------------------------------------------------------

-- The server starts a Hype for a fan (no account) before opening Paystack's
-- checkout. Refusals:
--   P0001 hype_unavailable  not a creator, Hub not showing, or Hype off
--   22023 hype_amount       not whole naira within fee_config's limits
--   22023 hype_name         over 60 characters, or empty unless anonymous
--   22023 hype_message      over 280 characters
--   22023 hype_email        not 3–254 characters
create function public.start_hype(
  creator uuid,
  amount bigint,
  supporter_name text,
  anonymous boolean,
  message text,
  email text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  cfg public.fee_config := public.current_fee_config();
  name text := nullif(btrim(start_hype.supporter_name), '');
  note text := nullif(btrim(start_hype.message), '');
  address text := lower(btrim(start_hype.email));
  amounts record;
  new_id uuid;
  new_reference text := 'pit_hy_' || replace(gen_random_uuid()::text, '-', '');
begin
  if not exists (
    select 1 from public.influencer_profiles p
     where p.user_id = creator and p.hype_enabled and public.hub_visible(p)
  ) then
    raise exception 'hype_unavailable' using errcode = 'P0001';
  end if;
  if amount is null or amount % 100 <> 0
     or amount < cfg.hype_min_kobo or amount > cfg.hype_max_kobo then
    raise exception 'hype_amount' using errcode = '22023';
  end if;
  if coalesce(start_hype.anonymous, false) then
    name := null;
  elsif name is null or char_length(name) > 60 then
    raise exception 'hype_name' using errcode = '22023';
  end if;
  if note is not null and char_length(note) > 280 then
    raise exception 'hype_message' using errcode = '22023';
  end if;
  if address is null or char_length(address) not between 3 and 254 then
    raise exception 'hype_email' using errcode = '22023';
  end if;

  select * into amounts from public.hype_amounts(amount, cfg);

  insert into public.hypes (creator_id, reference, amount_kobo, charge_kobo, fee_kobo, net_kobo, total_kobo,
                            fee_config_id, supporter_name, anonymous, message, email)
  values (creator, new_reference, amount, amounts.charge_kobo, amounts.fee_kobo, amounts.net_kobo,
          amounts.total_kobo, cfg.id, name, coalesce(start_hype.anonymous, false), note, address)
  returning id into new_id;

  return jsonb_build_object(
    'id', new_id,
    'reference', new_reference,
    'amountKobo', amount,
    'chargeKobo', amounts.charge_kobo,
    'totalKobo', amounts.total_kobo
  );
end;
$$;

-- Recording the payment -----------------------------------------------------------------------

-- Called by the server after verifying the charge with Paystack (the return
-- page and the webhook both reach it). Stores the event key first, so a
-- repeat is a no-op. Answers:
--   held               paid exactly the total in naira: the creator's share is
--                      held, Pitchype's part and Paystack's charge are booked
--   duplicate          this event, or this Hype, was already recorded
--   needs_review       paid another amount or currency: nothing is posted
--   unknown_reference  no such Hype
-- A Hype still records if the creator turned Hype off or the Hub went private
-- after the fan started paying: the fan paid.
create function public.record_hype_payment(
  reference text,
  event_key text,
  paid_kobo bigint,
  currency text,
  paystack_fee_kobo bigint,
  paid_at timestamptz,
  payload jsonb
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  h public.hypes;
  hold_days integer;
begin
  insert into public.payment_events (event_key, payload)
  values (record_hype_payment.event_key, coalesce(record_hype_payment.payload, '{}'::jsonb))
  on conflict do nothing;
  if not found then
    return 'duplicate';
  end if;

  select * into h from public.hypes x where x.reference = record_hype_payment.reference;
  if h.id is null then
    return 'unknown_reference';
  end if;

  perform 1 from public.users u where u.id = h.creator_id for no key update;
  select * into h from public.hypes x where x.id = h.id for update;

  if h.status not in ('started', 'abandoned') then
    return 'duplicate';
  end if;
  if record_hype_payment.paid_at is null then
    raise exception 'invalid_paid_at' using errcode = '22023';
  end if;
  if record_hype_payment.paystack_fee_kobo is null or record_hype_payment.paystack_fee_kobo < 0
     or record_hype_payment.paystack_fee_kobo > coalesce(record_hype_payment.paid_kobo, 0) then
    raise exception 'invalid_paystack_fee' using errcode = '22023';
  end if;

  if record_hype_payment.currency is distinct from 'NGN'
     or record_hype_payment.paid_kobo is distinct from h.total_kobo then
    update public.hypes x
       set status = 'needs_review', paid_at = record_hype_payment.paid_at
     where x.id = h.id;
    raise warning 'hype % collected % % for a total of % kobo',
      h.reference, record_hype_payment.paid_kobo, record_hype_payment.currency, h.total_kobo;
    return 'needs_review';
  end if;

  select f.hype_hold_days into hold_days from public.fee_config f where f.id = h.fee_config_id;
  update public.hypes x
     set status = 'held',
         paid_at = record_hype_payment.paid_at,
         clears_at = record_hype_payment.paid_at + make_interval(days => hold_days)
   where x.id = h.id;

  perform public.post_ledger_group('hype_received', null, null, null, null, null, h.reference, h.fee_config_id,
    jsonb_build_array(
      jsonb_build_object('account', 'paystack', 'amount', h.total_kobo),
      jsonb_build_object('account', 'creator_wallet_held', 'owner', h.creator_id, 'amount', -h.net_kobo),
      jsonb_build_object('account', 'platform_revenue', 'amount', -(h.fee_kobo + h.charge_kobo))
    ),
    h.id);

  if record_hype_payment.paystack_fee_kobo > 0 then
    perform public.post_ledger_group('paystack_fee', null, null, null, null, null, h.reference, h.fee_config_id,
      jsonb_build_array(
        jsonb_build_object('account', 'paystack', 'amount', -record_hype_payment.paystack_fee_kobo),
        jsonb_build_object('account', 'paystack_fees', 'amount', record_hype_payment.paystack_fee_kobo)
      ),
      h.id);
  end if;
  return 'held';
end;
$$;

-- Hypes started over 24 hours ago and never paid. Run by the daily job. A
-- payment that arrives later still records (record_hype_payment accepts an
-- abandoned Hype).
create function public.abandon_stale_hypes()
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with stale as (
    update public.hypes h set status = 'abandoned'
     where h.status = 'started' and h.created_at < now() - interval '24 hours'
    returning 1
  )
  select count(*)::integer from stale
$$;

-- Reading -------------------------------------------------------------------------------------

-- The signed-in creator's own Hypes, newest first, without the fan's email.
create function public.my_hypes()
returns table (
  id uuid,
  reference text,
  amount_kobo bigint,
  charge_kobo bigint,
  fee_kobo bigint,
  net_kobo bigint,
  total_kobo bigint,
  supporter_name text,
  anonymous boolean,
  message text,
  status public.hype_status,
  paid_at timestamptz,
  clears_at timestamptz,
  disputed_at timestamptz,
  reversed_at timestamptz,
  hidden_from_supporters boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select h.id, h.reference, h.amount_kobo, h.charge_kobo, h.fee_kobo, h.net_kobo, h.total_kobo,
         h.supporter_name, h.anonymous, h.message, h.status, h.paid_at, h.clears_at, h.disputed_at,
         h.reversed_at, h.hidden_from_supporters, h.created_at
    from public.hypes h
   where h.creator_id = public.current_user_id()
   order by h.created_at desc
$$;

-- Grants -------------------------------------------------------------------------------------

revoke all on function public.start_hype(uuid, bigint, text, boolean, text, text) from public, anon, authenticated;
revoke all on function public.record_hype_payment(text, text, bigint, text, bigint, timestamptz, jsonb)
  from public, anon, authenticated;
revoke all on function public.abandon_stale_hypes() from public, anon, authenticated;
revoke all on function public.my_hypes() from public, anon;

grant execute on function public.start_hype(uuid, bigint, text, boolean, text, text) to service_role;
grant execute on function public.record_hype_payment(text, text, bigint, text, bigint, timestamptz, jsonb)
  to service_role;
grant execute on function public.abandon_stale_hypes() to service_role;
grant execute on function public.my_hypes() to authenticated;
