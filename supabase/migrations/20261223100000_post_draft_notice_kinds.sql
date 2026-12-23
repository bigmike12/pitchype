-- Notification kinds for approval before posting (spec §4.6). Enum values can't
-- be used in the migration that adds them, so they come first; the functions
-- that send them arrive in the post drafts migrations.
-- Invariants for the senders: each is emailed 'always', never goes to the
-- person who acted, and carries the facts engagement_id, campaign_id,
-- campaign_title and name (the other person), plus the ones named here.
--   draft_submitted          to the business, once per draft, with review_by
--   draft_reminder           to the business, once per draft, with review_by, when 2 days or less remain
--   draft_approved           to the creator, when the business approves
--   draft_changes_requested  to the creator, with reasons (a list of texts)
--   draft_auto_approved      to both, once, when the 3 days pass unanswered, with review_by
alter type public.notification_kind add value 'draft_submitted';
alter type public.notification_kind add value 'draft_reminder';
alter type public.notification_kind add value 'draft_approved';
alter type public.notification_kind add value 'draft_changes_requested';
alter type public.notification_kind add value 'draft_auto_approved';
