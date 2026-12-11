-- A creator is told when their connected account stops working
-- (20261211100400). Added in its own migration because a new enum value can't
-- be used in the transaction that adds it.

alter type public.notification_kind add value 'social_needs_reconnect';
