-- The moderation record for deleting a creator's social figures
-- (docs/app-review-audit.md §3, §9.2). Its own migration: a new enum value
-- can't be used in the same transaction that adds it.

alter type public.moderation_event_kind add value 'social_data_purged';
