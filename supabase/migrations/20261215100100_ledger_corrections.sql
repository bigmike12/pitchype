-- Money corrections: two typed, fixed-shape ledger groups an admin can post
-- (CLAUDE.md §6, "correct mistakes with a reversing entry"; docs/TODO.md,
-- "Before real money"; design docs/superpowers/specs/2026-12-15-money-corrections-design.md).
--
--   payout_reversed          Paystack reversed a transfer after it was marked paid.
--                            The creator's wallet gets the whole gross debit back;
--                            cash comes back at Paystack; any part of the gross that
--                            Paystack did not return (its transfer fee) is Pitchype's
--                            cost, booked to paystack_fees.
--   business_wallet_paid_out An admin sent a business's wallet balance to its bank by
--                            hand (open item 9, CLAUDE.md §12). The wallet goes down
--                            by the amount and Paystack cash goes down with it.
--
-- Invariants this migration protects:
--   1. Every correction is one balanced ledger group (post_ledger_group refuses
--      anything else) and one append-only ledger_corrections row naming who, why,
--      how much and the outside reference. Nothing here updates or deletes either.
--   2. A paid payout is reversed at most once; an outside reference is used at
--      most once per kind, so a double click or a repeated request is refused,
--      never posted twice.
--   3. A wallet never goes below zero: the business payout is checked against the
--      balance under the business's users-row lock, the same lock every other
--      money function takes first (the business's users row, then the payout).
--   4. Only an admin posts a correction, with a reason of 10 to 500 characters and
--      an outside reference of 3 to 100. Suspension and strikes are irrelevant:
--      these move what is already owed.
--   5. The amounts are the payout's own: a reversal never credits more than the
--      payout debited and never returns more cash than was sent; no function here
--      touches a hire, escrow, a payment or a Hype.
-- Lock order: the person's users row, then the payout.

create table public.ledger_corrections (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  -- The creator (reversal) or the business (paid out).
  user_id uuid not null references public.users (id) on delete restrict,
  payout_id uuid references public.payouts (id) on delete restrict,
  -- What the person's wallet moved by, always positive.
  amount_kobo bigint not null,
  -- What moved at Paystack: for a reversal, what came back (at most amount);
  -- for a paid-out wallet, the amount sent.
  cash_kobo bigint not null,
  -- The transfer or bank reference outside our ledger (Paystack dashboard, bank).
  reference text not null,
  reason text not null,
  group_id uuid not null,
  created_by uuid not null references public.users (id) on delete restrict,
  created_at timestamptz not null default now(),

  constraint ledger_corrections_kind_check check (kind in ('payout_reversed', 'business_wallet_paid_out')),
  constraint ledger_corrections_amounts_check check (amount_kobo > 0 and cash_kobo > 0 and cash_kobo <= amount_kobo),
  constraint ledger_corrections_payout_check check ((kind = 'payout_reversed') = (payout_id is not null)),
  constraint ledger_corrections_reference_check check (
    reference = btrim(reference) and char_length(reference) between 3 and 100
  ),
  constraint ledger_corrections_reason_check check (
    reason = btrim(reason) and char_length(reason) between 10 and 500
  )
);

-- A payout can be reversed once; an outside reference can back one correction.
create unique index ledger_corrections_one_reversal_idx
  on public.ledger_corrections (payout_id) where kind = 'payout_reversed';
create unique index ledger_corrections_reference_idx
  on public.ledger_corrections (kind, lower(reference));
create index ledger_corrections_created_idx on public.ledger_corrections (created_at desc);

create trigger ledger_corrections_append_only
  before update or delete on public.ledger_corrections
  for each row execute function public.reject_change('corrections_append_only');
create trigger ledger_corrections_no_truncate
  before truncate on public.ledger_corrections
  for each statement execute function public.reject_change('corrections_append_only');

alter table public.ledger_corrections enable row level security;
revoke all on table public.ledger_corrections from anon, authenticated, service_role;
grant select on table public.ledger_corrections to authenticated;
create policy "Corrections: admins"
  on public.ledger_corrections for select to authenticated
  using ((select public.current_user_role()) = 'admin');

-- Reversing a paid payout ------------------------------------------------------------------------

create function public.reverse_paid_payout(payout uuid, returned_kobo bigint, reference text, reason text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  clean_reason text := btrim(reason);
  clean_reference text := btrim(reference);
  creator uuid;
  p public.payouts;
  kept bigint;
  grp uuid;
  correction uuid;
begin
  if me is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if clean_reason is null or char_length(clean_reason) not between 10 and 500 then
    raise exception 'correction_reason_invalid' using errcode = 'P0001';
  end if;
  if clean_reference is null or char_length(clean_reference) not between 3 and 100 then
    raise exception 'correction_reference_invalid' using errcode = 'P0001';
  end if;

  select x.user_id into creator from public.payouts x where x.id = payout;
  if creator is null then
    raise exception 'no_such_payout' using errcode = 'P0001';
  end if;
  perform 1 from public.users u where u.id = creator for no key update;
  select * into p from public.payouts x where x.id = payout for update;

  if p.status <> 'paid' then
    raise exception 'payout_not_paid' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ledger_corrections c where c.payout_id = p.id and c.kind = 'payout_reversed') then
    raise exception 'payout_already_reversed' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ledger_corrections c
              where c.kind = 'payout_reversed' and lower(c.reference) = lower(clean_reference)) then
    raise exception 'correction_reference_used' using errcode = 'P0001';
  end if;
  -- Paystack returns the amount it sent, and may or may not return its own
  -- transfer fee: so between the net and the gross, nothing outside that.
  if returned_kobo is null or returned_kobo < p.amount_kobo - p.transfer_fee_kobo or returned_kobo > p.amount_kobo then
    raise exception 'correction_amount_invalid' using errcode = 'P0001';
  end if;
  kept := p.amount_kobo - returned_kobo;

  grp := public.post_ledger_group('correction', me, clean_reason, null, null, p.id, p.reference, p.fee_config_id,
    jsonb_build_array(
      jsonb_build_object('account', 'paystack', 'amount', returned_kobo),
      jsonb_build_object('account', 'creator_wallet', 'owner', p.user_id, 'amount', -p.amount_kobo)
    ) || case when kept > 0
              then jsonb_build_array(jsonb_build_object('account', 'paystack_fees', 'amount', kept))
              else '[]'::jsonb end);

  insert into public.ledger_corrections (kind, user_id, payout_id, amount_kobo, cash_kobo, reference, reason,
                                         group_id, created_by)
  values ('payout_reversed', p.user_id, p.id, p.amount_kobo, returned_kobo, clean_reference, clean_reason, grp, me)
  returning id into correction;

  perform public.notify(p.user_id, 'payout_reversed',
    jsonb_build_object('payout_id', p.id, 'amount_kobo', p.amount_kobo));
  return correction;
end;
$$;

-- Paying a business's wallet out by hand -------------------------------------------------------

create function public.pay_out_business_wallet(business uuid, amount_kobo bigint, reference text, reason text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  clean_reason text := btrim(reason);
  clean_reference text := btrim(reference);
  grp uuid;
  correction uuid;
begin
  if me is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  if clean_reason is null or char_length(clean_reason) not between 10 and 500 then
    raise exception 'correction_reason_invalid' using errcode = 'P0001';
  end if;
  if clean_reference is null or char_length(clean_reference) not between 3 and 100 then
    raise exception 'correction_reference_invalid' using errcode = 'P0001';
  end if;
  if amount_kobo is null or amount_kobo <= 0 then
    raise exception 'correction_amount_invalid' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.users u where u.id = business and u.role = 'business') then
    raise exception 'no_such_business' using errcode = 'P0001';
  end if;

  perform 1 from public.users u where u.id = business for no key update;
  if exists (select 1 from public.ledger_corrections c
              where c.kind = 'business_wallet_paid_out' and lower(c.reference) = lower(clean_reference)) then
    raise exception 'correction_reference_used' using errcode = 'P0001';
  end if;
  if amount_kobo > public.wallet_balance(business, 'business_wallet') then
    raise exception 'correction_not_enough_balance' using errcode = 'P0001';
  end if;

  grp := public.post_ledger_group('correction', me, clean_reason, null, null, null, clean_reference, null,
    jsonb_build_array(
      jsonb_build_object('account', 'business_wallet', 'owner', business, 'amount', amount_kobo),
      jsonb_build_object('account', 'paystack', 'amount', -amount_kobo)
    ));

  insert into public.ledger_corrections (kind, user_id, amount_kobo, cash_kobo, reference, reason, group_id, created_by)
  values ('business_wallet_paid_out', business, amount_kobo, amount_kobo, clean_reference, clean_reason, grp, me)
  returning id into correction;

  perform public.notify(business, 'wallet_paid_out', jsonb_build_object('amount_kobo', amount_kobo));
  return correction;
end;
$$;

-- What the admin page reads ----------------------------------------------------------------------

-- Newest first, with the person's name and, for a reversal, the payout.
create function public.admin_ledger_corrections(page_limit integer, page_offset integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id, 'kind', r.kind, 'userId', r.user_id, 'name', public.display_name_of(r.user_id),
             'payoutId', r.payout_id, 'amountKobo', r.amount_kobo, 'cashKobo', r.cash_kobo,
             'reference', r.reference, 'reason', r.reason, 'createdBy', public.display_name_of(r.created_by),
             'createdAt', r.created_at) order by r.created_at desc, r.id)
      from (select * from public.ledger_corrections c
             order by c.created_at desc, c.id
             limit least(greatest(page_limit, 1), 100) offset greatest(page_offset, 0)) r
  ), '[]'::jsonb);
end;
$$;

-- Businesses with something in their wallet, largest first.
create function public.admin_business_wallets()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', w.id, 'name', public.display_name_of(w.id),
                                        'balanceKobo', w.balance) order by w.balance desc, w.id)
      from (select u.id, public.wallet_balance(u.id, 'business_wallet') as balance
              from public.users u where u.role = 'business') w
     where w.balance > 0
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.reverse_paid_payout(uuid, bigint, text, text) from public, anon;
revoke all on function public.pay_out_business_wallet(uuid, bigint, text, text) from public, anon;
revoke all on function public.admin_ledger_corrections(integer, integer) from public, anon;
revoke all on function public.admin_business_wallets() from public, anon;
grant execute on function public.reverse_paid_payout(uuid, bigint, text, text) to authenticated;
grant execute on function public.pay_out_business_wallet(uuid, bigint, text, text) to authenticated;
grant execute on function public.admin_ledger_corrections(integer, integer) to authenticated;
grant execute on function public.admin_business_wallets() to authenticated;
