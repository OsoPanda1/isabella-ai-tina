-- Add an atomic per-account checkout lease so concurrent requests with different
-- idempotency keys cannot create multiple live Stripe Checkout Sessions.
BEGIN;
CREATE TABLE IF NOT EXISTS isabella_checkout_leases (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  idempotency_key text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX IF NOT EXISTS isabella_checkout_leases_expiry_idx
  ON isabella_checkout_leases(expires_at);
ALTER TABLE isabella_checkout_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE isabella_checkout_leases FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS isabella_checkout_leases_tenant_policy ON isabella_checkout_leases;
CREATE POLICY isabella_checkout_leases_tenant_policy ON isabella_checkout_leases
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
COMMIT;
