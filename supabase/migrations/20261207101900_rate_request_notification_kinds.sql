-- Notification kinds for rate-card requests (design §5.3 in
-- docs/superpowers/specs/2026-12-03-rate-card-design.md). In their own
-- migration because a new enum value can't be used in the transaction that
-- adds it; 20261207102000_rate_card_requests and 20261207102100_accept_rate_request
-- send them. The facts never carry an email address.
--   rate_request_received  to the creator when a brand asks for a line
--   rate_request_accepted  to the brand, with the hire to pay for
--   rate_request_declined  to the brand, with the creator's reason if given
--   rate_request_lapsed    to the brand when five days pass unanswered

alter type public.notification_kind add value 'rate_request_received';
alter type public.notification_kind add value 'rate_request_accepted';
alter type public.notification_kind add value 'rate_request_declined';
alter type public.notification_kind add value 'rate_request_lapsed';
