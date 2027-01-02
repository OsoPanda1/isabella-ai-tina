import type Stripe from "stripe";
import type { IsabellaPlanId } from "../subscription.server";
import { config } from "../config";
import { SUBSCRIPTION_CATALOG, getIntervalPrice, normalizePlanId, isBillingInterval, type CanonicalPlanId, type BillingInterval, type DurableSubscriptionStatus } from "./subscription-catalog";
import { upsertStripeSubscription } from "../repositories/subscription-billing-repository";
import { nodeRequire } from "../node-require";
import { claimWebhookEvent, markWebhookFailed, markWebhookProcessed } from "../economic-events";
import { createHash } from "node:crypto";

type StripeClient = Stripe | null;
type PriceObject = Stripe.Price;

export interface BillingAmount {
  label: string;
  amountCents: number;
  envVar: string;
}

export const STRIPE_CATALOG: Record<"plus" | "premium" | "vip" | "enterprise", BillingAmount> = {
  plus: { label: "Isabella Plus", amountCents: 1500, envVar: "STRIPE_PRICE_PLUS" },
  premium: { label: "Isabella Premium", amountCents: 2249, envVar: "STRIPE_PRICE_PREMIUM" },
  vip: { label: "Isabella VIP", amountCents: 3749, envVar: "STRIPE_PRICE_VIP" },
  enterprise: {
    label: "Isabella Enterprise",
    amountCents: 11250,
    envVar: "STRIPE_PRICE_ENTERPRISE",
  },
};

const PAID_PLANS: Array<keyof typeof STRIPE_CATALOG> = ["plus", "premium", "vip", "enterprise"];
let stripeClient: StripeClient = null;
let catalogReady = false;

export function getStripe(): StripeClient {
  if (stripeClient) return stripeClient;
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) return null;
  try {
    const StripeModule = nodeRequire("stripe") as unknown as new (
      apiKey: string,
      opts?: Record<string, unknown>,
    ) => NonNullable<StripeClient>;
    stripeClient = new StripeModule(secret, { apiVersion: "2024-06-20" });
  } catch {
    stripeClient = null;
  }
  return stripeClient;
}

export function stripeEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && getStripe());
}

function priceFromEnv(planId: keyof typeof STRIPE_CATALOG): PriceObject | null {
  const client = getStripe();
  if (!client) return null;
  const priceId = process.env[STRIPE_CATALOG[planId].envVar];
  return priceId ? ({ id: priceId } as PriceObject) : null;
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
      (remote.recurring?.interval_count ?? 1) === spec.stripeIntervalCount;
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
  catalogReady = true;
  return true;
}

export async function createStripeSubscriptionCheckout(input: {
  tenantId: string;
  userId: string;
  planId: CanonicalPlanId;
  interval: BillingInterval;
  quantity: number;
  idempotencyKey: string;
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
    if (base.protocol !== "https:" && cfg.NODE_ENV === "production") return null;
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
      allow_promotion_codes: true,
      automatic_tax: { enabled: cfg.STRIPE_AUTOMATIC_TAX_ENABLED === true },
      tax_id_collection: { enabled: true },
      payment_method_collection: "always",
      success_url: base.origin + "/billing?session_id={CHECKOUT_SESSION_ID}&checkout=success",
      cancel_url: base.origin + "/billing?checkout=cancelled",
    }, { idempotencyKey: input.idempotencyKey });
    return session.url ? { id: session.id, url: session.url } : null;
  } catch {
    return null;
  }
}

export async function createStripeCheckoutSession(
  planId: IsabellaPlanId,
  clientReferenceId: string,
  idempotencyKey?: string,
): Promise<{ url: string } | null> {
  const client = getStripe();
  if (!client || planId === "free" || planId === "custom" || !(planId in STRIPE_CATALOG))
    return null;
  if (!(await ensureStripeCatalog())) return null;
  const price = priceFromEnv(planId as keyof typeof STRIPE_CATALOG);
  if (!price) return null;

  const base =
    process.env.BILLING_CHECKOUT_BASE_URL ||
    process.env.VITE_PUBLIC_APP_URL ||
    "http://localhost:3000";
  const stableIdempotencyKey =
    idempotencyKey?.trim() ||
    `checkout:${createHash("sha256").update(`${clientReferenceId}:${planId}`).digest("hex")}`;
  try {
    const session = await client.checkout.sessions.create(
      {
        mode: "subscription",
        line_items: [{ price: price.id, quantity: 1 }],
        client_reference_id: clientReferenceId,
        metadata: { planId, userId: clientReferenceId },
        success_url: `${base}/billing/result?session_id={CHECKOUT_SESSION_ID}&status=success`,
        cancel_url: `${base}/billing/result?status=cancelled`,
        allow_promotion_codes: true,
        billing_address_collection: "auto",
        payment_method_collection: "if_required",
      },
      { idempotencyKey: stableIdempotencyKey },
    );
    return session.url ? { url: session.url } : null;
  } catch {
    return null;
  }
}

async function persistVerifiedStripeSubscription(subscription: Stripe.Subscription): Promise<void> {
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
  if (!expectedId || price.id !== expectedId || price.active !== true ||
      price.currency.toLowerCase() !== spec.currency || price.unit_amount !== spec.amountMinor ||
      price.recurring?.interval !== spec.stripeInterval ||
      (price.recurring?.interval_count ?? 1) !== spec.stripeIntervalCount) {
    throw new Error("SUBSCRIPTION_PRICE_BINDING_MISMATCH");
  }
  if (subscription.status === "active" || subscription.status === "trialing") {
    if (!metadata.termsVersion || !metadata.privacyVersion) throw new Error("SUBSCRIPTION_CONSENT_METADATA_MISSING");
  }
  const period = subscription as unknown as { current_period_start?: number; current_period_end?: number; canceled_at?: number | null; ended_at?: number | null };
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id ?? null;
  await upsertStripeSubscription({
    tenantId, userId, planId, billingInterval, status: subscription.status as DurableSubscriptionStatus,
    currency: price.currency.toLowerCase(), amountMinor: (price.unit_amount ?? 0) * (subscription.items.data[0]?.quantity ?? 1),
    quantity: subscription.items.data[0]?.quantity ?? 1, stripeCustomerId: customerId,
    stripeSubscriptionId: subscription.id, stripePriceId: price.id,
    currentPeriodStart: typeof period.current_period_start === "number" ? new Date(period.current_period_start * 1000) : null,
    currentPeriodEnd: typeof period.current_period_end === "number" ? new Date(period.current_period_end * 1000) : null,
    cancelAtPeriodEnd: subscription.cancel_at_period_end === true,
    canceledAt: typeof period.canceled_at === "number" ? new Date(period.canceled_at * 1000) : null,
    endedAt: typeof period.ended_at === "number" ? new Date(period.ended_at * 1000) : null,
  });
}

function stripeSubscriptionIdFromInvoice(value: unknown): string | null {
  const invoice = value as { subscription?: string | { id?: string } | null };
  if (typeof invoice?.subscription === "string") return invoice.subscription;
  if (invoice?.subscription && typeof invoice.subscription.id === "string") return invoice.subscription.id;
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
  if (claim.status === "duplicate" || claim.status === "in_progress") return { received: true };
  if (claim.status === "error") return { received: false, error: "webhook_claim_failed" };

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode !== "subscription" || typeof session.subscription !== "string") {
        throw new Error("CHECKOUT_SESSION_NOT_SUBSCRIPTION");
      }
      const subscription = await client.subscriptions.retrieve(session.subscription);
      if (session.client_reference_id && subscription.metadata.userId !== session.client_reference_id) {
        throw new Error("CHECKOUT_USER_BINDING_MISMATCH");
      }
      await persistVerifiedStripeSubscription(subscription);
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
        await persistVerifiedStripeSubscription(subscription);
      }
    }
    await markWebhookProcessed(claim.id);
    return { received: true };
  } catch {
    await markWebhookFailed(claim.id, "stripe_subscription_webhook_processing_failed").catch(() => undefined);
    return { received: false, error: "webhook_processing_failed" };
  }
}
