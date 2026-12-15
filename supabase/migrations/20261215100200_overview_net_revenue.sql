-- The admin overview's revenue is what we keep: our fees and card surcharges
-- less Paystack's charges on the same card payments. The figure was gross
-- (platform_revenue only), so it overstated what we kept by every card charge.
-- Only the key changes (revenue_kobo becomes net_revenue_kobo). Revenue is
-- stored negative in platform_revenue and Paystack's charges are stored
-- positive in paystack_fees, so the negated sum of both accounts is revenue
-- minus charges: the net kept.

create or replace function public.admin_platform_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'admin' then
    raise exception 'not_an_admin' using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'businesses', (select count(*) from public.users u where u.role = 'business'),
    'creators', (select count(*) from public.users u where u.role = 'influencer'),
    'campaigns_total', (select count(*) from public.campaigns c
                         where c.status <> 'draft' and c.source = 'campaign'),
    'campaigns_live', (select count(*) from public.campaigns c
                        where c.status in ('open', 'in_progress') and c.source = 'campaign'),
    'paid_in_kobo', (
      select coalesce(sum(l.amount_kobo), 0) from public.ledger_entries l
       where l.account = 'paystack'
         and l.event_type = 'payment_received'
         and l.amount_kobo > 0
    ),
    'paid_out_kobo', (
      select coalesce(sum(p.amount_kobo - p.transfer_fee_kobo), 0) from public.payouts p
       where p.status = 'paid'
    ),
    -- Our fees and card surcharges, less what Paystack charged on every card
    -- payment (hires and Hypes): the money we keep.
    'net_revenue_kobo', (
      select -coalesce(sum(l.amount_kobo), 0) from public.ledger_entries l
       where l.account in ('platform_revenue', 'paystack_fees')
    ),
    'as_of', now()
  );
end;
$$;
