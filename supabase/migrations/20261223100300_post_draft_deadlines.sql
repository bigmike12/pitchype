-- Approval before posting, part 3: silence. A draft the business doesn't
-- answer in 3 days is approved for them, a reminder goes out when 2 days or
-- less are left, and a creator whose draft has lapsed can apply that rule
-- themselves before sending final work (design:
-- docs/superpowers/specs/2026-12-20-post-approval-design.md §4.2 and §4.4).
-- The table and gate are 20261223100100; the functions that send and answer a
-- draft, and the helper this migration reuses, are 20261223100200.
--
-- Invariants:
--   * No ledger write, no status change. Nothing here touches an engagement's
--     status, review deadline, escrow or a wallet: the job and the apply
--     function only write a draft's own status (auto_approved, nobody as the
--     decider) or its reminded_at, and send notices.
--   * Lock order everywhere: the business's users row, the engagement, then the
--     draft. The job, the apply function and a business's own answer all queue
--     on the same rows, and the helpers re-check under the locks, so a business
--     answering in the same instant the job runs gets exactly one outcome and
--     one set of notices; the loser finds the draft decided.
--   * A draft on a hire that is not in_progress (withdrawn, cancelled, refunded,
--     settled, disputed, submitted, denied) is never approved and never
--     reminded about by anything here, and nobody is told: the job skips it
--     (the SELECT only offers running hires and each helper re-checks), and
--     apply_draft_deadline() answers false.
--   * Safe to run twice or late. review_by is stored and never recomputed; the
--     approval changes the status once and the reminder is guarded by
--     reminded_at, so a repeat adds nothing. A job run days late approves a
--     lapsed draft without ever sending its reminder.
--   * run_draft_deadlines() runs each draft in its own subtransaction, so one
--     failure rolls back only that draft and is counted in `failed`; the rest
--     still run. Its result is {"reminded", "auto_approved", "failed"}.
--     Service role only.
--   * apply_draft_deadline() is the hire's creator's or business's (anyone else,
--     and a hire that doesn't exist, get no_such_engagement). It exists because
--     the gate on submissions counts only stored approved/auto_approved rows: a
--     draft past review_by reads approved on the creator's page, so the submit
--     action applies the rule first and submit_work() then passes.
--   * "Dispute available" is told once and never corrected, so it must not go out
--     early: run_checkpoint_notices_for() is re-created (from its only
--     definition, 20261125100300) with one change. For a hire that has drafts it
--     skips the notice, and writes no dispute_available event, while now() is
--     not past non_delivery_dispute_at(), so the notice goes out on a later run
--     once the business really can open the dispute. A hire with no drafts takes
--     exactly the old path.
--   * non_delivery_dispute_at() only ever moves later: it becomes the greater of
--     today's value and 2 days after the latest draft event (a draft's
--     answer time; its review_by while it waits, and for an auto-approved one,
--     so recording the approval never moves the date), so a business
--     can't open a non-delivery dispute while it is still deciding on a draft
--     or just after a draft went back. A hire with no drafts gets exactly
--     today's value. The function stays internal (no role may call it), stable,
--     and runs as the caller, which is always a security definer function owned
--     by the same owner that can read post_drafts.

-- The dispute date -------------------------------------------------------------------------------------------

create or replace function public.non_delivery_dispute_at(e public.engagements)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select greatest(
    least(
      greatest(timezone('Africa/Lagos', (k.deliver_by + 1)::timestamp), e.started_at + interval '7 days'),
      -- Null (so ignored by least) unless an overdue, warned checkpoint opens it sooner.
      (select min(greatest(h.due_at + interval '3 days', w.warned_at + interval '24 hours'))
         from public.hire_checkpoints h
         cross join lateral (
           select min(ev.created_at) as warned_at
             from public.checkpoint_events ev
            where ev.hire_checkpoint_id = h.id and ev.event = 'warned'
         ) w
        where h.engagement_id = e.id
          and h.status = 'overdue'
          and w.warned_at is not null
          and e.status = 'in_progress'
          and k.payment_model = 'fixed'
          and k.checkpoints_enabled)
    ),
    -- Null with no drafts, so then the result is exactly the value above. An
    -- auto-approved draft's event is its review_by, not the time the job or
    -- apply_draft_deadline() wrote the approval, so the date doesn't drift
    -- later when the approval is recorded.
    (select max(case when d.status = 'auto_approved' then d.review_by
                     else coalesce(d.decided_at, d.review_by) end) + interval '2 days'
       from public.post_drafts d
      where d.engagement_id = e.id)
  )
    from public.campaigns k
   where k.id = e.campaign_id
$$;

revoke all on function public.non_delivery_dispute_at(public.engagements)
  from public, anon, authenticated, service_role;

-- The checkpoint notice ---------------------------------------------------------------------------------------

-- One hire's checkpoint notices, under its locks. Returns the counts as jsonb.
-- Re-created from 20261125100300 with one change, in the dispute-available
-- step (see this migration's header).
create or replace function public.run_checkpoint_notices_for(engagement uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  business uuid;
  e public.engagements;
  k public.campaigns;
  fixed boolean;
  r record;
  base jsonb;
  facts jsonb;
  due_day date;
  dispute_from timestamptz;
  counts jsonb := jsonb_build_object('reminded', 0, 'overdue', 0, 'warned', 0, 'dispute_available', 0);
begin
  select g.business_id into business from public.engagements g where g.id = engagement;
  perform 1 from public.users u where u.id = business for no key update;
  select * into e from public.engagements x where x.id = engagement for update;
  if e.id is null or e.settled_at is not null
     or e.status not in ('in_progress', 'submitted', 'denied', 'disputed') then
    return counts;
  end if;
  select * into k from public.campaigns c where c.id = e.campaign_id;
  fixed := k.payment_model = 'fixed';
  base := jsonb_build_object('campaign_id', k.id, 'campaign_title', k.title, 'engagement_id', e.id);

  -- Reminder: due within the next 24 hours, no evidence, once.
  for r in
    select h.*, cc.due_on from public.hire_checkpoints h
      left join public.campaign_checkpoints cc on cc.id = h.campaign_checkpoint_id
     where h.engagement_id = e.id and h.status = 'due'
       and h.due_at > now() and h.due_at <= now() + interval '24 hours'
       and not exists (select 1 from public.checkpoint_events ev
                        where ev.hire_checkpoint_id = h.id and ev.event = 'reminded')
     order by h.due_at
  loop
    insert into public.checkpoint_events (hire_checkpoint_id, engagement_id, event, detail)
    values (r.id, e.id, 'reminded', jsonb_build_object('due_at', r.due_at));
    perform public.notify(e.creator_id, 'checkpoint_reminder',
      base || jsonb_build_object('name', public.display_name_of(e.business_id),
        'kickoff', r.kind = 'kickoff', 'due_on', r.due_on, 'due_at', r.due_at));
    counts := jsonb_set(counts, '{reminded}', to_jsonb((counts ->> 'reminded')::int + 1));
  end loop;

  -- Overdue: the due time has passed with no evidence. Both people are told.
  for r in
    select h.*, cc.due_on from public.hire_checkpoints h
      left join public.campaign_checkpoints cc on cc.id = h.campaign_checkpoint_id
     where h.engagement_id = e.id and h.status = 'due' and h.due_at <= now()
     order by h.due_at
       for update of h
  loop
    update public.hire_checkpoints x set status = 'overdue' where x.id = r.id;
    insert into public.checkpoint_events (hire_checkpoint_id, engagement_id, event, detail)
    values (r.id, e.id, 'overdue', jsonb_build_object('due_at', r.due_at));
    facts := base || jsonb_build_object('kickoff', r.kind = 'kickoff', 'due_on', r.due_on, 'due_at', r.due_at);
    perform public.notify(e.creator_id, 'checkpoint_overdue',
      facts || jsonb_build_object('name', public.display_name_of(e.business_id)));
    perform public.notify(e.business_id, 'checkpoint_overdue',
      facts || jsonb_build_object('name', public.display_name_of(e.creator_id)));
    counts := jsonb_set(counts, '{overdue}', to_jsonb((counts ->> 'overdue')::int + 1));
  end loop;

  if not fixed then
    return counts;
  end if;

  -- Warning: two days overdue, once. Tells the creator when a dispute could open.
  for r in
    select h.*, cc.due_on from public.hire_checkpoints h
      left join public.campaign_checkpoints cc on cc.id = h.campaign_checkpoint_id
     where h.engagement_id = e.id and h.status = 'overdue'
       and h.due_at <= now() - interval '2 days'
       and not exists (select 1 from public.checkpoint_events ev
                        where ev.hire_checkpoint_id = h.id and ev.event = 'warned')
     order by h.due_at
  loop
    dispute_from := greatest(r.due_at + interval '3 days', now() + interval '24 hours');
    insert into public.checkpoint_events (hire_checkpoint_id, engagement_id, event, detail)
    values (r.id, e.id, 'warned', jsonb_build_object('dispute_from', dispute_from));
    perform public.notify(e.creator_id, 'checkpoint_warning',
      base || jsonb_build_object('name', public.display_name_of(e.business_id),
        'kickoff', r.kind = 'kickoff', 'due_on', r.due_on, 'due_at', r.due_at,
        'dispute_from', dispute_from));
    counts := jsonb_set(counts, '{warned}', to_jsonb((counts ->> 'warned')::int + 1));
  end loop;

  -- Dispute available: still overdue, more than 3 days late and warned at least
  -- 24 hours ago. Only while the work is in progress (the early dispute's own rule).
  if e.status = 'in_progress' then
    for r in
      select h.*, cc.due_on,
             (select min(ev.created_at) from public.checkpoint_events ev
               where ev.hire_checkpoint_id = h.id and ev.event = 'warned') as warned_at
        from public.hire_checkpoints h
        left join public.campaign_checkpoints cc on cc.id = h.campaign_checkpoint_id
       where h.engagement_id = e.id and h.status = 'overdue'
         and not exists (select 1 from public.checkpoint_events ev
                          where ev.hire_checkpoint_id = h.id and ev.event = 'dispute_available')
       order by h.due_at
    loop
      continue when r.warned_at is null
        or now() <= greatest(r.due_at + interval '3 days', r.warned_at + interval '24 hours');
      -- A draft can hold the date later than the checkpoint rule does (the
      -- business is still deciding on it, or answered it under 2 days ago):
      -- wait, and write no entry, so a later run sends it once the date is past.
      continue when exists (select 1 from public.post_drafts d where d.engagement_id = e.id)
        and now() <= public.non_delivery_dispute_at(e);
      insert into public.checkpoint_events (hire_checkpoint_id, engagement_id, event, detail)
      values (r.id, e.id, 'dispute_available', jsonb_build_object('due_at', r.due_at));
      perform public.notify(e.business_id, 'checkpoint_dispute_available',
        base || jsonb_build_object('name', public.display_name_of(e.creator_id),
          'kickoff', r.kind = 'kickoff', 'due_on', r.due_on, 'due_at', r.due_at));
      counts := jsonb_set(counts, '{dispute_available}', to_jsonb((counts ->> 'dispute_available')::int + 1));
    end loop;
  end if;

  return counts;
end;
$$;

revoke all on function public.run_checkpoint_notices_for(uuid) from public, anon, authenticated, service_role;

-- Internal: the reminder ---------------------------------------------------------------------------------------

-- Sends the business one reminder for a pending draft with 2 days or less left
-- (and still some left), and marks it. Takes the locks itself, in the standard
-- order (re-entrant, so a caller already holding them is unaffected), and
-- re-checks everything under them. Returns whether it sent one. A draft that
-- is missing, decided, past its date, not yet within 2 days, already reminded
-- or on a hire that isn't running answers false and writes nothing. No role
-- has a grant.
create function public.remind_post_draft_if_due(draft uuid)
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

  if d.id is null or d.status <> 'pending_review' or d.reminded_at is not null
     or d.review_by <= now() or d.review_by > now() + interval '2 days' then
    return false;
  end if;
  if e.status is distinct from 'in_progress' or e.settled_at is not null then
    return false;
  end if;

  update public.post_drafts p set reminded_at = now() where p.id = d.id;

  select k.title into title from public.campaigns k where k.id = e.campaign_id;
  perform public.notify(e.business_id, 'draft_reminder', jsonb_build_object(
    'engagement_id', e.id,
    'campaign_id', e.campaign_id,
    'campaign_title', title,
    'name', public.display_name_of(e.creator_id),
    'review_by', d.review_by));
  return true;
end;
$$;

-- The daily job ------------------------------------------------------------------------------------------------

-- Every pending draft on a hire still in progress that is past its date (approve
-- it) or has 2 days or less left and no reminder yet (remind the business).
-- Each draft runs in its own subtransaction and the helpers do the locking and
-- the re-checking, so the order here only picks candidates.
create function public.run_draft_deadlines()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
  reminded integer := 0;
  approved integer := 0;
  failed integer := 0;
begin
  for r in
    select p.id, p.review_by
      from public.post_drafts p
      join public.engagements g on g.id = p.engagement_id
     where p.status = 'pending_review'
       and g.status = 'in_progress'
       and g.settled_at is null
       and (p.review_by <= now()
            or (p.reminded_at is null and p.review_by <= now() + interval '2 days'))
     order by p.review_by, p.id
  loop
    begin
      if r.review_by <= now() then
        if public.auto_approve_post_draft_if_overdue(r.id) then
          approved := approved + 1;
        end if;
      elsif public.remind_post_draft_if_due(r.id) then
        reminded := reminded + 1;
      end if;
    exception when others then
      -- The code only: messages can carry people's words.
      raise warning 'run_draft_deadlines failed for a draft (%)', sqlstate;
      failed := failed + 1;
    end;
  end loop;
  return jsonb_build_object('reminded', reminded, 'auto_approved', approved, 'failed', failed);
end;
$$;

-- For the creator's submit action -------------------------------------------------------------------------------

-- Applies the 3-day rule to the hire's waiting draft now, for the hire's
-- creator or business. Returns whether it approved one. False for a draft not
-- yet due, no draft, or a hire that isn't in progress.
create function public.apply_draft_deadline(engagement uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  business uuid;
  creator uuid;
  e public.engagements;
  pending uuid;
begin
  select g.business_id, g.creator_id into business, creator
    from public.engagements g where g.id = engagement;
  if business is null or me is null or me not in (business, creator) then
    raise exception 'no_such_engagement' using errcode = 'P0001';
  end if;

  perform 1 from public.users u where u.id = business for no key update;
  select * into e from public.engagements x where x.id = engagement for update;
  select p.id into pending from public.post_drafts p
   where p.engagement_id = e.id and p.status = 'pending_review';
  if pending is null then
    return false;
  end if;
  return public.auto_approve_post_draft_if_overdue(pending);
end;
$$;

-- Function grants -----------------------------------------------------------------------------------------------

revoke all on function public.remind_post_draft_if_due(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.run_draft_deadlines() from public, anon, authenticated;
grant execute on function public.run_draft_deadlines() to service_role;
revoke all on function public.apply_draft_deadline(uuid) from public, anon;
grant execute on function public.apply_draft_deadline(uuid) to authenticated;
