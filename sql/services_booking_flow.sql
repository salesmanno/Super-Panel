-- Run once on the same MySQL database as the administration AND customer site.
-- TRUE: performed at the company address; FALSE: use the customer's submitted/profile address.
ALTER TABLE reservation_services
  ADD COLUMN requires_address BOOLEAN NOT NULL DEFAULT TRUE;
-- Existing service_bookings.status VARCHAR(20) supports pending/confirmed/cancelled.
-- Existing form_answers_json stores immutable submitted answers. Do not delete it.
