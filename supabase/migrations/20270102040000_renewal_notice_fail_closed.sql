-- Expand renewal queue state for safe cancellation when a legally timed notice cannot be confirmed.
BEGIN;
ALTER TABLE isabella_billing_renewal_notices
  DROP CONSTRAINT IF EXISTS isabella_billing_renewal_notices_status_check;
ALTER TABLE isabella_billing_renewal_notices
  ADD CONSTRAINT isabella_billing_renewal_notices_status_check
  CHECK (status IN ('pending','sent','failed','cancel_pending','cancelled'));
COMMIT;
