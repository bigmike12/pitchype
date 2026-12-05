-- An admin can remove a creator's Hub background (20261209100100), as with
-- covers: recorded in moderation_events and told to the creator. Added in
-- their own migration because a new enum value can't be used in the
-- transaction that adds it.

alter type public.moderation_event_kind add value 'hub_background_removed';
alter type public.notification_kind add value 'hub_background_removed';
