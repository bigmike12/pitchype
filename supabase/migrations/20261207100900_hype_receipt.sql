-- A fan's Hype receipt (Creator Hub design §6.3), sent once after payment.
--
-- The server claims the receipt before sending: the first claim marks
-- receipt_sent_at and answers what the email needs; every later claim (the
-- webhook and the return page both confirm a Hype) answers null. If sending
-- then fails the receipt is not retried: the fan already saw the thank-you
-- page, and the email is a courtesy, not the record (the ledger is).
create function public.claim_hype_receipt(hype_reference text)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  with claimed as (
    update public.hypes h
       set receipt_sent_at = now()
     where h.reference = hype_reference
       and h.receipt_sent_at is null
       and h.status in ('held', 'cleared', 'released_early')
    returning h.*
  )
  select jsonb_build_object(
           'email', c.email,
           'creatorName', p.display_name,
           'handle', p.slug,
           'supporterName', c.supporter_name,
           'amountKobo', c.amount_kobo,
           'chargeKobo', c.charge_kobo,
           'totalKobo', c.total_kobo,
           'reference', c.reference,
           'paidAt', c.paid_at
         )
    from claimed c
    join public.influencer_profiles p on p.user_id = c.creator_id
$$;

-- For the fan's return page: whose page the Hype was for, by reference.
create function public.hype_creator(hype_reference text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('displayName', p.display_name, 'handle', p.slug)
    from public.hypes h
    join public.influencer_profiles p on p.user_id = h.creator_id
   where h.reference = hype_reference
$$;

revoke all on function public.claim_hype_receipt(text) from public, anon, authenticated;
revoke all on function public.hype_creator(text) from public, anon, authenticated;
grant execute on function public.claim_hype_receipt(text) to service_role;
grant execute on function public.hype_creator(text) to service_role;
