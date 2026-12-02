-- Notification kinds for Hypes (Creator Hub design §6.7, §7.4). In their own
-- migration because a new enum value can't be used in the transaction that
-- adds it; 20261207101300_hype_notifications sends them.

alter type public.notification_kind add value 'hype_received';
alter type public.notification_kind add value 'hype_reversed';
alter type public.notification_kind add value 'hype_debt_cleared';
