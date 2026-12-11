-- Connected social accounts (design:
-- docs/superpowers/specs/2026-12-11-social-connect-design.md §5.2).
--
-- Invariants this migration protects:
--   1. Only the server ever reads the sealed tokens. anon and authenticated
--      have no access to the table; a creator reads their own status through
--      own_social_connections(), which returns no token column.
--   2. A connection is made only for the creator's own verified handle, by
--      write_audience_check()'s rule.
--   3. One account per creator and platform, and one creator per account.
--   4. The server changes a connection only through the functions below; the
--      one column it writes directly is last_read_at. Only saving creates a
--      row, so a refresh that finishes after a disconnect stores nothing.
--   5. Lock order: the creator's influencer_platforms row, then the
--      social_connections row. The users row is never locked: that can
--      deadlock with notification inserts.

-- Connections -------------------------------------------------------------------

create table public.social_connections (
  user_id uuid not null references public.influencer_profiles (user_id) on delete cascade,
  platform public.social_platform not null,
  -- The platform's own id for the account.
  external_id text not null,
  handle text not null,
  -- What the creator actually granted, which may be less than we asked for.
  scopes text[] not null default '{}',
  status text not null default 'connected',
  -- Sealed by the app (src/lib/social-crypto.ts); never plain tokens.
  access_token_enc text not null,
  refresh_token_enc text not null,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz not null,
  connected_at timestamptz not null default now(),
  last_read_at timestamptz,
  -- A short code of ours. The shape keeps a provider's message, which could
  -- carry a token, out of a column the creator can read.
  last_error text,
  updated_at timestamptz not null default now(),

  primary key (user_id, platform),
  constraint social_connections_account_key
    unique (platform, external_id),
  -- Other platforms get their own designs.
  constraint social_connections_platform_check
    check (platform = 'tiktok'),
  constraint social_connections_status_check
    check (status in ('connected', 'needs_reconnect')),
  constraint social_connections_last_error_check
    check (last_error ~ '^[a-z0-9_]{1,64}$')
);

create trigger social_connections_set_updated_at
  before update on public.social_connections
  for each row execute function public.set_updated_at();

-- No policies: default deny.
alter table public.social_connections enable row level security;
revoke all on table public.social_connections from anon, authenticated, service_role;
grant select, update (last_read_at) on table public.social_connections to service_role;

-- The creator's own status (invariant 1) ----------------------------------------

create function public.own_social_connections()
returns table (
  platform public.social_platform,
  handle text,
  scopes text[],
  status text,
  connected_at timestamptz,
  last_read_at timestamptz,
  last_error text
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.platform, c.handle, c.scopes, c.status, c.connected_at, c.last_read_at, c.last_error
    from public.social_connections c
   where c.user_id = public.current_user_id()
   order by c.platform
$$;

-- Connecting --------------------------------------------------------------------

create function public.save_social_connection(
  creator uuid,
  on_platform public.social_platform,
  account_id text,
  account_handle text,
  granted_scopes text[],
  access_enc text,
  refresh_enc text,
  access_expires timestamptz,
  refresh_expires timestamptz
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  platform_handle text;
begin
  select pl.handle into platform_handle
    from public.influencer_platforms pl
   where pl.user_id = creator and pl.platform = on_platform
     for update;

  if platform_handle is null
     or lower(account_handle) is distinct from lower(platform_handle)
     or not exists (
       select 1 from public.verification_requests v
        where v.user_id = creator
          and v.platform = on_platform
          and v.handle = platform_handle
          and v.status = 'verified'
     )
  then
    raise exception 'handle_not_verified' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.social_connections c
     where c.platform = on_platform
       and c.external_id = account_id
       and c.user_id <> creator
  ) then
    raise exception 'account_connected_elsewhere' using errcode = 'P0001';
  end if;

  -- Two creators saving the same account at once both pass the check above (they
  -- lock different rows); the unique key stops the second one here.
  begin
    insert into public.social_connections
      (user_id, platform, external_id, handle, scopes,
       access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at)
    values
      (creator, on_platform, account_id, platform_handle, coalesce(granted_scopes, '{}'),
       access_enc, refresh_enc, access_expires, refresh_expires)
    on conflict (user_id, platform) do update
      set external_id = excluded.external_id,
          handle = excluded.handle,
          scopes = excluded.scopes,
          status = 'connected',
          access_token_enc = excluded.access_token_enc,
          refresh_token_enc = excluded.refresh_token_enc,
          access_expires_at = excluded.access_expires_at,
          refresh_expires_at = excluded.refresh_expires_at,
          connected_at = now(),
          last_error = null;
  exception when unique_violation then
    raise exception 'account_connected_elsewhere' using errcode = 'P0001';
  end;
end;
$$;

-- Disconnecting -----------------------------------------------------------------

create function public.delete_social_connection(
  creator uuid,
  on_platform public.social_platform
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- The platform may have been taken off the profile; the delete still happens.
  perform 1 from public.influencer_platforms pl
    where pl.user_id = creator and pl.platform = on_platform
      for update;

  delete from public.social_connections c
   where c.user_id = creator and c.platform = on_platform;
end;
$$;

-- Storing a refreshed pair ------------------------------------------------------

create function public.update_social_tokens(
  creator uuid,
  on_platform public.social_platform,
  access_enc text,
  refresh_enc text,
  access_expires timestamptz,
  refresh_expires timestamptz
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform 1 from public.influencer_platforms pl
    where pl.user_id = creator and pl.platform = on_platform
      for update;

  -- A refresh that worked proves the connection works.
  update public.social_connections c
     set access_token_enc = access_enc,
         refresh_token_enc = refresh_enc,
         access_expires_at = access_expires,
         refresh_expires_at = refresh_expires,
         status = 'connected',
         last_error = null
   where c.user_id = creator and c.platform = on_platform;

  if not found then
    raise exception 'no_connection' using errcode = 'P0001';
  end if;
end;
$$;

-- A connection TikTok no longer honours -----------------------------------------
-- Telling the creator comes with the notification kind, in a later migration.

create function public.mark_social_needs_reconnect(
  creator uuid,
  on_platform public.social_platform,
  reason text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.social_connections c
     set status = 'needs_reconnect', last_error = reason
   where c.user_id = creator and c.platform = on_platform;
end;
$$;

-- Function grants ---------------------------------------------------------------

revoke all on function public.own_social_connections()
  from public, anon, authenticated, service_role;
revoke all on function public.save_social_connection(
  uuid, public.social_platform, text, text, text[], text, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public.delete_social_connection(uuid, public.social_platform)
  from public, anon, authenticated, service_role;
revoke all on function public.update_social_tokens(
  uuid, public.social_platform, text, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public.mark_social_needs_reconnect(uuid, public.social_platform, text)
  from public, anon, authenticated, service_role;

grant execute on function public.own_social_connections() to authenticated;
grant execute on function public.save_social_connection(
  uuid, public.social_platform, text, text, text[], text, text, timestamptz, timestamptz)
  to service_role;
grant execute on function public.delete_social_connection(uuid, public.social_platform)
  to service_role;
grant execute on function public.update_social_tokens(
  uuid, public.social_platform, text, text, timestamptz, timestamptz)
  to service_role;
grant execute on function public.mark_social_needs_reconnect(uuid, public.social_platform, text)
  to service_role;
