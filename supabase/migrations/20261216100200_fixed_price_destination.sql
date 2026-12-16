-- A fixed-price campaign may give a destination URL: its creators get a tracked
-- link that counts visits (20261216100000_fixed_price_tracked_links.sql). The
-- link never sets a price, so cpc stays null and blocked channels stay per-click.
alter table public.campaigns drop constraint campaigns_fixed_terms_check;
alter table public.campaigns add constraint campaigns_fixed_terms_check check (
  payment_model <> 'fixed' or (cpc_kobo is null and blocked_channels = '{}')
);
