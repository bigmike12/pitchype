-- Campaigns with attachments (a link, a PDF or an image) wait for admin review
-- even when the business is already trusted, because an attachment can send
-- creators somewhere the admin has not seen (design:
-- docs/superpowers/specs/2026-12-01-campaign-attachments-design.md).
--
-- transition_campaign is copied from its latest definition
-- (20261125100000_campaign_timeline.sql); only the submit condition and its
-- comment change.

create or replace function public.transition_campaign(
  campaign_id uuid,
  action text,
  note text default null
)
returns public.campaign_status
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  caller uuid := public.current_user_id();
  caller_role public.user_role := public.current_user_role();
  c public.campaigns;
  clean_note text := nullif(btrim(note), '');
  new_status public.campaign_status;
begin
  select * into c from public.campaigns k where k.id = campaign_id for update;
  if c.id is null then
    raise exception 'no such campaign' using errcode = 'P0002';
  end if;

  if action in ('submit', 'withdraw', 'pause', 'resume', 'close') then
    if caller is null or c.business_id <> caller then
      raise exception 'only the business that owns this campaign can do that' using errcode = '42501';
    end if;
  elsif action in ('approve', 'reject', 'take_down') then
    if caller_role is distinct from 'admin' then
      raise exception 'only admins can do that' using errcode = '42501';
    end if;
  else
    raise exception 'unknown action %', action using errcode = '22023';
  end if;

  case action
    when 'submit' then
      if c.status <> 'draft' then
        raise exception 'only drafts can be submitted' using errcode = '55000';
      end if;
      -- Sending a campaign for listing needs a verified owner. Resuming a
      -- paused campaign and admin actions are not gated: a live campaign stays live.
      if not public.identity_verified(c.business_id) then
        raise exception 'identity_required' using errcode = 'P0001';
      end if;
      if c.applications_close_on < public.lagos_today() then
        raise exception 'the application deadline has passed' using errcode = '22023';
      end if;
      if not exists (select 1 from public.campaign_deliverables d where d.campaign_id = c.id)
         or exists (
           select 1 from public.campaign_platforms p
            where p.campaign_id = c.id
              and not exists (
                select 1 from public.campaign_deliverables d
                 where d.campaign_id = c.id and d.platform = p.platform
              )
         )
      then
        raise exception 'every platform needs at least one deliverable' using errcode = '22023';
      end if;
      -- A new campaign says when it starts and ends, and checkpoints (if on)
      -- need room before final delivery. The schedule is generated here and
      -- stays fixed while the campaign is live.
      if c.post_from is null or c.ends_on is null then
        raise exception 'timeline_required' using errcode = 'P0001';
      end if;
      if c.post_from < public.lagos_today() then
        raise exception 'timeline_in_past' using errcode = 'P0001';
      end if;
      perform public.generate_campaign_checkpoints(c.id);
      if c.checkpoints_enabled and not exists (
        select 1 from public.campaign_checkpoints cc where cc.campaign_id = c.id
      ) then
        raise exception 'checkpoints_do_not_fit' using errcode = 'P0001';
      end if;
      -- A business is trusted once an admin has approved one of its campaigns.
      -- Per-click campaigns always wait: an admin checks the destination is the
      -- business's own (a stand-in for domain verification). So does any
      -- campaign with a link, PDF or image attached: an admin looks at what
      -- creators will be sent to or shown before it is listed.
      if c.payment_model = 'fixed'
         and exists (select 1 from public.campaigns k
                      where k.business_id = c.business_id and k.approved_at is not null)
         and not exists (select 1 from public.campaign_files f where f.campaign_id = c.id)
         and not exists (select 1 from public.campaign_links l where l.campaign_id = c.id) then
        new_status := 'open';
      else
        new_status := 'pending_review';
      end if;
      update public.campaigns k
         set status = new_status,
             submitted_at = now(),
             published_at = case when new_status = 'open' then coalesce(k.published_at, now()) else k.published_at end,
             review_note = null
       where k.id = c.id;

    when 'withdraw' then
      if c.status <> 'pending_review' then
        raise exception 'only campaigns waiting for review can be withdrawn' using errcode = '55000';
      end if;
      new_status := 'draft';
      update public.campaigns k set status = new_status where k.id = c.id;

    when 'approve' then
      if c.status <> 'pending_review' then
        raise exception 'this campaign is not waiting for review' using errcode = '55000';
      end if;
      if c.applications_close_on < public.lagos_today() then
        raise exception 'the application deadline has passed; send it back instead' using errcode = '22023';
      end if;
      -- A start date that has passed while waiting for review: the business
      -- picks new dates. A campaign submitted before timelines existed has none.
      if c.post_from is not null and c.post_from < public.lagos_today() then
        raise exception 'timeline_in_past' using errcode = 'P0001';
      end if;
      new_status := 'open';
      update public.campaigns k
         set status = new_status, approved_at = now(), approved_by = caller,
             published_at = coalesce(k.published_at, now())
       where k.id = c.id;

    when 'reject' then
      if c.status <> 'pending_review' then
        raise exception 'this campaign is not waiting for review' using errcode = '55000';
      end if;
      if clean_note is null then
        raise exception 'say why it is being sent back' using errcode = '22023';
      end if;
      new_status := 'draft';
      update public.campaigns k set status = new_status, review_note = clean_note where k.id = c.id;

    when 'pause' then
      if c.status <> 'open' then
        raise exception 'only open campaigns can be paused' using errcode = '55000';
      end if;
      new_status := 'paused';
      update public.campaigns k set status = new_status where k.id = c.id;

    when 'resume' then
      if c.status <> 'paused' then
        raise exception 'only paused campaigns can be resumed' using errcode = '55000';
      end if;
      if c.applications_close_on < public.lagos_today() then
        raise exception 'the application deadline has passed; extend it first' using errcode = '22023';
      end if;
      new_status := 'open';
      update public.campaigns k set status = new_status where k.id = c.id;

    when 'close' then
      if c.status not in ('open', 'paused') then
        raise exception 'only open or paused campaigns can be closed' using errcode = '55000';
      end if;
      new_status := 'closed';
      update public.campaigns k set status = new_status, closed_at = now() where k.id = c.id;

    when 'take_down' then
      if c.status not in ('pending_review', 'open', 'paused') then
        raise exception 'this campaign is not live' using errcode = '55000';
      end if;
      if clean_note is null then
        raise exception 'give a reason the business will see' using errcode = '22023';
      end if;
      new_status := 'closed';
      update public.campaigns k
         set status = new_status, closed_at = now(), removed_reason = clean_note
       where k.id = c.id;
  end case;

  return new_status;
end;
$$;

revoke all on function public.transition_campaign(uuid, text, text) from public, anon;
