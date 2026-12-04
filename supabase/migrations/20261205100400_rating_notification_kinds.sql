-- The hire rating notices (20261205100500): asked to rate, a rating you
-- received is visible, a reply to your rating, and an admin hid a rating.
-- Added in their own migration because a new enum value can't be used in the
-- transaction that adds it.

alter type public.notification_kind add value 'rating_requested';
alter type public.notification_kind add value 'rating_revealed';
alter type public.notification_kind add value 'rating_reply';
alter type public.notification_kind add value 'rating_hidden';
