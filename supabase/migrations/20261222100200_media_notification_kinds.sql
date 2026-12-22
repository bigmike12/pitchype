-- New notification and moderation kinds for stored videos (their own migration:
-- a new enum value can't be used in the transaction that adds it).
-- media_expiring: a stored video will be deleted on a date (to the people on it).
-- media_removed: it was deleted (after 90 days, or by an admin with a reason).
alter type public.notification_kind add value 'media_expiring';
alter type public.notification_kind add value 'media_removed';
alter type public.moderation_event_kind add value 'proof_video_removed';
