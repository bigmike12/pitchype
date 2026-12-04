-- Ledger accounts for Hypes (Creator Hub design §6.8,
-- docs/superpowers/specs/2026-12-02-creator-hub-design.md).
--
-- creator_wallet_held: Hype money a creator is owed but can't withdraw yet
--   (a liability, stored negative like creator_wallet).
-- creator_debt: what a creator owes Pitchype after a lost chargeback (an
--   asset, stored positive like paystack).
-- Both belong to a creator. Rows can name the Hype they're about (hype_id;
-- the foreign key arrives with the hypes table in the next migration).

alter table public.ledger_entries
  drop constraint ledger_entries_account_check,
  add constraint ledger_entries_account_check check (
    account in ('paystack', 'business_wallet', 'escrow', 'creator_wallet',
                'platform_revenue', 'paystack_fees', 'payout_in_flight',
                'creator_wallet_held', 'creator_debt')
  ),
  drop constraint ledger_entries_wallet_owner_check,
  add constraint ledger_entries_wallet_owner_check check (
    account not in ('business_wallet', 'creator_wallet', 'creator_wallet_held', 'creator_debt')
    or owner_user_id is not null
  ),
  drop constraint ledger_entries_event_type_check,
  add constraint ledger_entries_event_type_check check (
    event_type in ('payment_received', 'hire_funded', 'hire_settled', 'payout_requested',
                   'payout_rejected', 'payout_paid', 'payout_failed', 'paystack_fee', 'correction',
                   'hype_received', 'hype_cleared', 'hype_released_early', 'hype_reversed',
                   'hype_debt_paid')
  ),
  add column hype_id uuid;

create index ledger_entries_hype_idx on public.ledger_entries (hype_id) where hype_id is not null;

-- post_ledger_group gains a trailing hype argument. Dropped and recreated so
-- the existing nine-argument calls resolve to the new function through the
-- default. Otherwise as in 20261113100100; still granted to no app role
-- (20261113100600).
drop function public.post_ledger_group(text, uuid, text, uuid, uuid, uuid, text, uuid, jsonb);

create function public.post_ledger_group(
  event_type text,
  actor uuid,
  reason text,
  engagement uuid,
  payment uuid,
  payout uuid,
  reference text,
  config uuid,
  lines jsonb,
  hype uuid default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  new_group uuid := gen_random_uuid();
  total numeric;
begin
  if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) = 0 then
    raise exception 'ledger_empty' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from jsonb_array_elements(lines) l
     where jsonb_typeof(l) is distinct from 'object'
        or jsonb_typeof(l -> 'amount') is distinct from 'number'
  ) then
    raise exception 'ledger_bad_line' using errcode = 'P0001';
  end if;

  select sum((l ->> 'amount')::bigint) into total from jsonb_array_elements(lines) l;
  if total is distinct from 0 then
    raise exception 'ledger_unbalanced' using errcode = 'P0001';
  end if;

  insert into public.ledger_entries (group_id, event_type, account, owner_user_id, engagement_id,
                                     payment_id, payout_id, paystack_reference, amount_kobo,
                                     actor_user_id, reason, fee_config_id, hype_id)
  select new_group,
         post_ledger_group.event_type,
         l ->> 'account',
         (l ->> 'owner')::uuid,
         post_ledger_group.engagement,
         post_ledger_group.payment,
         post_ledger_group.payout,
         post_ledger_group.reference,
         (l ->> 'amount')::bigint,
         post_ledger_group.actor,
         post_ledger_group.reason,
         coalesce(post_ledger_group.config, (public.current_fee_config()).id),
         post_ledger_group.hype
    from jsonb_array_elements(lines) l;

  return new_group;
end;
$$;

revoke all on function public.post_ledger_group(text, uuid, text, uuid, uuid, uuid, text, uuid, jsonb, uuid)
  from public, anon, authenticated, service_role;

-- What the platform owes this person in a wallet (liabilities are stored
-- negative, so minus the signed sum), or, for creator_debt, what they owe
-- the platform (stored positive, so the sum itself).
create or replace function public.wallet_balance(person uuid, kind text)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if kind is null
     or kind not in ('business_wallet', 'creator_wallet', 'creator_wallet_held', 'creator_debt') then
    raise exception 'invalid_wallet_kind' using errcode = 'P0001';
  end if;

  return coalesce((
    select case when kind = 'creator_debt' then sum(e.amount_kobo) else -sum(e.amount_kobo) end
      from public.ledger_entries e
     where e.owner_user_id = person and e.account = kind
  ), 0)::bigint;
end;
$$;

-- The signed sum per account, every account present, for reconciliation.
create or replace function public.ledger_totals()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_object_agg(a.account, coalesce(t.total, 0))
    from unnest(array['paystack', 'business_wallet', 'escrow', 'creator_wallet',
                      'platform_revenue', 'paystack_fees', 'payout_in_flight',
                      'creator_wallet_held', 'creator_debt']) as a (account)
    left join (
      select e.account, sum(e.amount_kobo) as total
        from public.ledger_entries e
       group by e.account
    ) t on t.account = a.account
$$;

-- Expected cash = −(escrow + business_wallet + creator_wallet +
-- creator_wallet_held + payout_in_flight + platform_revenue) − paystack_fees
-- − creator_debt, with the stored signs. Otherwise as in 20261113100500.
create or replace function public.reconciliation_figures(totals jsonb, paystack_balance_kobo bigint)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  owed_and_earned bigint := coalesce((totals ->> 'escrow')::bigint, 0)
                          + coalesce((totals ->> 'business_wallet')::bigint, 0)
                          + coalesce((totals ->> 'creator_wallet')::bigint, 0)
                          + coalesce((totals ->> 'creator_wallet_held')::bigint, 0)
                          + coalesce((totals ->> 'payout_in_flight')::bigint, 0)
                          + coalesce((totals ->> 'platform_revenue')::bigint, 0);
  other_assets bigint := coalesce((totals ->> 'paystack_fees')::bigint, 0)
                       + coalesce((totals ->> 'creator_debt')::bigint, 0);
  expected bigint := -owed_and_earned - other_assets;
  ledger_sum bigint := owed_and_earned + other_assets + coalesce((totals ->> 'paystack')::bigint, 0);
  difference bigint := paystack_balance_kobo - expected;
  notes text[] := '{}';
begin
  if ledger_sum <> 0 then
    notes := notes || format('Ledger accounts sum to %s kobo, not 0.', ledger_sum);
  end if;
  if difference <> 0 then
    notes := notes || format('Paystack balance differs from expected cash by %s kobo.', difference);
  end if;

  return jsonb_build_object(
    'expected_cash_kobo', expected,
    'difference_kobo', difference,
    'ledger_balanced', ledger_sum = 0,
    'note', case when cardinality(notes) > 0 then array_to_string(notes, ' ') end
  );
end;
$$;

-- People read their own held money and debt like their wallet rows.
drop policy "Ledger: own wallet rows, escrow of own hires, admins" on public.ledger_entries;
create policy "Ledger: own wallet rows, escrow of own hires, admins"
  on public.ledger_entries for select to authenticated
  using (
    (account in ('business_wallet', 'creator_wallet', 'creator_wallet_held', 'creator_debt')
      and owner_user_id = (select public.current_user_id()))
    or (account = 'escrow'
      and exists (
        select 1 from public.engagements g
         where g.id = engagement_id
           and (select public.current_user_id()) in (g.business_id, g.creator_id)
      ))
    or (select public.current_user_role()) = 'admin'
  );
