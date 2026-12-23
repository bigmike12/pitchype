-- A business can have a logo (docs/superpowers/specs/2026-12-22-media-uploads-design.md).
-- The picture is stored privately under logos/<random id>.webp (the same area
-- as campaign attachments), so the path says nothing about who owns it, and
-- people see it through short signed links for paths this migration's reader
-- returned. Only the server writes the column; a business can't point it at
-- another file.

alter table public.business_profiles
  add column logo_path text,
  add constraint business_profiles_logo_path_check
    check (logo_path is null or logo_path ~ '^logos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$');

-- Sets (or, with null, removes) a business's logo and returns the path it
-- replaced, so the caller can delete that object. Service role only.
create function public.set_business_logo(owner uuid, path text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  old_path text;
begin
  select b.logo_path into old_path
    from public.business_profiles b
   where b.user_id = owner
     for update;
  if not found then
    raise exception 'no such business' using errcode = 'P0002';
  end if;
  update public.business_profiles b set logo_path = set_business_logo.path where b.user_id = owner;
  return old_path;
end;
$$;

-- The logo paths of these businesses, for the people who can already see a
-- business by name: the business itself, admins and signed-in creators. Anyone
-- else gets no rows.
create function public.business_logo_paths(owners uuid[])
returns table (owner_id uuid, path text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.user_id, b.logo_path
    from public.business_profiles b
   where b.user_id = any (owners)
     and b.logo_path is not null
     and (
       public.current_user_role() in ('admin', 'influencer')
       or b.user_id = public.current_user_id()
     )
$$;

-- A campaign's business logo path, for the server to sign after get_campaign()
-- has authorised the page (the same pattern as campaign_destination_state()).
-- Service role only: the campaign's visibility rules are not repeated here.
create function public.campaign_business_logo_path(campaign uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select b.logo_path
    from public.campaigns k
    join public.business_profiles b on b.user_id = k.business_id
   where k.id = campaign
$$;

revoke all on function public.set_business_logo(uuid, text) from public, anon, authenticated;
revoke all on function public.business_logo_paths(uuid[]) from public, anon, authenticated;
grant execute on function public.set_business_logo(uuid, text) to service_role;
grant execute on function public.business_logo_paths(uuid[]) to authenticated;
revoke all on function public.campaign_business_logo_path(uuid) from public, anon, authenticated;
grant execute on function public.campaign_business_logo_path(uuid) to service_role;
