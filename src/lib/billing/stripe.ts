import type Stripe from "stripe";
import type { IsabellaPlanId } from "../subscription.server";
import { config } from "../config";
import { SUBSCRIPTION_CATALOG, getIntervalPrice, normalizePlanId, isBillingInterval, type CanonicalPlanId, type BillingInterval, type DurableSubscriptionStatus } from "./subscription-catalog";
import { upsertStripeSubscription, releaseUserCheckoutLease } from "../repositories/subscription-billing-repository";
import { nodeRequire } from "../node-require";
import { claimWebhookEvent, markWebhookFailed, markWebhookProcessed } from "../economic-events";
import { createHash } from "node:crypto";

type StripeClient = Stripe | null;
let stripeClient: StripeClient = null;

export function getStripe(): StripeClient {
  if (stripeClient) return stripeClient;
  const secret = config().STRIPE_SECRET_KEY;
  if (!secret) return null;
  try {
    const StripeModule = nodeRequire("stripe") as unknown as new (
      apiKey: string,
      opts?: Record<string, unknown>,
    ) => NonNullable<StripeClient>;
    stripeClient = new StripeModule(secret, { apiVersion: "2024-06-20", timeout: 10000, maxNetworkRetries: 1 });
  } catch {
    stripeClient = null;
  }
  return stripeClient;
}

export function stripeEnabled(): boolean {
  return Boolean(config().STRIPE_SECRET_KEY && getStripe());
}

function configuredValue(key: string): string | undefined {
  const value = (config() as unknown as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export async function verifyCanonicalStripePrice(planId: CanonicalPlanId, interval: BillingInterval): Promise<boolean> {
  const spec = getIntervalPrice(planId, interval);
  if (!spec?.envVar) return false;
  const id = configuredValue(spec.envVar);
  const client = getStripe();
  if (!id || !client) return false;
  try {
    const remote = await client.prices.retrieve(id);
    return remote.active === true &&
      remote.currency.toLowerCase() === spec.currency &&
      remote.unit_amount === spec.amountMinor &&
      remote.recurring?.interval === spec.stripeInterval &&
      (remote.recurring?.interval_count ?? 1) === spec.stripeIntervalCount &&
      (!config().STRIPE_AUTOMATIC_TAX_ENABLED || remote.tax_behavior === "exclusive");
  } catch {
    return false;
  }
}

/** Verifies pre-created Stripe prices; normal customer requests never create products or prices. */
export async function ensureStripeCatalog(): Promise<boolean> {
  const required = SUBSCRIPTION_CATALOG.filter((plan) => plan.checkoutEnabled);
  for (const plan of required) {
    for (const interval of ["monthly", "quarterly", "annual"] as const) {
      if (!(await verifyCanonicalStripePrice(plan.id, interval))) return false;
    }
  }
  return true;
}

export async function createStripeSubscriptionCheckout(input: {
  tenantId: string;
  userId: string;
  planId: CanonicalPlanId;
  interval: BillingInterval;
  quantity: number;
  idempotencyKey: string;
  checkoutLeaseKey: string;
  termsVersion: string;
  privacyVersion: string;
}): Promise<{ id: string; url: string } | null> {
  const client = getStripe();
  if (!client || !SUBSCRIPTION_CATALOG.find((entry) => entry.id === input.planId)?.checkoutEnabled) return null;
  const spec = getIntervalPrice(input.planId, input.interval);
  if (!spec?.envVar || !(await verifyCanonicalStripePrice(input.planId, input.interval))) return null;
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > 500) return null;
  const priceId = configuredValue(spec.envVar);
  if (!priceId) return null;
  const cfg = config();
  let base: URL;
  try {
    base = new URL(cfg.BILLING_CHECKOUT_BASE_URL || cfg.PUBLIC_URL);
    if (base.protocol !== "https:" && (cfg.NODE_ENV === "production" || cfg.ISABELLA_RUNTIME_MODE === "staging" || cfg.ISABELLA_RUNTIME_MODE === "production")) return null;
  } catch {
    return null;
  }
  const metadata = {
    tenantId: input.tenantId,
    userId: input.userId,
    planId: input.planId,
    billingInterval: input.interval,
    termsVersion: input.termsVersion,
    privacyVersion: input.privacyVersion,
    checkoutLeaseKey: input.checkoutLeaseKey,
    billingPolicyVersion: "ISABELLA-BILLING-POLICY-1.0.0",
  };
  try {
    const session = await client.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: input.quantity }],
      client_reference_id: input.userId,
      metadata,
      subscription_data: { metadata },
      billing_address_collection: "required",
      automatic_tax: { enabled: cfg.STRIPE_AUTOMATIC_TAX_ENABLED === true },
      tax_id_collection: { enabled: true },
      payment_method_collection: "always",
      expires_at: Math.floor(Date.now() / 1000) + 2100,
      success_url: base.origin + "/billing?session_id={CHECKOUT_SESSION_ID}&checkout=success",
      cancel_url: base.origin + "/billing?checkout=cancelled",
    }, { idempotencyKey: input.idempotencyKey });
    return session.url ? { id: session.id, url: session.url } : null;
  } catch {
    return null;
  }
}

/**
 * Legacy API intentionally fails closed because its signature has no billing interval
 * or explicit renewal-consent evidence. Use createSubscriptionCheckout instead.
 */
export async function createStripeCheckoutSession(
  _planId: IsabellaPlanId,
  _clientReferenceId: string,
  _idempotencyKey?: string,
): Promise<{ url: string } | null> {
  return null;
}

async function persistVerifiedStripeSubscription(subscription: Stripe.Subscription, statusOverride?: DurableSubscriptionStatus): Promise<void> {
  const client = getStripe();
  if (!client) throw new Error("STRIPE_UNAVAILABLE");
  const metadata = subscription.metadata ?? {};
  const tenantId = metadata.tenantId?.trim();
  const userId = metadata.userId?.trim();
  const planId = normalizePlanId(metadata.planId);
  const intervalValue = metadata.billingInterval;
  if (!tenantId || !userId || !isBillingInterval(intervalValue) || !["plus", "devs", "vip"].includes(planId)) {
    throw new Error("SUBSCRIPTION_METADATA_INVALID");
  }
  const billingInterval: BillingInterval = intervalValue;
  const price = subscription.items.data[0]?.price;
  const spec = getIntervalPrice(planId, billingInterval);
  if (!price || !spec?.envVar) throw new Error("SUBSCRIPTION_PRICE_UNSUPPORTED");
  const expectedId = configuredValue(spec.envVar);
  if (!expectedId || price.id !== expectedId ||
      price.currency.toLowerCase() !== spec.currency || price.unit_amount !== spec.amountMinor ||
      price.recurring?.interval !== spec.stripeInterval ||
      (price.recurring?.interval_count ?? 1) !== spec.stripeIntervalCount) {
    throw new Error("SUBSCRIPTION_PRICE_BINDING_MISMATCH");
  }
  if (subscription.status === "active" || subscription.status === "trialing") {
    if (!metadata.termsVersion || !metadata.privacyVersion) throw new Error("SUBSCRIPTION_CONSENT_METADATA_MISSING");
  }
  // Stripe API versions before Basil expose billing periods on Subscription;
  // Basil and later expose them on each SubscriptionItem. Support both shapes
  // so webhook version upgrades cannot silently revoke paid access.
  const legacyPeriod = subscription as unknown as {
    current_period_start?: number;
    current_period_end?: number;
    canceled_at?: number | null;
    ended_at?: number | null;
  };
  const primaryItem = subscription.items.data[0] as unknown as {
    current_period_start?: number;
    current_period_end?: number;
  } | undefined;
  const periodStart = primaryItem?.current_period_start ?? legacyPeriod.current_period_start;
  const periodEnd = primaryItem?.current_period_end ?? legacyPeriod.current_period_end;
  const effectiveStatus = statusOverride ?? subscription.status;
  if ((effectiveStatus === "active" || effectiveStatus === "trialing") && typeof periodEnd !== "number") {
    throw new Error("SUBSCRIPTION_BILLING_PERIOD_MISSING");
  }
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id ?? null;
  await upsertStripeSubscription({
    tenantId, userId, planId, billingInterval, status: effectiveStatus as DurableSubscriptionStatus,
    currency: price.currency.toLowerCase(), amountMinor: (price.unit_amount ?? 0) * (subscription.items.data[0]?.quantity ?? 1),
    quantity: subscription.items.data[0]?.quantity ?? 1, stripeCustomerId: customerId,
    stripeSubscriptionId: subscription.id, stripePriceId: price.id,
    currentPeriodStart: typeof periodStart === "number" ? new Date(periodStart * 1000) : null,
    currentPeriodEnd: typeof periodEnd === "number" ? new Date(periodEnd * 1000) : null,
    cancelAtPeriodEnd: subscription.cancel_at_period_end === true,
    canceledAt: typeof legacyPeriod.canceled_at === "number" ? new Date(legacyPeriod.canceled_at * 1000) : null,
    endedAt: typeof legacyPeriod.ended_at === "number" ? new Date(legacyPeriod.ended_at * 1000) : null,
    pastDueSince: effectiveStatus === "past_due" ? new Date() : null,
  });
}

async function releaseLeaseFromCheckoutMetadata(metadata: Record<string, string> | null | undefined): Promise<void> {
  const tenantId = metadata?.tenantId;
  const userId = metadata?.userId;
  const checkoutLeaseKey = metadata?.checkoutLeaseKey;
  if (!tenantId || !userId || !checkoutLeaseKey) return;
  await releaseUserCheckoutLease({ tenantId, userId, idempotencyKey: checkoutLeaseKey });
}

function stripeSubscriptionIdFromInvoice(value: unknown): string | null {
  const invoice = value as {
    subscription?: string | { id?: string } | null;
    parent?: {
      subscription_details?: { subscription?: string | { id?: string } | null } | null;
    } | null;
    lines?: {
      data?: Array<{
        parent?: {
          subscription_item_details?: { subscription?: string | { id?: string } | null } | null;
        } | null;
      }>;
    };
  };
  const candidates = [
    invoice?.subscription,
    invoice?.parent?.subscription_details?.subscription,
    ...(invoice?.lines?.data ?? []).map((line) => line.parent?.subscription_item_details?.subscription),
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.startsWith("sub_")) return candidate;
    if (candidate && typeof candidate === "object" && typeof candidate.id === "string" && candidate.id.startsWith("sub_")) return candidate.id;
  }
  return null;
}

export async function handleStripeWebhook(
  rawBody: string | Buffer,
  signature: string,
): Promise<{ received: boolean; error?: string }> {
  const client = getStripe();
  if (!client) return { received: false, error: "stripe_not_configured" };
  const webhookSecret = config().STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) return { received: false, error: "STRIPE_WEBHOOK_SECRET_NOT_CONFIGURED" };

  let event: Stripe.Event;
  try {
    event = client.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch {
    return { received: false, error: "webhook_signature_invalid" };
  }

  const claim = await claimWebhookEvent({
    provider: "stripe", providerEventId: event.id, eventType: event.type,
    payloadHash: createHash("sha256").update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody)).digest("hex"),
  });
  if (claim.status === "duplicate") return { received: true };
  if (claim.status === "in_progress") return { received: false, error: "webhook_in_progress" };
  if (claim.status === "error") return { received: false, error: "webhook_claim_failed" };

  try {
    if (event.type === "checkout.session.expired") {
      const session = event.data.object as Stripe.Checkout.Session;
      await releaseLeaseFromCheckoutMetadata(session.metadata);
    } else if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode !== "subscription" || typeof session.subscription !== "string") {
        throw new Error("CHECKOUT_SESSION_NOT_SUBSCRIPTION");
      }
      const subscription = await client.subscriptions.retrieve(session.subscription);
      if (session.client_reference_id && subscription.metadata.userId !== session.client_reference_id) {
        throw new Error("CHECKOUT_USER_BINDING_MISMATCH");
      }
      await persistVerifiedStripeSubscription(subscription);
      await releaseLeaseFromCheckoutMetadata(subscription.metadata);
    } else if (
      event.type === "customer.subscription.created" ||
      event.type === "customer.subscription.updated" ||
      event.type === "customer.subscription.deleted"
    ) {
      await persistVerifiedStripeSubscription(event.data.object as Stripe.Subscription);
    } else if (
      event.type === "invoice.paid" ||
      event.type === "invoice.payment_succeeded" ||
      event.type === "invoice.payment_failed" ||
      event.type === "invoice.payment_action_required"
    ) {
      const subscriptionId = stripeSubscriptionIdFromInvoice(event.data.object);
      if (subscriptionId) {
        const subscription = await client.subscriptions.retrieve(subscriptionId);
        const forcePastDue = event.type === "invoice.payment_failed" || event.type === "invoice.payment_action_required";
        await persistVerifiedStripeSubscription(subscription, forcePastDue ? "past_due" : undefined);
      }
    }
    await markWebhookProcessed(claim.id);
    return { received: true };
  } catch {
    await markWebhookFailed(claim.id, "stripe_subscription_webhook_processing_failed").catch(() => undefined);
    return { received: false, error: "webhook_processing_failed" };
  }
}
