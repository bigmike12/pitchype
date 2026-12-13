-- An admin can correct a connected verification that is wrong, and lift the
-- block that follows (20261213300200). Both are recorded in moderation_events
-- and told to the creator. Added in their own migration because a new enum
-- value can't be used in the transaction that adds it.

alter type public.moderation_event_kind add value 'connected_verification_corrected';
alter type public.moderation_event_kind add value 'connected_verification_restored';
alter type public.notification_kind add value 'connected_verification_corrected';
alter type public.notification_kind add value 'connected_verification_restored';
