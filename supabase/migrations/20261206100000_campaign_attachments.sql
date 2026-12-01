-- Campaign attachments: up to 5 links, one PDF and up to 3 images a business
-- adds to a draft campaign, shown to creators who can see the campaign.
-- Design: docs/superpowers/specs/2026-12-01-campaign-attachments-design.md §4.7, §5; CLAUDE.md §7.
--
-- Invariants this migration protects:
--   1. Only the server registers uploads (service role, after it has checked and
--      processed the bytes). A business has at most 20 unattached uploads, so
--      abandoned uploads can't pile up.
--   2. Attachments change only through set_campaign_attachments(), only by the
--      owning business, only while the campaign is a draft, and only with that
--      business's own ready files that are loose or already on this campaign.
--      The campaign row is locked first, so two calls can't interleave.
--   3. Limits are enforced here, not only in the app: 5 links (https, 500
--      characters, labels 60), 1 PDF, 3 images.
--   4. Nobody writes the tables directly, the server included: every change goes
--      through the functions below.
--   5. Who can see a campaign's attachments is one rule, campaign_attachments():
--      the owner, admins, an influencer while the campaign is listed (the rule
--      get_campaign() uses) and any creator with a hire on it. Storage paths are
--      handed out only through it.
--
-- Why two calls and not a change to save_campaign_draft(): that function (and
-- get_campaign, campaign_card, campaign_problems, campaigns_before_write) is
-- being redefined by other open work, and attachments are saved on their own
-- after the draft. Storage paths are opaque (a file id, never a user id).
--
-- Errors raised (P0001 are refusals the app shows, see src/lib/refusals.ts):
--   P0001 campaign_locked       not the caller's campaign, or not a draft
--   P0001 file_not_available    a file that is not the caller's, not ready, on another campaign, or listed twice
--   P0001 too_many_attachments  more than 1 PDF, 3 images or 5 links
--   P0001 link_invalid          a URL that is not https or too long, a label over 60 characters
--   P0001 too_many_uploads      20 unattached uploads already
--   P0002 file_not_found        finish_campaign_pdf found no upload in progress

-- Tables -------------------------------------------------------------------------------------------------

-- A file's campaign is cleared (not deleted) if the campaign goes: the sweep
-- below then removes the object from storage. restrict on the owner, as for
-- proof_files.
create table public.campaign_files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users (id) on delete restrict,
  campaign_id uuid references public.campaigns (id) on delete set null,
  kind text not null check (kind in ('pdf', 'image')),
  -- A PDF is registered as uploading while its bytes are checked; images are
  -- processed before they are registered and so arrive ready.
  state text not null check (state in ('uploading', 'ready')),
  path text not null unique,
  bytes integer check (bytes between 1 and 5242880),
  pages integer check (pages >= 1),
  name text check (name = btrim(name) and char_length(name) between 1 and 120),
  position smallint check (position between 1 and 3),
  created_at timestamptz not null default now(),

  -- Paths are opaque: a file id and an extension, nothing else, and only a PDF
  -- can still be uploading (images arrive checked and ready).
  constraint campaign_files_path_check check (path ~ '^(incoming/)?[0-9a-f-]{36}\.(pdf|jpg)$'),
  constraint campaign_files_uploading_pdf_only check (kind = 'pdf' or state = 'ready'),
  constraint campaign_files_size_check check (state = 'uploading' or bytes is not null),
  constraint campaign_files_pdf_only_name check (kind = 'pdf' or name is null),
  constraint campaign_files_image_only_position check (kind = 'image' or position is null)
);

create index campaign_files_campaign_idx on public.campaign_files (campaign_id);
create index campaign_files_owner_idx on public.campaign_files (owner_id);

create table public.campaign_links (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  position smallint not null check (position between 1 and 5),
  url text not null check (url ~ '^https://\S+$' and char_length(url) <= 500),
  label text check (label = btrim(label) and char_length(label) between 1 and 60),

  constraint campaign_links_position_unique unique (campaign_id, position)
);

-- Private, written only by the server with the secret key (no storage.objects
-- policies, like profile-photos and work-proof), read through short-lived
-- signed URLs. Supabase-specific; see docs/PROVIDERS.md.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('campaign-files', 'campaign-files', false, 5242880, array['application/pdf', 'image/jpeg']);

-- For the server --------------------------------------------------------------------------------------------

-- The server calls this after the bytes are in storage (or, for a PDF, before
-- they are checked, as 'uploading' under an incoming/ path). The owner's row is
-- locked so two uploads at once can't both take the 20th place.
create function public.register_campaign_file(
  file_id uuid,
  owner uuid,
  kind text,
  state text,
  path text,
  bytes integer,
  pages integer,
  name text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform 1 from public.users u where u.id = owner for no key update;
  if (select count(*) from public.campaign_files f where f.owner_id = owner and f.campaign_id is null) >= 20 then
    raise exception 'too_many_uploads' using errcode = 'P0001';
  end if;

  insert into public.campaign_files (id, owner_id, kind, state, path, bytes, pages, name)
  values (file_id, owner, kind, state, path, bytes, pages, name);
end;
$$;

-- An uploading PDF has passed the checks: it becomes ready under its final path.
create function public.finish_campaign_pdf(file_id uuid, owner uuid, path text, bytes integer, pages integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.campaign_files f
     set state = 'ready', path = finish_campaign_pdf.path, bytes = finish_campaign_pdf.bytes,
         pages = finish_campaign_pdf.pages
   where f.id = file_id and f.owner_id = owner and f.kind = 'pdf' and f.state = 'uploading';
  if not found then
    raise exception 'file_not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- Removes an upload the server could not finish; returns its path so the
-- server can delete the object, or null if there was nothing to remove. Only a
-- row still 'uploading' goes: a file that is ready (a retry or a double click
-- finishing the same upload twice) is never discarded by a failed second try.
create function public.discard_campaign_upload(file_id uuid, owner uuid)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.campaign_files f
   where f.id = file_id and f.owner_id = owner and f.campaign_id is null and f.state = 'uploading'
  returning f.path
$$;

-- The daily sweep: loose files older than a day, including uploads that never
-- finished. The server deletes the objects at the returned paths.
create function public.delete_orphan_campaign_files()
returns setof text
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.campaign_files f
   where f.campaign_id is null and f.created_at < now() - interval '1 day'
  returning f.path
$$;

-- For the business --------------------------------------------------------------------------------------------

-- Replaces everything on a draft: links is an array of {url, label} in order,
-- files the ids to keep, in order (images are numbered by their place).
-- Files that are no longer listed are detached, not deleted, so listing them
-- again undoes a mistaken save. The daily sweep goes by when a file was
-- uploaded, not when it was detached: a detached file uploaded more than a day
-- ago may be removed at the next run, so there is no guaranteed undo window.
create function public.set_campaign_attachments(campaign uuid, links jsonb, files uuid[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  k public.campaigns;
  wanted uuid[] := coalesce(files, '{}');
  wanted_links jsonb := coalesce(links, '[]'::jsonb);
  item jsonb;
  clean_url text;
  clean_label text;
  n integer := 0;
  found_files integer;
  pdfs integer;
  images integer;
begin
  select * into k from public.campaigns c where c.id = campaign for update;
  if k.id is null or me is null or k.business_id is distinct from me or k.status <> 'draft' then
    raise exception 'campaign_locked' using errcode = 'P0001';
  end if;

  if jsonb_typeof(wanted_links) <> 'array' then
    raise exception 'link_invalid' using errcode = 'P0001';
  end if;
  if jsonb_array_length(wanted_links) > 5 then
    raise exception 'too_many_attachments' using errcode = 'P0001';
  end if;

  -- Every file must be the caller's, ready, and loose or already on this
  -- campaign; a file listed twice is found once and so refused. The rows are
  -- locked so another call can't attach the same file at the same time.
  select count(*) filter (where s.kind = 'pdf'), count(*) filter (where s.kind = 'image'), count(*)
    into pdfs, images, found_files
    from (
      select f.kind from public.campaign_files f
       where f.id = any(wanted) and f.owner_id = me and f.state = 'ready'
         and (f.campaign_id is null or f.campaign_id = campaign)
         for update
    ) s;
  if found_files <> cardinality(wanted) then
    raise exception 'file_not_available' using errcode = 'P0001';
  end if;
  if pdfs > 1 or images > 3 then
    raise exception 'too_many_attachments' using errcode = 'P0001';
  end if;

  delete from public.campaign_links l where l.campaign_id = campaign;
  for item in select * from jsonb_array_elements(wanted_links) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item -> 'url') is distinct from 'string'
       or jsonb_typeof(coalesce(item -> 'label', 'null'::jsonb)) not in ('string', 'null') then
      raise exception 'link_invalid' using errcode = 'P0001';
    end if;
    clean_url := btrim(item ->> 'url');
    clean_label := nullif(btrim(item ->> 'label'), '');
    if clean_url !~ '^https://\S+$' or char_length(clean_url) > 500 or char_length(clean_label) > 60 then
      raise exception 'link_invalid' using errcode = 'P0001';
    end if;
    n := n + 1;
    insert into public.campaign_links (campaign_id, position, url, label) values (campaign, n, clean_url, clean_label);
  end loop;

  update public.campaign_files f set campaign_id = null, position = null
   where f.campaign_id = campaign and f.id <> all (wanted);

  update public.campaign_files f set campaign_id = campaign, position = r.pos
    from (
      select cf.id,
             case when cf.kind = 'image'
                  then (row_number() over (partition by cf.kind order by u.ord))::smallint end as pos
        from unnest(wanted) with ordinality as u(id, ord)
        join public.campaign_files cf on cf.id = u.id
    ) r
   where f.id = r.id;
end;
$$;

-- For everyone who may see a campaign ---------------------------------------------------------------------------

-- The one place that decides who sees the attachments, and the only source of
-- storage paths for the app. The influencer rule is get_campaign()'s; a hired
-- creator keeps access after the campaign closes, so they can still read the brief.
create function public.campaign_attachments(campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  viewer_role public.user_role := public.current_user_role();
  k public.campaigns;
begin
  select * into k from public.campaigns c where c.id = campaign;
  if k.id is null or me is null or not (
       viewer_role = 'admin'
       or k.business_id = me
       or (viewer_role = 'influencer' and k.status = 'open' and k.applications_close_on >= public.lagos_today())
       or exists (select 1 from public.engagements g where g.campaign_id = campaign and g.creator_id = me)
     )
  then
    return null;
  end if;

  return jsonb_build_object(
    'links', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'position', l.position, 'url', l.url, 'label', l.label)
                       order by l.position)
        from public.campaign_links l where l.campaign_id = campaign
    ), '[]'::jsonb),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'path', f.path, 'name', f.name,
                                          'bytes', f.bytes, 'pages', f.pages, 'position', f.position)
                       order by f.position nulls first, f.id)
        from public.campaign_files f where f.campaign_id = campaign and f.state = 'ready'
    ), '[]'::jsonb)
  );
end;
$$;

-- Function grants -----------------------------------------------------------------------------------------------

revoke all on function public.register_campaign_file(uuid, uuid, text, text, text, integer, integer, text)
  from public, anon, authenticated;
revoke all on function public.finish_campaign_pdf(uuid, uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.discard_campaign_upload(uuid, uuid) from public, anon, authenticated;
revoke all on function public.delete_orphan_campaign_files() from public, anon, authenticated;
revoke all on function public.set_campaign_attachments(uuid, jsonb, uuid[]) from public, anon;
revoke all on function public.campaign_attachments(uuid) from public, anon;

grant execute on function public.register_campaign_file(uuid, uuid, text, text, text, integer, integer, text) to service_role;
grant execute on function public.finish_campaign_pdf(uuid, uuid, text, integer, integer) to service_role;
grant execute on function public.discard_campaign_upload(uuid, uuid) to service_role;
grant execute on function public.delete_orphan_campaign_files() to service_role;
grant execute on function public.set_campaign_attachments(uuid, jsonb, uuid[]) to authenticated;
grant execute on function public.campaign_attachments(uuid) to authenticated;

-- Table grants and row level security -----------------------------------------------------------------------------

alter table public.campaign_files enable row level security;
alter table public.campaign_links enable row level security;

-- No direct writes for any role, the server included (as for proof_files).
revoke all on table public.campaign_files from anon, authenticated, service_role;
revoke all on table public.campaign_links from anon, authenticated, service_role;
grant select on table public.campaign_files to authenticated, service_role;
grant select on table public.campaign_links to authenticated, service_role;

-- Creators read through campaign_attachments(), not the tables.
create policy "Campaign files: the owner, the campaign's business, admins"
  on public.campaign_files for select to authenticated
  using (
    owner_id = (select public.current_user_id())
    or exists (
      select 1 from public.campaigns k
       where k.id = campaign_id and k.business_id = (select public.current_user_id())
    )
    or (select public.current_user_role()) = 'admin'
  );

create policy "Campaign links: the campaign's business, admins"
  on public.campaign_links for select to authenticated
  using (
    exists (
      select 1 from public.campaigns k
       where k.id = campaign_id and k.business_id = (select public.current_user_id())
    )
    or (select public.current_user_role()) = 'admin'
  );
