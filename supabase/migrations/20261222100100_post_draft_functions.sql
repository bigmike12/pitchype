-- Approval before posting, part 2: the functions that send, answer and
-- auto-approve a draft, and the read for the hire pages (design:
-- docs/superpowers/specs/2026-12-20-post-approval-design.md §4.2). The table,
-- the switch and the gate are 20261222100010_post_drafts; the notice kinds are
-- 20261222100000. The daily job that auto-approves and reminds comes next.
--
-- Invariants:
--   * No ledger write, no status change. A draft is a record beside the hire:
--     nothing here touches an engagement, its review deadline, escrow or a
--     wallet. The hire stays in_progress while drafts go back and forth.
--   * Lock order in every function: the business's users row, the engagement,
--     then the draft. The business is found through the engagement (as
--     submit_work() does), so two answers, or an answer and the job, queue on
--     the same row and exactly one wins; the loser finds the draft decided.
--   * A draft not answered by review_by (created + 3 days, stored, never
--     recomputed) is auto_approved with nobody recorded as the decider. Every
--     function that acts on a draft applies this first, so what people see
--     never lags. The business's answer to a draft that has already lapsed
--     RETURNS 'auto_approved' instead of raising, so the change is kept (the
--     pattern of release_if_overdue()).
--   * A hire that is not in_progress (withdrawn, cancelled, refunded, settled,
--     disputed, submitted, denied) takes no new draft, answers no draft and
--     never auto-approves one; a draft still waiting on it reads as closed.
--     Decided drafts keep their status, so the approved draft stays visible.
--   * Reasons are stored only on changes_requested rows. The fourth draft can
--     only be approved. Contact details in a caption are refused, not a strike
--     (a raised error writes nothing).
--   * A draft that isn't the person's to answer, or doesn't exist, gets the
--     same answer (no_such_draft), so nothing reveals that it exists.
--   * Notices (emailed always) go to the other person, never the one who acted.
--     Facts, fixed by 20261222100000: engagement_id, campaign_id,
--     campaign_title, name (the other person); review_by on draft_submitted
--     and draft_auto_approved; reasons (a list of texts) on
--     draft_changes_requested.
--   * submit_post_draft() refuses, in this order: no_such_engagement,
--     drafts_not_required, engagement_locked, draft_pending,
--     draft_already_approved (an approved or auto-approved draft exists: one is
--     enough, so no more drafts), no_drafts_left, draft_invalid,
--     contact_details.
--   * The link host allow-list (file and video hosts) is the app's, in
--     parseDraftForm(), as it is for delivered work, by design; the database
--     checks the shape only: 1 to 5 different https links of at most 500
--     characters (a link on any host is accepted here).

-- Internal: the silence rule ------------------------------------------------------------------------------

-- Marks a pending draft past its review_by as auto_approved on a hire still in
-- progress, and tells both people once (the status changes once, so the
-- notice does). Takes the locks itself, in the standard order; locks are
-- re-entrant, so a caller that already holds them is unaffected. Returns
-- whether it approved. A draft that is missing, decided, not yet due or on an
-- ended hire is left alone and answers false. No role has a grant.
create function public.auto_approve_post_draft_if_overdue(draft uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  business uuid;
  e public.engagements;
  d public.post_drafts;
  title text;
begin
  select g.business_id into business
    from public.post_drafts p join public.engagements g on g.id = p.engagement_id
   where p.id = draft;
  if business is null then
    return false;
  end if;
  perform 1 from public.users u where u.id = business for no key update;
  select g.* into e from public.engagements g
   where g.id = (select p.engagement_id from public.post_drafts p where p.id = draft)
     for update;
  select p.* into d from public.post_drafts p where p.id = draft for update;

  if d.id is null or d.status <> 'pending_review' or d.review_by > now() then
    return false;
  end if;
  if e.status is distinct from 'in_progress' or e.settled_at is not null then
    return false;
  end if;

  update public.post_drafts p
     set status = 'auto_approved', decided_at = now(), decided_by = null
   where p.id = d.id;

  select k.title into title from public.campaigns k where k.id = e.campaign_id;
  perform public.notify(e.business_id, 'draft_auto_approved', jsonb_build_object(
    'engagement_id', e.id,
    'campaign_id', e.campaign_id,
    'campaign_title', title,
    'name', public.display_name_of(e.creator_id),
    'review_by', d.review_by));
  perform public.notify(e.creator_id, 'draft_auto_approved', jsonb_build_object(
    'engagement_id', e.id,
    'campaign_id', e.campaign_id,
    'campaign_title', title,
    'name', public.display_name_of(e.business_id),
    'review_by', d.review_by));
  return true;
end;
$$;

-- For the creator -------------------------------------------------------------------------------------------

-- Sends a draft: 1 to 5 https links and an optional caption. Returns the
-- draft's id. The business has 3 days to answer.
create function public.submit_post_draft(engagement uuid, links text[], caption text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  business uuid;
  e public.engagements;
  k public.campaigns;
  pending uuid;
  used integer;
  clean_links text[];
  clean_caption text := nullif(btrim(caption), '');
  new_id uuid;
begin
  select g.business_id into business from public.engagements g where g.id = engagement;
  perform 1 from public.users u where u.id = business for no key update;
  select * into e from public.engagements x where x.id = engagement for update;
  if e.id is null or me is null or e.creator_id is distinct from me then
    raise exception 'no_such_engagement' using errcode = 'P0001';
  end if;

  select c.* into k from public.campaigns c where c.id = e.campaign_id;
  if not k.drafts_required then
    raise exception 'drafts_not_required' using errcode = 'P0001';
  end if;
  -- Drafts come while the work is being made: not before it starts, and not
  -- once final work exists (a submitted, denied or ended hire is not in progress).
  if e.status <> 'in_progress' or e.settled_at is not null
     or exists (select 1 from public.submissions s where s.engagement_id = e.id) then
    raise exception 'engagement_locked' using errcode = 'P0001';
  end if;

  -- A lapsed draft is approved now, so it can't block the creator.
  select p.id into pending from public.post_drafts p
   where p.engagement_id = e.id and p.status = 'pending_review';
  if pending is not null then
    perform public.auto_approve_post_draft_if_overdue(pending);
  end if;
  if exists (select 1 from public.post_drafts p
              where p.engagement_id = e.id and p.status = 'pending_review') then
    raise exception 'draft_pending' using errcode = 'P0001';
  end if;
  -- One approved draft is enough: the final work is gated on it, and a later
  -- draft would only ask the business to answer something that no longer matters.
  -- (This includes a draft that has just been auto-approved above.)
  if exists (select 1 from public.post_drafts p
              where p.engagement_id = e.id and p.status in ('approved', 'auto_approved')) then
    raise exception 'draft_already_approved' using errcode = 'P0001';
  end if;
  -- Unreachable in practice while the fourth draft can only be approved (every
  -- fourth draft ends approved, so the check above answers first); kept so the
  -- limit holds even if that rule changes.
  select count(*) into used from public.post_drafts p where p.engagement_id = e.id;
  if used >= 4 then
    raise exception 'no_drafts_left' using errcode = 'P0001';
  end if;

  if links is null or exists (select 1 from unnest(links) l where l is null) then
    raise exception 'draft_invalid' using errcode = 'P0001';
  end if;
  clean_links := array(select btrim(l) from unnest(links) with ordinality u(l, i) order by i);
  if cardinality(clean_links) not between 1 and 5
     or (select count(distinct l) from unnest(clean_links) l) <> cardinality(clean_links)
     or exists (select 1 from unnest(clean_links) l
                 where char_length(l) > 500 or l !~* '^https://\S+$')
     or char_length(clean_caption) > 1000 then
    raise exception 'draft_invalid' using errcode = 'P0001';
  end if;
  if clean_caption is not null and public.contact_detail_kind(clean_caption) is not null then
    raise exception 'contact_details' using errcode = 'P0001';
  end if;

  insert into public.post_drafts (engagement_id, round, links, caption, review_by)
  values (e.id, used + 1, clean_links, clean_caption, now() + interval '3 days')
  returning id into new_id;

  perform public.notify(e.business_id, 'draft_submitted', jsonb_build_object(
    'engagement_id', e.id,
    'campaign_id', e.campaign_id,
    'campaign_title', k.title,
    'name', public.display_name_of(e.creator_id),
    'review_by', now() + interval '3 days'));
  return new_id;
end;
$$;

-- For the business ------------------------------------------------------------------------------------------

-- Approves the waiting draft; the creator can post. Past the review date it
-- has already been approved for them: answered 'auto_approved' (returned, not
-- raised, so that approval is kept).
create function public.approve_post_draft(draft uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  e public.engagements;
  d public.post_drafts;
  title text;
begin
  -- Only the hire's business finds it; anyone else, and a missing draft, read the same.
  select p.* into d
    from public.post_drafts p join public.engagements g on g.id = p.engagement_id
   where p.id = draft and g.business_id = me;
  if d.id is null then
    raise exception 'no_such_draft' using errcode = 'P0002';
  end if;

  perform 1 from public.users u where u.id = me for no key update;
  select * into e from public.engagements x where x.id = d.engagement_id for update;
  select * into d from public.post_drafts p where p.id = draft for update;

  if public.auto_approve_post_draft_if_overdue(d.id) then
    return 'auto_approved';
  end if;
  if d.status <> 'pending_review' then
    raise exception 'draft_decided' using errcode = 'P0001';
  end if;
  if e.status <> 'in_progress' or e.settled_at is not null then
    raise exception 'engagement_locked' using errcode = 'P0001';
  end if;

  update public.post_drafts p
     set status = 'approved', decided_at = now(), decided_by = me
   where p.id = d.id;

  select k.title into title from public.campaigns k where k.id = e.campaign_id;
  perform public.notify(e.creator_id, 'draft_approved', jsonb_build_object(
    'engagement_id', e.id,
    'campaign_id', e.campaign_id,
    'campaign_title', title,
    'name', public.display_name_of(e.business_id)));
  return 'approved';
end;
$$;

-- Sends the waiting draft back with 1 to 5 reasons. The fourth draft can only
-- be approved. Past the review date it has already been approved: answered
-- 'auto_approved' (returned, not raised).
create function public.request_draft_changes(draft uuid, reasons text[])
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  e public.engagements;
  d public.post_drafts;
  clean_reasons text[];
  title text;
begin
  select p.* into d
    from public.post_drafts p join public.engagements g on g.id = p.engagement_id
   where p.id = draft and g.business_id = me;
  if d.id is null then
    raise exception 'no_such_draft' using errcode = 'P0002';
  end if;

  perform 1 from public.users u where u.id = me for no key update;
  select * into e from public.engagements x where x.id = d.engagement_id for update;
  select * into d from public.post_drafts p where p.id = draft for update;

  if public.auto_approve_post_draft_if_overdue(d.id) then
    return 'auto_approved';
  end if;
  if d.status <> 'pending_review' then
    raise exception 'draft_decided' using errcode = 'P0001';
  end if;
  if e.status <> 'in_progress' or e.settled_at is not null then
    raise exception 'engagement_locked' using errcode = 'P0001';
  end if;
  if d.round >= 4 then
    raise exception 'approval_only' using errcode = 'P0001';
  end if;

  if reasons is null or cardinality(reasons) not between 1 and 5
     or exists (select 1 from unnest(reasons) r
                 where r is null or char_length(btrim(r)) not between 3 and 500) then
    raise exception 'reasons_required' using errcode = 'P0001';
  end if;
  clean_reasons := array(select btrim(r) from unnest(reasons) with ordinality u(r, i) order by i);

  update public.post_drafts p
     set status = 'changes_requested', decided_at = now(), decided_by = me,
         change_reasons = clean_reasons
   where p.id = d.id;

  select k.title into title from public.campaigns k where k.id = e.campaign_id;
  perform public.notify(e.creator_id, 'draft_changes_requested', jsonb_build_object(
    'engagement_id', e.id,
    'campaign_id', e.campaign_id,
    'campaign_title', title,
    'name', public.display_name_of(e.business_id),
    'reasons', to_jsonb(clean_reasons)));
  return 'changes_requested';
end;
$$;

-- For the hire pages ----------------------------------------------------------------------------------------

-- The hire's drafts, for the hire's two people and admins (anyone else:
-- no_such_engagement). Writes nothing: a pending draft past its review date
-- reads auto_approved, and one still waiting on a hire that is not in
-- progress reads closed (the status is computed here; the stored one is
-- changed only by the functions above and the daily job). Decided drafts keep
-- their stored status.
create function public.hire_post_drafts(engagement uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  e public.engagements;
  required boolean;
  ended boolean;
  used integer;
begin
  select g.* into e from public.engagements g where g.id = engagement;
  if e.id is null or me is null
     or not (me = e.business_id or me = e.creator_id or public.current_user_role() = 'admin') then
    raise exception 'no_such_engagement' using errcode = 'P0001';
  end if;

  select k.drafts_required into required from public.campaigns k where k.id = e.campaign_id;
  ended := e.status <> 'in_progress' or e.settled_at is not null;
  select count(*) into used from public.post_drafts p where p.engagement_id = e.id;

  return jsonb_build_object(
    'required', required,
    'rounds_used', used,
    'rounds_left', greatest(0, 4 - used),
    'drafts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'round', p.round,
               'links', to_jsonb(p.links),
               'caption', p.caption,
               'status', p.status,
               'effective_status', case
                 when p.status <> 'pending_review' then p.status
                 when ended then 'closed'
                 when p.review_by <= now() then 'auto_approved'
                 else 'pending_review' end,
               'created_at', p.created_at,
               'review_by', p.review_by,
               'decided_at', p.decided_at,
               'decided_by', p.decided_by,
               'change_reasons', to_jsonb(p.change_reasons))
             order by p.round)
        from public.post_drafts p where p.engagement_id = e.id),
      '[]'::jsonb));
end;
$$;

-- Function grants -----------------------------------------------------------------------------------------------

revoke all on function public.auto_approve_post_draft_if_overdue(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.submit_post_draft(uuid, text[], text) from public, anon;
revoke all on function public.approve_post_draft(uuid) from public, anon;
revoke all on function public.request_draft_changes(uuid, text[]) from public, anon;
revoke all on function public.hire_post_drafts(uuid) from public, anon;
grant execute on function public.submit_post_draft(uuid, text[], text) to authenticated;
grant execute on function public.approve_post_draft(uuid) to authenticated;
grant execute on function public.request_draft_changes(uuid, text[]) to authenticated;
grant execute on function public.hire_post_drafts(uuid) to authenticated;
