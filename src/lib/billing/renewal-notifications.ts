import { createHash, createHmac } from "node:crypto";
import { config } from "../config";
import { claimDueRenewalNotices, markRenewalNotice, type DueRenewalNotice } from "../repositories/subscription-billing-repository";
import { getStripe } from "./stripe";
import { getSubscriptionPlan } from "./subscription-catalog";

function signBody(secret: string, timestamp: string, body: string): string {
  return createHmac("sha256", secret).update(timestamp + "." + body, "utf8").digest("hex");
}
function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function formatAmount(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency", currency: currency.toUpperCase(), minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}
function billingManageUrl(): string | null {
  const cfg = config();
  try {
    const url = new URL("/billing", cfg.BILLING_CHECKOUT_BASE_URL || cfg.PUBLIC_URL);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}
async function sendRenewalEmail(input: {
  apiKey: string; from: string; replyTo?: string; to: string; subject: string; text: string; html: string; idempotencyKey: string;
}): Promise<void> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + input.apiKey,
      "Content-Type": "application/json",
      "Idempotency-Key": input.idempotencyKey,
    },
    body: JSON.stringify({
      from: input.from,
      to: [input.to],
      subject: input.subject,
      text: input.text,
      html: input.html,
      ...(input.replyTo ? { reply_to: input.replyTo } : {}),
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("RESEND_HTTP_" + response.status);
}
async function sendSignedNotificationWebhook(input: { notice: DueRenewalNotice; email: string; payload: string; cfg: ReturnType<typeof config> }): Promise<void> {
  const { cfg } = input;
  if (!cfg.BILLING_NOTIFICATION_WEBHOOK_URL || !cfg.BILLING_NOTIFICATION_WEBHOOK_SECRET) throw new Error("NOTIFICATION_PROVIDER_NOT_CONFIGURED");
  const timestamp = String(Math.floor(Date.now() / 1000));
  const response = await fetch(cfg.BILLING_NOTIFICATION_WEBHOOK_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-isabella-billing-timestamp": timestamp,
      "x-isabella-billing-signature": signBody(cfg.BILLING_NOTIFICATION_WEBHOOK_SECRET, timestamp, input.payload),
      "idempotency-key": "renewal:" + input.notice.stripeSubscriptionId + ":" + input.notice.currentPeriodEnd,
    },
    body: input.payload,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("NOTIFICATION_PROVIDER_HTTP_" + response.status);
}

export interface RenewalDispatchResult {
  attempted: number;
  sent: number;
  failed: number;
  blocked?: string;
}
export async function dispatchDueRenewalNotices(): Promise<RenewalDispatchResult> {
  const cfg = config();
  const hasResend = Boolean(cfg.RESEND_API_KEY && cfg.BILLING_FROM_EMAIL);
  const hasWebhook = Boolean(cfg.BILLING_NOTIFICATION_WEBHOOK_URL && cfg.BILLING_NOTIFICATION_WEBHOOK_SECRET);
  if (!(cfg.CRON_SECRET || cfg.BILLING_CRON_TOKEN) || !cfg.BILLING_WORKER_DATABASE_URL || (!hasResend && !hasWebhook)) {
    return { attempted: 0, sent: 0, failed: 0, blocked: "RENEWAL_NOTIFICATION_SERVICE_NOT_CONFIGURED" };
  }
  const stripe = getStripe();
  if (!stripe) return { attempted: 0, sent: 0, failed: 0, blocked: "STRIPE_UNAVAILABLE" };
  let notices: DueRenewalNotice[];
  try {
    notices = await claimDueRenewalNotices();
  } catch {
    return { attempted: 0, sent: 0, failed: 0, blocked: "RENEWAL_QUEUE_UNAVAILABLE" };
  }
  let sent = 0;
  let failed = 0;
  for (const notice of notices) {
    try {
      const customer = await stripe.customers.retrieve(notice.stripeCustomerId);
      const customerData = customer as { deleted?: boolean; email?: string | null };
      if (customerData.deleted || !customerData.email) throw new Error("STRIPE_CUSTOMER_EMAIL_UNAVAILABLE");
      const plan = getSubscriptionPlan(notice.planId);
      const manageUrl = billingManageUrl();
      if (!manageUrl) throw new Error("BILLING_MANAGE_URL_NOT_CONFIGURED");
      const amount = formatAmount(notice.amountMinor, notice.currency);
      const renewalDate = new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeStyle: "short", timeZone: "America/Mexico_City" }).format(new Date(notice.currentPeriodEnd));
      const subject = "Aviso de renovación de Isabella Genesis";
      const text = [
        "Tu suscripción a " + plan.name + " está programada para renovarse.",
        "Importe previsto: " + amount + " " + notice.billingInterval + ".",
        "Fecha prevista de renovación: " + renewalDate + " (hora de Ciudad de México).",
        "Puedes revisar o cancelar la renovación en: " + manageUrl,
        "Este aviso se envía con anticipación a la fecha prevista del cobro. Si ya cancelaste, revisa el estado en tu cuenta.",
      ].join("\n\n");
      const html = "<p>Tu suscripción a <strong>" + escapeHtml(plan.name) + "</strong> está programada para renovarse.</p>" +
        "<p><strong>Importe previsto:</strong> " + escapeHtml(amount) + " " + escapeHtml(notice.billingInterval) + ".</p>" +
        "<p><strong>Fecha prevista:</strong> " + escapeHtml(renewalDate) + " (hora de Ciudad de México).</p>" +
        "<p>Revisa tu suscripción o cancela la renovación desde <a href=\"" + escapeHtml(manageUrl) + "\">tu cuenta de Isabella Genesis</a>.</p>" +
        "<p>El importe final puede incluir impuestos aplicables. Si ya cancelaste, revisa el estado de tu cuenta.</p>";
      const payload = JSON.stringify({
        event: "isabella.subscription.renewal_notice",
        noticeId: notice.noticeId,
        tenantId: notice.tenantId,
        userId: notice.userId,
        email: customerData.email,
        planId: notice.planId,
        planName: plan.name,
        billingInterval: notice.billingInterval,
        currency: notice.currency,
        amountMinor: notice.amountMinor,
        quantity: notice.quantity,
        renewalAt: notice.currentPeriodEnd,
        cancellationPath: "/billing",
        policyVersion: "ISABELLA-BILLING-POLICY-1.0.0",
      });
      if (hasResend) {
        const idempotencyKey = "renewal-" + createHash("sha256")
          .update(notice.stripeSubscriptionId + ":" + notice.currentPeriodEnd)
          .digest("hex");
        await sendRenewalEmail({
          apiKey: cfg.RESEND_API_KEY!,
          from: cfg.BILLING_FROM_EMAIL!,
          replyTo: cfg.BILLING_REPLY_TO_EMAIL || undefined,
          to: customerData.email,
          subject,
          text,
          html,
          idempotencyKey,
        });
      } else {
        await sendSignedNotificationWebhook({ notice, email: customerData.email, payload, cfg });
      }
      await markRenewalNotice({ noticeId: notice.noticeId, tenantId: notice.tenantId, status: "sent" });
      sent++;
    } catch (error) {
      await markRenewalNotice({
        noticeId: notice.noticeId,
        tenantId: notice.tenantId,
        status: "failed",
        error: error instanceof Error ? error.message : "NOTIFICATION_FAILED",
      }).catch(() => undefined);
      failed++;
    }
  }
  return { attempted: notices.length, sent, failed };
}
