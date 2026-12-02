-- An admin can remove one attachment from a campaign
-- (20261206100300_remove_campaign_attachment.sql). Added in their own
-- migration because a new enum value can't be used in the transaction that
-- adds it.

alter type public.notification_kind add value 'campaign_attachment_removed';
alter type public.moderation_event_kind add value 'campaign_attachment_removed';
