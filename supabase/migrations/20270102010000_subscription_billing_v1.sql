-- Isabella subscription authority v1. Stripe webhooks are the only external payment authority.
CREATE TABLE IF NOT EXISTS isabella_subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id text NOT NULL,user_id text NOT NULL,
 plan_id text NOT NULL CHECK(plan_id IN ('free','plus','devs','premium','vip','enterprise','custom')),
 billing_interval text NOT NULL CHECK(billing_interval IN ('monthly','quarterly','annual')),
 status text NOT NULL CHECK(status IN ('incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused')),
 currency char(3) NOT NULL DEFAULT 'usd',amount_minor bigint NOT NULL CHECK(amount_minor>=0),
 quantity integer NOT NULL DEFAULT 1 CHECK(quantity>=1 AND quantity<=500),stripe_customer_id text,
 stripe_subscription_id text NOT NULL UNIQUE,stripe_price_id text NOT NULL,current_period_start timestamptz,
 current_period_end timestamptz,cancel_at_period_end boolean NOT NULL DEFAULT false,canceled_at timestamptz,ended_at timestamptz,past_due_since timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT subscription_period_valid CHECK(current_period_end IS NULL OR current_period_start IS NULL OR current_period_end>current_period_start)
);
CREATE INDEX IF NOT EXISTS isabella_subscriptions_tenant_user_idx ON isabella_subscriptions(tenant_id,user_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS isabella_subscriptions_renewal_idx ON isabella_subscriptions(status,current_period_end) WHERE status IN ('active','trialing') AND cancel_at_period_end=false;
CREATE UNIQUE INDEX IF NOT EXISTS isabella_one_open_subscription_per_user ON isabella_subscriptions(tenant_id,user_id) WHERE status IN ('active','trialing','past_due','incomplete');

CREATE TABLE IF NOT EXISTS isabella_subscription_consents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id text NOT NULL,user_id text NOT NULL,
 plan_id text NOT NULL CHECK(plan_id IN ('free','plus','devs','premium','vip','enterprise','custom')),
 billing_interval text NOT NULL CHECK(billing_interval IN ('monthly','quarterly','annual')),
 amount_minor bigint NOT NULL CHECK(amount_minor>=0),currency char(3) NOT NULL DEFAULT 'usd',
 quantity integer NOT NULL DEFAULT 1 CHECK(quantity>=1 AND quantity<=500),terms_version text NOT NULL,privacy_version text NOT NULL,
 consent_ip_hash char(64),consent_user_agent_hash char(64),
 consent_type text NOT NULL CHECK(consent_type IN ('checkout_auto_renewal','cancel_requested','cancel_confirmed','refund_requested','renewal_notice')),
 idempotency_key text NOT NULL,accepted_at timestamptz NOT NULL DEFAULT now(),UNIQUE(tenant_id,user_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS isabella_subscription_consents_audit_idx ON isabella_subscription_consents(tenant_id,user_id,accepted_at DESC);

CREATE TABLE IF NOT EXISTS isabella_billing_renewal_notices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id text NOT NULL,user_id text NOT NULL,stripe_subscription_id text NOT NULL,
 period_end timestamptz NOT NULL,status text NOT NULL CHECK(status IN ('pending','sent','failed','cancel_pending','cancelled')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),last_error text,created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),sent_at timestamptz,UNIQUE(stripe_subscription_id,period_end)
);
CREATE INDEX IF NOT EXISTS isabella_billing_renewal_notices_due_idx ON isabella_billing_renewal_notices(status,updated_at);
CREATE TABLE IF NOT EXISTS subscription_plans(user_id text PRIMARY KEY,plan_id text NOT NULL DEFAULT 'free',updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS isabella_checkout_leases (
 tenant_id text NOT NULL,user_id text NOT NULL,idempotency_key text NOT NULL,
 expires_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,user_id)
);
CREATE INDEX IF NOT EXISTS isabella_checkout_leases_expiry_idx ON isabella_checkout_leases(expires_at);

ALTER TABLE isabella_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE isabella_subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE isabella_subscription_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE isabella_subscription_consents FORCE ROW LEVEL SECURITY;
ALTER TABLE isabella_billing_renewal_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE isabella_billing_renewal_notices FORCE ROW LEVEL SECURITY;
ALTER TABLE isabella_checkout_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE isabella_checkout_leases FORCE ROW LEVEL SECURITY;

-- The cross-tenant renewal worker has a distinct, restricted NOLOGIN role.
-- Provision its separate login via the platform secret manager; never grant this
-- role to the normal web application database principal.
DO $worker_role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'isabella_billing_worker') THEN
    EXECUTE 'CREATE ROLE isabella_billing_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION';
  END IF;
END $worker_role$;
GRANT USAGE ON SCHEMA public TO isabella_billing_worker;
GRANT SELECT ON isabella_subscriptions TO isabella_billing_worker;
GRANT SELECT, INSERT, UPDATE ON isabella_billing_renewal_notices TO isabella_billing_worker;

DROP POLICY IF EXISTS isabella_subscriptions_tenant_policy ON isabella_subscriptions;
CREATE POLICY isabella_subscriptions_tenant_policy ON isabella_subscriptions
 USING (tenant_id = current_setting('app.tenant_id', true) OR current_user = 'isabella_billing_worker')
 WITH CHECK (tenant_id = current_setting('app.tenant_id', true) OR current_user = 'isabella_billing_worker');
DROP POLICY IF EXISTS isabella_subscription_consents_tenant_policy ON isabella_subscription_consents;
CREATE POLICY isabella_subscription_consents_tenant_policy ON isabella_subscription_consents
 USING (tenant_id = current_setting('app.tenant_id', true))
 WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS isabella_billing_renewal_notices_tenant_policy ON isabella_billing_renewal_notices;
CREATE POLICY isabella_billing_renewal_notices_tenant_policy ON isabella_billing_renewal_notices
 USING (tenant_id = current_setting('app.tenant_id', true) OR current_user = 'isabella_billing_worker')
 WITH CHECK (tenant_id = current_setting('app.tenant_id', true) OR current_user = 'isabella_billing_worker');
DROP POLICY IF EXISTS isabella_checkout_leases_tenant_policy ON isabella_checkout_leases;
CREATE POLICY isabella_checkout_leases_tenant_policy ON isabella_checkout_leases
 USING (tenant_id = current_setting('app.tenant_id', true))
 WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

