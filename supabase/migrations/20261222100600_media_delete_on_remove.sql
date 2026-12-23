-- Media uploads: a file removed in the app is removed from storage too.
--
-- 1. set_campaign_attachments() used to detach a file the business took off a
--    draft and leave it for the daily sweep (more than a day later). It now
--    deletes the row and returns the stored paths, so the action deletes the
--    objects at once. Only files that were on this campaign are touched; loose
--    uploads (never attached) still go to the sweep.
-- 2. delete_draft_campaign() deletes a draft that never went live the way the
--    old direct delete did, and returns the paths of its files so they can be
--    deleted from storage too (before, they waited for the sweep).
--
-- Replacing set_campaign_attachments() changes its return type, so it is
-- dropped and created again with the same checks and grants.

drop function public.set_campaign_attachments(uuid, jsonb, uuid[]);

create function public.set_campaign_attachments(campaign uuid, links jsonb, files uuid[])
returns text[]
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
  removed text[];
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

  -- A file the business took off the draft is deleted now (its path goes back
  -- so the caller can delete the stored object), not left loose for the sweep.
  with gone as (
    delete from public.campaign_files f
     where f.campaign_id = campaign and f.id <> all (wanted)
    returning f.path
  )
  select coalesce(array_agg(g.path), '{}') into removed from gone g;

  update public.campaign_files f set campaign_id = campaign, position = r.pos
    from (
      select cf.id,
             case when cf.kind = 'image'
                  then (row_number() over (partition by cf.kind order by u.ord))::smallint end as pos
        from unnest(wanted) with ordinality as u(id, ord)
        join public.campaign_files cf on cf.id = u.id
    ) r
   where f.id = r.id;
  return removed;
end;
$$;

revoke all on function public.set_campaign_attachments(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.set_campaign_attachments(uuid, jsonb, uuid[]) to authenticated;

-- Same rule as the "Businesses delete drafts that never went live" policy:
-- the owner's own draft with no published_at. Null means "not deletable by you".
create function public.delete_draft_campaign(campaign uuid)
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := public.current_user_id();
  k public.campaigns;
  removed text[];
begin
  select * into k from public.campaigns c where c.id = campaign for update;
  if k.id is null or me is null or k.business_id is distinct from me
     or k.status <> 'draft' or k.published_at is not null then
    return null;
  end if;

  with gone as (
    delete from public.campaign_files f where f.campaign_id = campaign returning f.path
  )
  select coalesce(array_agg(g.path), '{}') into removed from gone g;

  delete from public.campaigns c where c.id = campaign;
  return removed;
end;
$$;

revoke all on function public.delete_draft_campaign(uuid) from public, anon;
grant execute on function public.delete_draft_campaign(uuid) to authenticated;
