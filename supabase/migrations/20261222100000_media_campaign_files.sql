-- Campaign banners and brief videos (design docs/superpowers/specs/2026-12-22-media-uploads-design.md).
--
-- campaign_files already holds a campaign's PDF and images. This adds two kinds:
--   banner  one 16:9 JPEG per campaign (processed on the server, like images)
--   video   one MP4/MOV of up to 20 MB per campaign; like a PDF it is
--           registered 'uploading' under incoming/ while the server checks it
-- and two columns the retention job uses:
--   removed_at          the day the stored video was deleted (the row stays, so
--                       pages can say "Video removed after 90 days")
--   expiry_notified_at  the day its owner was warned
--
-- Invariants kept from the attachments migration: only the server registers or
-- finishes uploads; only the campaign's business changes a draft's attachments;
-- nothing here is public; viewing is decided in campaign_attachments() alone.
-- Nothing touches money, status or review clocks.

alter table public.campaign_files drop constraint campaign_files_kind_check;
alter table public.campaign_files add constraint campaign_files_kind_check
  check (kind in ('pdf', 'image', 'banner', 'video'));

-- A video may take up to 20 MB (20 * 1024 * 1024); everything else stays at 5 MB.
alter table public.campaign_files drop constraint campaign_files_bytes_check;
alter table public.campaign_files add constraint campaign_files_bytes_check
  check (bytes between 1 and 20971520 and (kind = 'video' or bytes <= 5242880));

alter table public.campaign_files drop constraint campaign_files_path_check;
alter table public.campaign_files add constraint campaign_files_path_check
  check (path ~ '^(incoming/)?[0-9a-f-]{36}\.(pdf|jpg|mp4)$');

-- A PDF or a video can still be uploading; images and banners arrive checked.
alter table public.campaign_files drop constraint campaign_files_uploading_pdf_only;
alter table public.campaign_files add constraint campaign_files_uploading_large_only
  check (kind in ('pdf', 'video') or state = 'ready');

alter table public.campaign_files
  add column removed_at timestamptz,
  add column expiry_notified_at timestamptz;

-- A removed video keeps its row but no longer has an object behind it.
alter table public.campaign_files add constraint campaign_files_removed_video_only
  check (removed_at is null or kind = 'video');

-- One banner and one brief video per campaign.
create unique index campaign_files_one_banner on public.campaign_files (campaign_id)
  where kind = 'banner' and campaign_id is not null;
create unique index campaign_files_one_video on public.campaign_files (campaign_id)
  where kind = 'video' and campaign_id is not null;

-- For the server ---------------------------------------------------------------------------------------------

-- Same as finish_campaign_pdf, for a video that passed the size and file checks.
create function public.finish_campaign_video(file_id uuid, owner uuid, path text, bytes integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.campaign_files f
     set state = 'ready', path = finish_campaign_video.path, bytes = finish_campaign_video.bytes
   where f.id = file_id and f.owner_id = owner and f.kind = 'video' and f.state = 'uploading';
  if not found then
    raise exception 'file_not_found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.finish_campaign_video(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.finish_campaign_video(uuid, uuid, text, integer) to service_role;

-- For the business -------------------------------------------------------------------------------------------

-- As before, with banners and videos counted: at most 1 PDF, 3 images, 1 banner
-- and 1 video. Everything else is the original function, unchanged.
create or replace function public.set_campaign_attachments(campaign uuid, links jsonb, files uuid[])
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
  banners integer;
  videos integer;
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

  -- Every file must be the caller's, ready, still stored, and loose or already
  -- on this campaign; a file listed twice is found once and so refused. The
  -- rows are locked so another call can't attach the same file at the same time.
  select count(*) filter (where s.kind = 'pdf'), count(*) filter (where s.kind = 'image'),
         count(*) filter (where s.kind = 'banner'), count(*) filter (where s.kind = 'video'), count(*)
    into pdfs, images, banners, videos, found_files
    from (
      select f.kind from public.campaign_files f
       where f.id = any(wanted) and f.owner_id = me and f.state = 'ready' and f.removed_at is null
         and (f.campaign_id is null or f.campaign_id = campaign)
         for update
    ) s;
  if found_files <> cardinality(wanted) then
    raise exception 'file_not_available' using errcode = 'P0001';
  end if;
  if pdfs > 1 or images > 3 or banners > 1 or videos > 1 then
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

-- For everyone who may see a campaign ----------------------------------------------------------------------------

-- As before, plus: a removed video is listed with `removed_at` and no path (its
-- object is gone), and each file carries its `kind` (banner and video included).
create or replace function public.campaign_attachments(campaign uuid)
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
      select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind,
                                          'path', case when f.removed_at is null then f.path end,
                                          'name', f.name, 'bytes', f.bytes, 'pages', f.pages,
                                          'position', f.position, 'removed_at', f.removed_at)
                       order by f.position nulls first, f.id)
        from public.campaign_files f where f.campaign_id = campaign and f.state = 'ready'
    ), '[]'::jsonb)
  );
end;
$$;

-- Admin removal ---------------------------------------------------------------------------------------------------

-- The existing function, with labels for the two new kinds (a banner and a
-- video have no name or position, so the old wording would have been null and
-- the moderation record refused). Everything else is unchanged.
create or replace function public.remove_campaign_attachment(what text, attachment uuid, reason text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := public.current_user_id();
  clean_reason text := btrim(reason);
  removed_campaign uuid;
  removed_path text;
  removed_kind text;
  removed_name text;
  removed_position smallint;
  campaign_owner uuid;
  campaign_title text;
  what_went text;
  label text;
  described text;
begin
  if admin_id is null or public.current_user_role() is distinct from 'admin' then
    raise exception 'only admins remove attachments' using errcode = '42501';
  end if;
  if what is null or what not in ('file', 'link') then
    raise exception 'remove a file or a link' using errcode = '22023';
  end if;
  if clean_reason is null or char_length(clean_reason) not between 2 and 200 then
    raise exception 'give a reason of 2 to 200 characters' using errcode = '22023';
  end if;

  if what = 'file' then
    delete from public.campaign_files f
     where f.id = attachment and f.campaign_id is not null
    returning f.campaign_id, case when f.removed_at is null then f.path end, f.kind, f.name, f.position
      into removed_campaign, removed_path, removed_kind, removed_name, removed_position;
    what_went := removed_kind;
    if removed_kind = 'pdf' then
      label := removed_name;
      described := 'PDF “' || removed_name || '”';
    elsif removed_kind = 'banner' then
      label := 'Banner';
      described := label;
    elsif removed_kind = 'video' then
      label := 'Video';
      described := label;
    else
      -- Images have no name; the position is what the business saw.
      label := 'Image ' || removed_position;
      described := label;
    end if;
  else
    delete from public.campaign_links l
     where l.id = attachment
    returning l.campaign_id, l.url, coalesce(l.label, l.url)
      into removed_campaign, removed_name, label;
    what_went := 'link';
    described := 'Link ' || removed_name;
  end if;
  if removed_campaign is null then
    raise exception 'no such attachment, or it is already gone' using errcode = 'P0002';
  end if;

  select c.business_id, c.title into campaign_owner, campaign_title
    from public.campaigns c where c.id = removed_campaign;

  insert into public.moderation_events (user_id, kind, actor_id, reason, detail)
  values (
    campaign_owner, 'campaign_attachment_removed', admin_id, clean_reason,
    described || ' on “' || campaign_title || '” (' || removed_campaign || ')'
  );
  perform public.notify(campaign_owner, 'campaign_attachment_removed',
    jsonb_build_object('campaign_id', removed_campaign, 'campaign_title', campaign_title,
                       'what', what_went, 'label', label, 'note', clean_reason));
  return removed_path;
end;
$$;
