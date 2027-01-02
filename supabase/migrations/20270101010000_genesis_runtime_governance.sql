-- Genesis CAR / permit / audit / memory-lineage / outbox schema.
CREATE TABLE IF NOT EXISTS genesis_action_permits (
 id uuid PRIMARY KEY, tenant_id text NOT NULL, action_hash char(64) NOT NULL CHECK(action_hash ~ '^[a-f0-9]{64}$'),
 policy_hash char(64) NOT NULL CHECK(policy_hash ~ '^[a-f0-9]{64}$'), policy_epoch bigint NOT NULL CHECK(policy_epoch>=0),
 premises_hash char(64) NOT NULL CHECK(premises_hash ~ '^[a-f0-9]{64}$'), subject text NOT NULL,
 issued_at timestamptz NOT NULL, expires_at timestamptz NOT NULL CHECK(expires_at>issued_at),
 nonce uuid NOT NULL UNIQUE, signature text NOT NULL, consumed_at timestamptz, revoked_at timestamptz,
 CHECK(consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX IF NOT EXISTS genesis_action_permits_live_idx ON genesis_action_permits(expires_at) WHERE consumed_at IS NULL AND revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS genesis_audit_events (
 event_index bigserial PRIMARY KEY,event_id uuid NOT NULL UNIQUE,tenant_id text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 action_hash char(64) NOT NULL,policy_hash char(64) NOT NULL,verdict text NOT NULL CHECK(verdict IN('ALLOW','DENY','DEFER','NO_VERDICT')),
 reason text NOT NULL,output_hash char(64),previous_hash char(64) NOT NULL,event_hash char(64) NOT NULL UNIQUE,signer_id text,signature text
);
CREATE INDEX IF NOT EXISTS genesis_audit_action_idx ON genesis_audit_events(tenant_id,action_hash);
CREATE TABLE IF NOT EXISTS genesis_memory_lineage (
 id uuid PRIMARY KEY,tenant_id text NOT NULL,authority text NOT NULL CHECK(authority IN('SYSTEM_INTERNAL','TRUSTED_USER','UNTRUSTED_EXTERNAL')),
 content_hash char(64) NOT NULL,source_hash char(64) NOT NULL,parent_ids uuid[] NOT NULL DEFAULT '{}',lineage_hash char(64) NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS genesis_memory_lineage_tenant_idx ON genesis_memory_lineage(tenant_id,created_at DESC);
CREATE TABLE IF NOT EXISTS genesis_outbox (
 id uuid PRIMARY KEY,tenant_id text NOT NULL,idempotency_key text NOT NULL,action_hash char(64) NOT NULL,payload jsonb NOT NULL,
 state text NOT NULL CHECK(state IN('PENDING','DISPATCHING','DELIVERED','RETRYABLE','DEAD_LETTER')),attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),receipt jsonb,
 UNIQUE(tenant_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS genesis_outbox_dispatch_idx ON genesis_outbox(state,next_attempt_at) WHERE state IN('PENDING','RETRYABLE');

-- Tenant isolation is enforced in PostgreSQL, including for the table owner.
-- Application connections must use a non-superuser role and set app.tenant_id
-- transaction-locally before touching these tables.
ALTER TABLE genesis_action_permits ENABLE ROW LEVEL SECURITY;
ALTER TABLE genesis_action_permits FORCE ROW LEVEL SECURITY;
ALTER TABLE genesis_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE genesis_audit_events FORCE ROW LEVEL SECURITY;
ALTER TABLE genesis_memory_lineage ENABLE ROW LEVEL SECURITY;
ALTER TABLE genesis_memory_lineage FORCE ROW LEVEL SECURITY;
ALTER TABLE genesis_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE genesis_outbox FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS genesis_action_permits_tenant_isolation ON genesis_action_permits;
CREATE POLICY genesis_action_permits_tenant_isolation ON genesis_action_permits
 USING (tenant_id = current_setting('app.tenant_id', true))
 WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS genesis_audit_events_tenant_isolation ON genesis_audit_events;
CREATE POLICY genesis_audit_events_tenant_isolation ON genesis_audit_events
 USING (tenant_id = current_setting('app.tenant_id', true))
 WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS genesis_memory_lineage_tenant_isolation ON genesis_memory_lineage;
CREATE POLICY genesis_memory_lineage_tenant_isolation ON genesis_memory_lineage
 USING (tenant_id = current_setting('app.tenant_id', true))
 WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS genesis_outbox_tenant_isolation ON genesis_outbox;
CREATE POLICY genesis_outbox_tenant_isolation ON genesis_outbox
 USING (tenant_id = current_setting('app.tenant_id', true))
 WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
