-- A creator's rate card: fixed prices for the things they offer, shown on their
-- Hub and public profile (design §5.1 in
-- docs/superpowers/specs/2026-12-03-rate-card-design.md). A line is a price, not
-- a promise: nothing here moves money; requests are the next migration.
--
-- At most one line per platform and kind, so a card holds at most 7 lines
-- (Instagram 3, TikTok 1, YouTube 2, X 1); position 1 to 12 is the spec's
-- guard on top of that.

create table public.rate_card_lines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.influencer_profiles (user_id) on delete cascade,
  platform public.social_platform not null,
  kind public.deliverable_kind not null,
  price_kobo bigint not null,
  turnaround_days smallint not null default 7,
  note text,
  position smallint not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- ₦5,000 to ₦1,000,000, whole naira.
  constraint rate_card_lines_price_check
    check (price_kobo between 500000 and 100000000 and price_kobo % 100 = 0),
  constraint rate_card_lines_turnaround_check check (turnaround_days between 1 and 30),
  constraint rate_card_lines_note_check
    check (note is null or (note = btrim(note) and char_length(note) between 1 and 120)),
  constraint rate_card_lines_position_check check (position between 1 and 12),
  constraint rate_card_lines_kind_check check (public.deliverable_kind_allowed(platform, kind)),
  constraint rate_card_lines_one_per_kind unique (user_id, platform, kind),
  -- Deferrable so two lines can swap places inside one statement or transaction.
  constraint rate_card_lines_position_unique unique (user_id, position) deferrable
);

create trigger rate_card_lines_set_updated_at
  before update on public.rate_card_lines
  for each row execute function public.set_updated_at();

-- A line may only be for an account on the creator's own profile.
create function public.rate_card_lines_check_platform()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.influencer_platforms pl
     where pl.user_id = new.user_id and pl.platform = new.platform
  ) then
    raise exception 'a rate card line must be for a platform on the profile'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger rate_card_lines_check_platform
  before insert or update of user_id, platform on public.rate_card_lines
  for each row execute function public.rate_card_lines_check_platform();

-- The marketplace's "starting at" follows the cheapest active line, so the
-- directory and the card never disagree. With no active line the last value
-- stays: the creator may have typed one before they had a card.
create function public.rate_card_sync_starting_rate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid := coalesce(new.user_id, old.user_id);
  cheapest bigint;
begin
  select min(l.price_kobo) into cheapest
    from public.rate_card_lines l
   where l.user_id = owner_id and l.active;
  if cheapest is not null then
    update public.influencer_profiles
       set starting_rate_kobo = cheapest
     where user_id = owner_id and starting_rate_kobo is distinct from cheapest;
  end if;
  return null;
end;
$$;

create trigger rate_card_lines_sync_starting_rate
  after insert or update or delete on public.rate_card_lines
  for each row execute function public.rate_card_sync_starting_rate();

alter table public.rate_card_lines enable row level security;
revoke all on table public.rate_card_lines from anon, authenticated;
grant select, insert, update, delete on table public.rate_card_lines to authenticated;

create policy "Creators see their own rate card lines"
  on public.rate_card_lines for select to authenticated
  using (user_id = (select public.current_user_id()));
create policy "Creators add their own rate card lines"
  on public.rate_card_lines for insert to authenticated
  with check (user_id = (select public.current_user_id()));
create policy "Creators change their own rate card lines"
  on public.rate_card_lines for update to authenticated
  using (user_id = (select public.current_user_id()))
  with check (user_id = (select public.current_user_id()));
create policy "Creators delete their own rate card lines"
  on public.rate_card_lines for delete to authenticated
  using (user_id = (select public.current_user_id()));

-- The public read ------------------------------------------------------------------------------

-- The active lines of a listed creator, in order, as JSON. Anything else
-- (unknown handle, unpublished, hidden, suspended, no active line) is the same
-- empty array, so the card never hints that a handle exists.
create function public.public_rate_card(h text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'id', l.id,
               'platform', l.platform,
               'kind', l.kind,
               'priceKobo', l.price_kobo,
               'turnaroundDays', l.turnaround_days,
               'note', l.note)
             order by l.position),
           '[]'::jsonb)
    from public.rate_card_lines l
    join public.listed_creators c on c.user_id = l.user_id
   where c.slug = h
     and l.active
$$;

revoke all on function public.rate_card_lines_check_platform() from public, anon, authenticated;
revoke all on function public.rate_card_sync_starting_rate() from public, anon, authenticated;
revoke all on function public.public_rate_card(text) from public;
grant execute on function public.public_rate_card(text) to anon, authenticated, service_role;
