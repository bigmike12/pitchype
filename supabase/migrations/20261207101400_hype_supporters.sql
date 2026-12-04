-- Supporters on the Hub, hiding a Hype from them, and the creator's wallet
-- summary with Hypes (Creator Hub design §6.8,
-- docs/superpowers/specs/2026-12-02-creator-hub-design.md).
--
-- Supporters are public: a name and a message, never an amount or an email.
-- Only named, paid Hypes that weren't reversed or hidden by the creator show,
-- and only while the Hub is visible with the supporters section on.

-- Supporters --------------------------------------------------------------------------------------

-- The latest 20 supporters of a visible Hub, newest first. Empty for a Hub
-- that isn't visible, hasn't added the section, or a handle that never
-- existed (the same answer, as with hub_page()).
create function public.hub_supporters(h text)
returns table (supporter_name text, message text, paid_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.supporter_name, x.message, x.paid_at
    from public.influencer_profiles p
    join public.hypes x on x.creator_id = p.user_id
   where p.slug = lower(h)
     and public.hub_visible(p)
     and 'supporters' = any (p.hub_sections)
     and not x.anonymous
     and not x.hidden_from_supporters
     and x.status in ('held', 'cleared', 'released_early')
   order by x.paid_at desc, x.id
   limit 20
$$;

-- The signed-in creator hides one of their own Hypes from the supporters
-- list, or shows it again. Anyone else's Hype is refused the same way as one
-- that doesn't exist.
create function public.set_hype_hidden(hype uuid, hidden boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
begin
  if me is null or hidden is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.hypes x set hidden_from_supporters = hidden
   where x.id = hype and x.creator_id = me;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end;
$$;

-- The signed-in creator's totals for their Hypes page: the paid Hypes they
-- keep (held, cleared or released early), so the page can show one page of
-- rows and still give true totals.
create function public.my_hype_totals()
returns table (hypes integer, amount_kobo bigint, net_kobo bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer, coalesce(sum(x.amount_kobo), 0)::bigint, coalesce(sum(x.net_kobo), 0)::bigint
    from public.hypes x
   where x.creator_id = public.current_user_id()
     and x.status in ('held', 'cleared', 'released_early')
$$;

-- The wallet summary ------------------------------------------------------------------------------

-- As in 20261114100300_creator_wallet_summary, plus Hypes. The parts still add
-- up: earned − fee − payouts + hypes + other = wallet_balance(creator_wallet).
-- "Hypes" is every Hype movement on the wallet (cleared, released early,
-- taken back by a reversal, paid towards debt), so "other" is corrections
-- only, as before. Held money and debt are their own balances, beside the
-- wallet, and next_clear_at is when the next held, undisputed Hype clears.
drop function public.creator_wallet_summary(uuid);

create function public.creator_wallet_summary(person uuid)
returns table (earned_kobo bigint, fee_kobo bigint, payouts_kobo bigint, hypes_kobo bigint, other_kobo bigint,
               held_kobo bigint, debt_kobo bigint, next_clear_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with credits as (
    select e.released_kobo, -l.amount_kobo as credit_kobo
      from public.ledger_entries l
      join public.engagements e on e.id = l.engagement_id
     where l.owner_user_id = person
       and l.account = 'creator_wallet'
       and l.event_type = 'hire_settled'
  ), moves as (
    select coalesce(sum(l.amount_kobo) filter (
             where l.event_type in ('payout_requested', 'payout_rejected', 'payout_failed')), 0) as payouts,
           coalesce(sum(-l.amount_kobo) filter (
             where l.event_type in ('hype_cleared', 'hype_released_early', 'hype_reversed', 'hype_debt_paid')), 0)
             as hypes,
           coalesce(sum(-l.amount_kobo) filter (
             where l.event_type not in ('hire_settled', 'payout_requested', 'payout_rejected', 'payout_failed',
                                        'hype_cleared', 'hype_released_early', 'hype_reversed', 'hype_debt_paid')), 0)
             as other
      from public.ledger_entries l
     where l.owner_user_id = person and l.account = 'creator_wallet'
  )
  select coalesce((select sum(released_kobo) from credits), 0)::bigint,
         (coalesce((select sum(released_kobo) from credits), 0)
          - coalesce((select sum(credit_kobo) from credits), 0))::bigint,
         (select payouts from moves)::bigint,
         (select hypes from moves)::bigint,
         (select other from moves)::bigint,
         public.wallet_balance(person, 'creator_wallet_held'),
         public.wallet_balance(person, 'creator_debt'),
         (select min(x.clears_at) from public.hypes x
           where x.creator_id = person and x.status = 'held' and x.disputed_at is null);
$$;

-- Grants -------------------------------------------------------------------------------------------

revoke all on function public.hub_supporters(text) from public;
revoke all on function public.set_hype_hidden(uuid, boolean) from public, anon;
revoke all on function public.my_hype_totals() from public, anon;
revoke all on function public.creator_wallet_summary(uuid) from public, anon, authenticated;

grant execute on function public.hub_supporters(text) to anon, authenticated, service_role;
grant execute on function public.set_hype_hidden(uuid, boolean) to authenticated;
grant execute on function public.my_hype_totals() to authenticated;
grant execute on function public.creator_wallet_summary(uuid) to service_role;
