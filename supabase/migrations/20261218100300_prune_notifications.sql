-- Prunes old notifications. Until now the table only grew.
--
-- What is deleted, and what never is (owner's decision 2026-12-18):
--   * read notifications 90 days after they happened;
--   * unread ones 180 days after, since someone who never opened the app
--     may still want to see them;
--   * never the money and dispute kinds, which a person may need as a record
--     of what happened to their funds (their ledger rows are separate and are
--     never touched either way);
--   * never one whose email is still waiting to go out (still queued and
--     under the 5 attempts the sender makes).
-- The two ages are mirrored in src/lib/notifications.ts (the page says them
-- out loud), so change them together.
--
-- Nothing else reads a notification row, so deleting one changes no money,
-- status or clock. Safe to run twice or late: it only deletes rows that are
-- already past their age. Realtime sends a DELETE for each, which the bell
-- ignores. Only the service role can call it (the daily review-deadlines job).

create function public.prune_notifications()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.notifications n
   where n.kind::text <> all (array[
           'hire_funded', 'funded_hire_cancelled', 'engagement_settled',
           'payment_stranded', 'payout_paid', 'payout_failed',
           'payout_rejected', 'payout_reversed', 'wallet_paid_out',
           'hype_received', 'hype_reversed', 'hype_debt_cleared',
           'dispute_opened', 'dispute_statement', 'dispute_withdrawn'
         ])
     and (
           (n.read_at is not null and n.occurred_at < now() - interval '90 days')
        or (n.read_at is null and n.occurred_at < now() - interval '180 days')
         )
     and not (n.emailed_at is null
              and n.email_due_at is not null
              and n.email_attempts < 5);
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.prune_notifications() from public, anon, authenticated;
grant execute on function public.prune_notifications() to service_role;
