-- Hype fees (Creator Hub design §6.2, docs/superpowers/specs/2026-12-02-creator-hub-design.md).
--
-- The seed values are the column defaults; src/lib/fee-config.test.ts reads
-- them from this file and checks they equal src/lib/fees.ts. Each hypes row
-- will freeze the fee_config id it used, so later changes rewrite nothing.

alter table public.fee_config
  add column hype_fee_bps integer not null default 500,
  add column hype_min_kobo bigint not null default 50000,
  add column hype_max_kobo bigint not null default 50000000,
  add column hype_hold_days integer not null default 7,
  add column hype_early_release_bps integer not null default 300,
  add constraint fee_config_hype_check check (
    hype_fee_bps between 0 and 10000
    and hype_early_release_bps between 0 and 10000
    and hype_min_kobo > 0
    and hype_max_kobo >= hype_min_kobo
    and hype_hold_days between 0 and 30
  );

-- What Paystack takes (VAT included) on a card payment of `charged` kobo,
-- from fee_config.paystack_rate. Mirrors paystackCharge() in src/lib/fees.ts:
-- integer maths in 1/10,000 kobo, rounded once at the end.
create function public.paystack_charge(charged bigint, rate jsonb)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select round(
    least(
      charged * (rate ->> 'rate_bps')::bigint
        + case when charged < (rate ->> 'flat_waived_under_kobo')::bigint then 0
               else (rate ->> 'flat_kobo')::bigint end * 10000,
      (rate ->> 'cap_kobo')::bigint * 10000
    )::numeric * (10000 + (rate ->> 'vat_bps')::bigint) / 100000000
  )::bigint
$$;

-- The processing charge added for the fan: the smallest whole-naira S with
-- paystack_charge(A + S) <= S. Mirrors hypeCharge(). Refuses an amount that
-- isn't whole naira within the config's limits (hype_amount_invalid).
create function public.hype_charge(amount bigint, cfg public.fee_config)
returns bigint
language plpgsql
immutable
set search_path = ''
as $$
declare
  charge bigint;
begin
  if amount is null or amount % 100 <> 0
     or amount < cfg.hype_min_kobo or amount > cfg.hype_max_kobo then
    raise exception 'hype_amount_invalid' using errcode = '22023';
  end if;
  charge := ceil(public.paystack_charge(amount, cfg.paystack_rate) / 100.0)::bigint * 100;
  while public.paystack_charge(amount + charge, cfg.paystack_rate) > charge loop
    charge := charge + 100;
  end loop;
  return charge;
end;
$$;

-- Every amount of one Hype: the charge S, Pitchype's fee F (no minimum), the
-- creator's credit N = A − F and what the fan pays G = A + S. Mirrors
-- hypeAmounts().
create function public.hype_amounts(
  amount bigint,
  cfg public.fee_config,
  out charge_kobo bigint,
  out fee_kobo bigint,
  out net_kobo bigint,
  out total_kobo bigint
)
language plpgsql
immutable
set search_path = ''
as $$
begin
  charge_kobo := public.hype_charge(amount, cfg);
  fee_kobo := round(amount * cfg.hype_fee_bps / 10000.0)::bigint;
  net_kobo := amount - fee_kobo;
  total_kobo := amount + charge_kobo;
end;
$$;

revoke all on function public.paystack_charge(bigint, jsonb) from public;
revoke all on function public.hype_charge(bigint, public.fee_config) from public;
revoke all on function public.hype_amounts(bigint, public.fee_config) from public;
grant execute on function public.paystack_charge(bigint, jsonb) to service_role;
grant execute on function public.hype_charge(bigint, public.fee_config) to service_role;
grant execute on function public.hype_amounts(bigint, public.fee_config) to service_role;
