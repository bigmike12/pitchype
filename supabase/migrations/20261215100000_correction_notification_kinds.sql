-- Notification kinds for the money correction tool. Enum values can't be used
-- in the migration that adds them, so they come first, on their own.
--   payout_reversed  to the creator, when Paystack reversed a transfer that was marked paid
--   wallet_paid_out  to the business, when an admin paid its wallet balance out to its bank by hand
alter type public.notification_kind add value 'payout_reversed';
alter type public.notification_kind add value 'wallet_paid_out';
