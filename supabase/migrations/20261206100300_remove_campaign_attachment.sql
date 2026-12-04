-- An admin removes one attachment from a campaign, with a written reason.
-- This is the only change to an attachment after the campaign leaves draft
-- (set_campaign_attachments() refuses everything else). The row is deleted,
-- never hidden; moderation_events keeps the record, and the business is told
-- what went and why. The caller deletes the stored object at the returned
-- path (src/lib/storage.ts); a link has no object, so it returns null.
--
-- Invariants: only an admin calls it; the reason is 2 to 200 characters (the
-- moderation_events_decision_check limit); a repeat finds nothing to delete and
-- so writes no second event or notice; a loose upload (no campaign) is not
-- an attachment and is not removable here.

create function public.remove_campaign_attachment(what text, attachment uuid, reason text)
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
    returning f.campaign_id, f.path, f.kind, f.name, f.position
      into removed_campaign, removed_path, removed_kind, removed_name, removed_position;
    what_went := removed_kind;
    if removed_kind = 'pdf' then
      label := removed_name;
      described := 'PDF “' || removed_name || '”';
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

revoke all on function public.remove_campaign_attachment(text, uuid, text) from public, anon;
grant execute on function public.remove_campaign_attachment(text, uuid, text) to authenticated;
