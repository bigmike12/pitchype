-- Two admin decisions for hire ratings (20261205100300): hiding a rating and
-- showing it again. Added in their own migration because a new enum value
-- can't be used in the transaction that adds it.

alter type public.moderation_event_kind add value 'rating_hidden';
alter type public.moderation_event_kind add value 'rating_unhidden';
