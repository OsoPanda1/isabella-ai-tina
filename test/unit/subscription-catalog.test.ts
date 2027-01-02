import { describe, expect, it } from "vitest";
import {
  SUBSCRIPTION_CATALOG,
  amountFor,
  getIntervalPrice,
  getSubscriptionPlan,
  isPaidPlan,
  isBillingInterval,
  normalizePlanId,
} from "../../src/lib/billing/subscription-catalog";
import { SubscriptionCheckoutSchema } from "../../src/lib/billing/subscription-service";

describe("canonical Isabella subscription catalog", () => {
  it("exposes exactly the six canonical tiers", () => {
    expect(SUBSCRIPTION_CATALOG.map((plan) => plan.id)).toEqual([
      "free", "plus", "devs", "vip", "enterprise", "custom",
    ]);
  });

  it("defines monthly, quarterly, and annual amounts in integer minor units", () => {
    expect(amountFor("plus", "monthly")).toBe(2300);
    expect(amountFor("plus", "quarterly")).toBe(6900);
    expect(amountFor("plus", "annual")).toBe(23000);
    expect(amountFor("devs", "monthly")).toBe(2875);
    expect(amountFor("devs", "quarterly")).toBe(8625);
    expect(amountFor("devs", "annual")).toBe(27600);
    expect(amountFor("vip", "monthly")).toBe(11500);
    expect(amountFor("vip", "quarterly")).toBe(34500);
    expect(amountFor("vip", "annual")).toBe(138000);
  });

  it("uses three-month Stripe intervals for quarterly billing and yearly intervals for annual billing", () => {
    expect(getIntervalPrice("plus", "quarterly")).toMatchObject({ stripeInterval: "month", stripeIntervalCount: 3 });
    expect(getIntervalPrice("devs", "annual")).toMatchObject({ stripeInterval: "year", stripeIntervalCount: 1 });
    expect(getIntervalPrice("vip", "monthly")).toMatchObject({ stripeInterval: "month", stripeIntervalCount: 1 });
  });

  it("keeps Enterprise and Custom disabled for checkout until their commercial workflows exist", () => {
    expect(getSubscriptionPlan("enterprise").checkoutEnabled).toBe(false);
    expect(getSubscriptionPlan("custom").checkoutEnabled).toBe(false);
    expect(getSubscriptionPlan("enterprise").unit).toBe("seat");
    expect(getSubscriptionPlan("custom").unit).toBe("contract");
  });

  it("normalizes the old Premium identifier to Devs without granting an unknown plan", () => {
    expect(normalizePlanId("premium")).toBe("devs");
    expect(normalizePlanId("not-a-plan")).toBe("free");
    expect(isPaidPlan("devs")).toBe(true);
    expect(isPaidPlan("enterprise")).toBe(false);
  });

  it("accepts only explicit recurring-consent checkout requests", () => {
    const valid = {
      planId: "plus",
      billingInterval: "monthly",
      autoRenewalConsent: true,
      termsVersion: "MX-SUBSCRIPTIONS-2027-01-v1",
      privacyVersion: "BILLING-PRIVACY-2027-01-v1",
      idempotencyKey: "checkout-request-0001",
    };
    expect(SubscriptionCheckoutSchema.safeParse(valid).success).toBe(true);
    expect(SubscriptionCheckoutSchema.safeParse({ ...valid, autoRenewalConsent: false }).success).toBe(false);
    expect(SubscriptionCheckoutSchema.safeParse({ ...valid, billingInterval: "yearly" }).success).toBe(false);
    expect(SubscriptionCheckoutSchema.safeParse({ ...valid, amountMinor: 100 }).success).toBe(false);
    expect(SubscriptionCheckoutSchema.safeParse({ ...valid, planId: "enterprise" }).success).toBe(false);
  });

  it("recognizes only the canonical interval set", () => {
    expect(isBillingInterval("monthly")).toBe(true);
    expect(isBillingInterval("quarterly")).toBe(true);
    expect(isBillingInterval("annual")).toBe(true);
    expect(isBillingInterval("yearly")).toBe(false);
  });
});
