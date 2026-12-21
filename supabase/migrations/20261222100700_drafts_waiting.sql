-- Approval before posting, part 7: the business's "Needs you" list. Design:
-- docs/superpowers/specs/2026-12-20-post-approval-design.md.
--
-- Invariants:
--   * Read only. Nothing here writes data, changes a status or touches money.
--   * Only a business gets rows, and only its own: pending drafts on its own
--     hires that are still in_progress and unsettled. Everyone else (a creator,
--     an admin, a signed-out caller) gets an empty array, never an error, so
--     the answer says nothing about whose drafts exist.
--   * A draft whose answer-by time has passed is not waiting: it reads
--     auto_approved (the stored status can lag until the daily job), so it is
--     left out, as hire_post_drafts() reads it.
--   * A draft on a hire that is withdrawn, cancelled, refunded, settled,
--     disputed, submitted or denied is closed, so it is left out.
--   * Oldest answer-by first: the one that lapses soonest leads.

create function public.drafts_waiting_for_me()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(item order by review_by, draft_id), '[]'::jsonb)
    from (
      select jsonb_build_object(
               'engagement_id', e.id,
               'draft_id', p.id,
               'creator_name', public.display_name_of(e.creator_id),
               'campaign_title', k.title,
               'review_by', p.review_by) as item,
             p.review_by,
             p.id as draft_id
        from public.post_drafts p
        join public.engagements e on e.id = p.engagement_id
        join public.campaigns k on k.id = e.campaign_id
       where public.current_user_role() = 'business'
         and e.business_id = public.current_user_id()
         and e.status = 'in_progress'
         and e.settled_at is null
         and p.status = 'pending_review'
         and p.review_by > now()
    ) waiting;
$$;

revoke all on function public.drafts_waiting_for_me() from public, anon;
grant execute on function public.drafts_waiting_for_me() to authenticated;
