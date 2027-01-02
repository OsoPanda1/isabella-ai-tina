import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  config: vi.fn(),
  getStripe: vi.fn(),
  claimDueRenewalNotices: vi.fn(),
  claimOverdueRenewalCancellations: vi.fn(),
  markRenewalNotice: vi.fn(),
}));

vi.mock("../../src/lib/config", () => ({ config: mocks.config }));
vi.mock("../../src/lib/billing/stripe", () => ({ getStripe: mocks.getStripe }));
vi.mock("../../src/lib/repositories/subscription-billing-repository", () => ({
  claimDueRenewalNotices: mocks.claimDueRenewalNotices,
  claimOverdueRenewalCancellations: mocks.claimOverdueRenewalCancellations,
  markRenewalNotice: mocks.markRenewalNotice,
}));

import { dispatchDueRenewalNotices } from "../../src/lib/billing/renewal-notifications";

const overdueSubscription = {
  noticeId: "notice-test-1",
  tenantId: "tenant-test",
  userId: "user-test",
  planId: "plus" as const,
  billingInterval: "monthly" as const,
  amountMinor: 2300,
  currency: "usd",
  quantity: 1,
  stripeCustomerId: "cus_test",
  stripeSubscriptionId: "sub_test",
  currentPeriodEnd: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
};

describe("renewal notice fail-closed policy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.config.mockReturnValue({
      CRON_SECRET: "cron-secret-for-tests-0000000000000000",
      BILLING_WORKER_DATABASE_URL: "postgres://restricted-worker.invalid/test",
    });
    mocks.getStripe.mockReturnValue({
      subscriptions: {
        update: vi.fn().mockResolvedValue({ id: "sub_test", cancel_at_period_end: true }),
      },
      customers: { retrieve: vi.fn() },
    });
    mocks.claimOverdueRenewalCancellations.mockResolvedValue([overdueSubscription]);
    mocks.claimDueRenewalNotices.mockResolvedValue([]);
    mocks.markRenewalNotice.mockResolvedValue(undefined);
  });

  it("disables automatic renewal when the required five-day notice cannot be confirmed", async () => {
    const stripe = mocks.getStripe();
    const result = await dispatchDueRenewalNotices();

    expect(stripe.subscriptions.update).toHaveBeenCalledWith("sub_test", {
      cancel_at_period_end: true,
    });
    expect(mocks.markRenewalNotice).toHaveBeenCalledWith(expect.objectContaining({
      noticeId: "notice-test-1",
      tenantId: "tenant-test",
      status: "cancelled",
      error: "AUTO_RENEWAL_DISABLED_BECAUSE_FIVE_DAY_NOTICE_COULD_NOT_BE_CONFIRMED",
    }));
    expect(result.cancelled).toBe(1);
    expect(result.blocked).toBe("RENEWAL_NOTIFICATION_SERVICE_NOT_CONFIGURED");
    expect(mocks.claimDueRenewalNotices).not.toHaveBeenCalled();
  });

  it("fails closed before querying any subscriber if the isolated worker is not configured", async () => {
    mocks.config.mockReturnValue({});
    const result = await dispatchDueRenewalNotices();

    expect(result.blocked).toBe("RENEWAL_WORKER_NOT_CONFIGURED");
    expect(result.cancelled).toBe(0);
    expect(mocks.claimOverdueRenewalCancellations).not.toHaveBeenCalled();
    expect(mocks.getStripe).not.toHaveBeenCalled();
  });

  it("does not cancel a subscription when Stripe refuses the renewal update", async () => {
    const stripe = mocks.getStripe();
    stripe.subscriptions.update.mockRejectedValue(new Error("stripe unavailable"));

    const result = await dispatchDueRenewalNotices();

    expect(result.cancelled).toBe(0);
    expect(result.failed).toBe(1);
    expect(mocks.markRenewalNotice).toHaveBeenCalledWith(expect.objectContaining({
      status: "failed",
      error: "stripe unavailable",
    }));
  });
});
