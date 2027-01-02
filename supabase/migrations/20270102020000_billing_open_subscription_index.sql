-- Reconcile the open-subscription uniqueness predicate with ended/unpaid subscriptions.
-- Allows a new purchase after payment recovery has expired, without permitting overlapping active subscriptions.
BEGIN;
DROP INDEX IF EXISTS isabella_one_open_subscription_per_user;
CREATE UNIQUE INDEX isabella_one_open_subscription_per_user
  ON isabella_subscriptions(tenant_id,user_id)
  WHERE status IN ('active','trialing','past_due','incomplete');
COMMIT;
