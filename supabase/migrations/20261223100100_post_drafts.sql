-- Approval before posting (design: docs/superpowers/specs/2026-12-20-post-approval-design.md
-- §3 and §4.1-4.3): a business can require a hired creator to send a draft of
-- the work and have it approved before the final submission.
-- This migration is the schema, the switch and the gate only. The functions
-- that send, answer and auto-approve a draft come in the next migrations.
--
-- Invariants:
--   * Nothing here writes the ledger or changes an engagement's status, review
--     deadline, escrow or wallets. A draft is a record beside the hire, which
--     stays in_progress while drafts go back and forth.
--   * The gate only refuses. It never creates, changes or deletes a row, and
--     submit_work() is not changed: the refusal comes from inside its insert.
--   * The switch is the business's, set while the campaign is a draft and fixed
--     from submit on (set_campaign_drafts_required() is the only writer; there
--     is no column grant). Per-click campaigns can never have it, checked by
--     the table itself as well as by the function.
--   * Nobody reads or writes post_drafts directly, the server included (as for
--     the ledger and submissions): every change is a security definer function.
--   * A draft's review window is stored (review_by) and never recomputed.
--     A hire has at most 4 drafts and at most one waiting for an answer.
-- Lock order in every draft function: the business's users row, the engagement,
-- then the draft.

-- The switch ---------------------------------------------------------------------------------------

-- Existing campaigns read false, so nothing already live changes.
alter table public.campaigns
  add column drafts_required boolean not null default false;

alter table public.campaigns
  add constraint campaigns_drafts_fixed_check check (not drafts_required or payment_model = 'fixed');

-- Drafts ----------------------------------------------------------------------------------------------

create table public.post_drafts (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references public.engagements (id) on delete restrict,
  round smallint not null check (round between 1 and 4),
  links text[] not null check (cardinality(links) between 1 and 5),
  caption text check (caption is null or (caption = btrim(caption) and char_length(caption) between 1 and 1000)),
  status text not null default 'pending_review'
    check (status in ('pending_review', 'approved', 'changes_requested', 'auto_approved')),
  created_at timestamptz not null default now(),
  -- Three days from sending; set by the sending function, never recomputed.
  review_by timestamptz not null,
  decided_at timestamptz,
  -- The business that answered. Null for a draft nobody answered (auto_approved) and while pending.
  decided_by uuid references public.users (id) on delete restrict,
  change_reasons text[],
  -- The review reminder is sent once.
  reminded_at timestamptz,

  constraint post_drafts_round_unique unique (engagement_id, round),
  constraint post_drafts_decided_check check ((status = 'pending_review') = (decided_at is null)),
  constraint post_drafts_decided_by_check
    check ((status in ('approved', 'changes_requested')) = (decided_by is not null)),
  constraint post_drafts_reasons_check
    check ((status = 'changes_requested')
           = (change_reasons is not null and cardinality(change_reasons) between 1 and 5))
);

create unique index post_drafts_one_pending
  on public.post_drafts (engagement_id) where status = 'pending_review';
-- The daily job's look-up of drafts that are due an answer or a reminder.
create index post_drafts_due_idx on public.post_drafts (review_by) where status = 'pending_review';

alter table public.post_drafts enable row level security;
revoke all on table public.post_drafts from public, anon, authenticated, service_role;

-- Setting the switch ---------------------------------------------------------------------------------

create function public.set_campaign_drafts_required(campaign uuid, required boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  me uuid := public.current_user_id();
  k public.campaigns;
begin
  -- Only the owner, only while the campaign is a draft. Anyone else, a missing
  -- campaign and a campaign that has left draft all answer the same.
  select * into k from public.campaigns c
   where c.id = campaign and c.business_id = me and c.status = 'draft'
     for update;
  if k.id is null then
    raise exception 'no draft campaign with that id' using errcode = 'P0002';
  end if;
  if required and k.payment_model <> 'fixed' then
    raise exception 'drafts_not_available' using errcode = 'P0001';
  end if;
  update public.campaigns c set drafts_required = required where c.id = k.id;
end;
$$;

revoke all on function public.set_campaign_drafts_required(uuid, boolean) from public, anon;
grant execute on function public.set_campaign_drafts_required(uuid, boolean) to authenticated;

-- The gate -------------------------------------------------------------------------------------------------
-- A hire on a drafts-required campaign cannot send final work until one of its
-- own drafts is approved (by the business or by the three days passing). The
-- approved draft stays on record, so a final submission that is denied can be
-- resubmitted without a new draft.

create function public.submissions_require_draft()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
       select 1
         from public.engagements e
         join public.campaigns k on k.id = e.campaign_id
        where e.id = new.engagement_id and k.drafts_required
     )
     and not exists (
       select 1 from public.post_drafts d
        where d.engagement_id = new.engagement_id and d.status in ('approved', 'auto_approved')
     )
  then
    raise exception 'draft_not_approved' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger submissions_require_draft
  before insert on public.submissions
  for each row execute function public.submissions_require_draft();
