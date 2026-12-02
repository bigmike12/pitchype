-- Handles (Creator Hub design §5, docs/superpowers/specs/2026-12-02-creator-hub-design.md).
--
-- A creator's handle is influencer_profiles.slug: their address on the hub
-- domain (pitchype.me/<handle>) and on the marketplace (/creators/<handle>).
-- New creators pick it at sign-up. There is no users row until their first
-- sign-in, so the server reserves the handle against their email for 7 days
-- and the profile takes it when onboarding creates the row.
--
-- Existing creators get one free change. Every old slug is kept forever in
-- slug_redirects, so old links keep working and nobody else can take it.

-- The words nobody can take. src/lib/handles.ts holds the same list and a
-- test (src/lib/handles.test.ts) keeps the two equal.
create function public.handle_is_reserved(h text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select h = any ($reserved_handles${about,account,admin,api,app,apple-icon,applications,auth,billing,blog,
   business,businesses,campaigns,careers,checkout,claim,contact,creator,
   creators,dashboard,docs,explore,faq,favicon,feedback,for-business,
   for-creators,forgot-password,help,home,how-escrow-works,hub,hype,hypes,
   icon,inbox,jobs,l,legal,link-expired,login,logout,manifest,me,my-page,
   not-found,notifications,official,onboarding,opengraph-image,payments,
   payouts,pitchype,press,pricing,privacy,profile,r,reset-password,robots,
   security,settings,signin,signup,sitemap,status,support,team,terms,
   twitter-image,wallet,www}$reserved_handles$::text[])
$$;

-- Tables -------------------------------------------------------------------------

create table public.handle_reservations (
  handle text primary key,
  -- Lowercase; matched against users.email when the profile is created.
  email text not null,
  expires_at timestamptz not null
);

create index handle_reservations_email on public.handle_reservations (email);

create table public.slug_redirects (
  old_slug text primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.handle_reservations enable row level security;
alter table public.slug_redirects enable row level security;
-- Only the functions below read or write these.
revoke all on table public.handle_reservations from anon, authenticated;
revoke all on table public.slug_redirects from anon, authenticated;

alter table public.influencer_profiles
  -- Existing creators get one free change (set true for them below); a
  -- creator who picked their handle at sign-up has none.
  add column handle_change_available boolean not null default false,
  add column handle_change_used_at timestamptz;

update public.influencer_profiles set handle_change_available = true;

-- Availability -------------------------------------------------------------------

-- In use: a live slug, an old slug, or someone's unexpired reservation.
create function public.handle_in_use(h text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.influencer_profiles p where p.slug = h)
      or exists (select 1 from public.slug_redirects r where r.old_slug = h)
      or exists (select 1 from public.handle_reservations hr
                  where hr.handle = h and hr.expires_at > now())
$$;

-- What the sign-up form and the editor show while someone types. Reserved
-- is checked first, like checkHandleShape(), so "me" reads as reserved.
create function public.handle_availability(h text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.handle_is_reserved(h) then 'reserved'
    when h is null
      or char_length(h) not between 3 and 30
      or h !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then 'invalid'
    when public.handle_in_use(h) then 'taken'
    else 'available'
  end
$$;

-- The server reserves a handle for an email at sign-up. Answers 'reserved',
-- or why not ('invalid', 'reserved' for a reserved word, 'taken'). One
-- statement decides, so two sign-ups racing for one handle can't both win.
create function public.reserve_handle(h text, for_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  availability text := public.handle_availability(h);
  owner_email text := lower(btrim(for_email));
  won text;
begin
  -- The same person trying again is not blocked by their own reservation.
  if availability = 'taken' and exists (
       select 1 from public.handle_reservations
        where handle = h and email = owner_email and expires_at > now()
     ) then
    availability := 'available';
  end if;
  if availability <> 'available' then
    return availability;
  end if;

  -- One reservation per email: a second pick replaces the first.
  delete from public.handle_reservations where email = owner_email and handle <> h;

  insert into public.handle_reservations (handle, email, expires_at)
  values (h, owner_email, now() + interval '7 days')
  on conflict (handle) do update
     set email = excluded.email, expires_at = excluded.expires_at
   where public.handle_reservations.expires_at <= now()
      or public.handle_reservations.email = excluded.email
  returning handle into won;

  if won is null
     or exists (select 1 from public.influencer_profiles p where p.slug = h)
     or exists (select 1 from public.slug_redirects r where r.old_slug = h) then
    return 'taken';
  end if;
  return 'reserved';
end;
$$;

-- The profile takes its reservation ---------------------------------------------

-- Before onboarding's insert: the reservation for this person's email becomes
-- the slug. If the handle was taken in the meantime the slug stays null and
-- the editor asks for one (set_first_handle). Fires before
-- influencer_profiles_before_write (trigger names sort that way).
create function public.influencer_profiles_take_handle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  reserved text;
begin
  if new.slug is not null then
    return new;
  end if;

  delete from public.handle_reservations hr
   using public.users u
   where u.id = new.user_id
     and hr.email = lower(u.email)
     and hr.expires_at > now()
  returning hr.handle into reserved;

  if reserved is not null
     and not exists (select 1 from public.influencer_profiles p where p.slug = reserved)
     and not exists (select 1 from public.slug_redirects r where r.old_slug = reserved) then
    new.slug := reserved;
  end if;
  return new;
end;
$$;

create trigger influencer_profiles_a_take_handle
  before insert on public.influencer_profiles
  for each row execute function public.influencer_profiles_take_handle();

-- The fallback for a profile published without a handle (accounts from before
-- handles that never published) now also skips reserved words, old slugs and
-- live reservations. Otherwise as in 20261109133549.
create or replace function public.influencer_profiles_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  candidate text;
begin
  if exists (
       select 1 from unnest(new.niches) as chosen (slug)
       where chosen.slug not in (select n.slug from public.niches n)
     )
     or cardinality(new.niches) <> (select count(distinct n) from unnest(new.niches) as n)
  then
    raise exception 'niches must be distinct entries from public.niches'
      using errcode = '23514';
  end if;

  if new.published and new.slug is null then
    -- "Adébáyọ̀ Eats!" -> "adebayo-eats": strip accents, then anything else.
    base := btrim(
      regexp_replace(
        regexp_replace(normalize(lower(new.display_name), NFD), '[̀-ͯ]', '', 'g'),
        '[^a-z0-9]+', '-', 'g'
      ),
      '-'
    );
    if char_length(base) < 2 then
      base := 'creator';
    end if;
    candidate := base;
    while public.handle_is_reserved(candidate) or public.handle_in_use(candidate) loop
      candidate := base || '-' || substr(md5(gen_random_uuid()::text), 1, 4);
    end loop;
    new.slug := candidate;
  end if;

  return new;
end;
$$;

-- Changing a handle ----------------------------------------------------------------

-- An existing creator's one free change. Answers 'changed', 'not_available'
-- (the change is used, or this isn't a creator), or the availability problem.
create function public.change_handle_once(new_handle text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  profile public.influencer_profiles;
  availability text;
begin
  select * into profile from public.influencer_profiles
   where user_id = me for update;
  if not found or not profile.handle_change_available then
    return 'not_available';
  end if;

  availability := public.handle_availability(new_handle);
  if availability <> 'available' then
    return availability;
  end if;

  if profile.slug is not null then
    insert into public.slug_redirects (old_slug, user_id) values (profile.slug, me);
  end if;
  update public.influencer_profiles
     set slug = new_handle,
         handle_change_available = false,
         handle_change_used_at = now()
   where user_id = me;
  return 'changed';
exception when unique_violation then
  return 'taken';
end;
$$;

-- A creator with no handle yet picks one (the reservation was lost, or the
-- account is older than handles and never published). Answers 'set',
-- 'not_available' (they already have one), or the availability problem.
create function public.set_first_handle(new_handle text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  current_slug text;
  availability text;
begin
  select slug into current_slug from public.influencer_profiles
   where user_id = me for update;
  if not found or current_slug is not null then
    return 'not_available';
  end if;

  availability := public.handle_availability(new_handle);
  if availability <> 'available' then
    return availability;
  end if;

  update public.influencer_profiles set slug = new_handle where user_id = me;
  return 'set';
exception when unique_violation then
  return 'taken';
end;
$$;

-- Grants ---------------------------------------------------------------------------

revoke all on function public.handle_is_reserved(text) from public;
revoke all on function public.handle_in_use(text) from public, anon, authenticated;
revoke all on function public.handle_availability(text) from public;
revoke all on function public.reserve_handle(text, text) from public, anon, authenticated;
revoke all on function public.influencer_profiles_take_handle() from public, anon, authenticated;
revoke all on function public.change_handle_once(text) from public, anon;
revoke all on function public.set_first_handle(text) from public, anon;

grant execute on function public.handle_is_reserved(text) to anon, authenticated, service_role;
grant execute on function public.handle_availability(text) to anon, authenticated, service_role;
grant execute on function public.reserve_handle(text, text) to service_role;
grant execute on function public.change_handle_once(text) to authenticated;
grant execute on function public.set_first_handle(text) to authenticated;
