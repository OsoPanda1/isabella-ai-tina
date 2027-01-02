import { z } from "zod";
import { createHash } from "node:crypto";
import { config } from "../config";
import { billingRequestHash } from "../billing-guard";
import { reserveCheckoutIdempotency, completeCheckoutIdempotency, releaseCheckoutIdempotency } from "../repositories/billing-security-repository";
import { getEffectiveSubscriptionPlan, hasOpenSubscription, getSubscriptionForUser, recordSubscriptionConsent, setSubscriptionCancellation, claimUserCheckoutLease, releaseUserCheckoutLease } from "../repositories/subscription-billing-repository";
import { getIntervalPrice, getSubscriptionPlan, isBillingInterval, isPaidPlan, normalizePlanId, SUBSCRIPTION_TERMS_VERSION, BILLING_PRIVACY_VERSION, type BillingInterval, type CanonicalPlanId } from "./subscription-catalog";
import { createStripeSubscriptionCheckout, getStripe } from "./stripe";

export const SubscriptionCheckoutSchema = z.object({
  planId: z.enum(["plus", "devs", "vip"]),
  billingInterval: z.enum(["monthly", "quarterly", "annual"]),
  autoRenewalConsent: z.literal(true),
  termsVersion: z.string().min(1).max(64),
  privacyVersion: z.string().min(1).max(64),
  idempotencyKey: z.string().min(8).max(128),
}).strict();

export class SubscriptionServiceError extends Error {
  constructor(readonly code:string,readonly status:number,message=code){super(message);this.name="SubscriptionServiceError"}
}
export interface CheckoutInput {
  tenantId:string;userId:string;planId:CanonicalPlanId;interval:BillingInterval;idempotencyKey:string;
  acceptAutoRenewal:boolean;termsVersion:string;privacyVersion:string;quantity?:number;ip?:string|null;userAgent?:string|null;
}
const hashNullable=(value:string|null|undefined)=>value?createHash("sha256").update(value).digest("hex"):null;
const isValidEmail=(value:unknown):value is string=>{
  if(typeof value!=="string"||value!==value.trim()||value.includes(" "))return false;
  const at=value.indexOf("@");
  const domain=value.slice(at+1);
  return at>0&&at===value.lastIndexOf("@")&&domain.length>=3&&domain.includes(".")&&!domain.startsWith(".")&&!domain.endsWith(".");
};
function productionLike():boolean {
  const cfg=config();
  return cfg.NODE_ENV==="production"||cfg.ISABELLA_RUNTIME_MODE==="production"||cfg.ISABELLA_RUNTIME_MODE==="staging";
}
export function subscriptionCheckoutReadiness(
  planId: CanonicalPlanId,
  interval: BillingInterval,
): { ready: boolean; code?: string } {
  const plan = getSubscriptionPlan(planId);
  if (!plan.checkoutEnabled || !isPaidPlan(planId)) {
    return { ready: false, code: "PLAN_REQUIRES_COMMERCIAL_ACTIVATION" };
  }

  const price = getIntervalPrice(planId, interval);
  if (!price?.envVar) return { ready: false, code: "PRICE_NOT_CONFIGURED" };

  const cfg = config();
  if (!String(cfg[price.envVar as keyof typeof cfg] ?? "").trim()) {
    return { ready: false, code: "STRIPE_PRICE_NOT_CONFIGURED" };
  }
  if (!cfg.STRIPE_SECRET_KEY || !cfg.STRIPE_WEBHOOK_SECRET) {
    return { ready: false, code: "STRIPE_NOT_CONFIGURED" };
  }
  if (!cfg.DATABASE_URL) {
    return { ready: false, code: "BILLING_DATABASE_NOT_CONFIGURED" };
  }

  const productionRelease =
    cfg.ISABELLA_RUNTIME_MODE === "production" ||
    (cfg.NODE_ENV === "production" && cfg.ISABELLA_RUNTIME_MODE !== "staging");

  // Preview/staging must still have tax and reliable renewal-notice processing,
  // but it can use Stripe test credentials before the final legal approval.
  // Production never accepts a test Stripe key or bypasses legal sign-off.
  const complianceInfrastructureReady =
    cfg.STRIPE_AUTOMATIC_TAX_ENABLED === true &&
    Boolean(cfg.RESEND_API_KEY) &&
    isValidEmail(cfg.BILLING_FROM_EMAIL) &&
    Boolean(cfg.CRON_SECRET || cfg.BILLING_CRON_TOKEN) &&
    Boolean(cfg.BILLING_WORKER_DATABASE_URL);
  if (productionLike() && !complianceInfrastructureReady) {
    return { ready: false, code: "BILLING_COMPLIANCE_GATES_NOT_CONFIGURED" };
  }
  if (productionRelease) {
    if (!/^(sk|rk)_live_/.test(cfg.STRIPE_SECRET_KEY)) {
      return { ready: false, code: "STRIPE_LIVE_KEY_REQUIRED" };
    }
    if (cfg.BILLING_LEGAL_REVIEW_APPROVED !== true) {
      return { ready: false, code: "LEGAL_REVIEW_APPROVAL_REQUIRED" };
    }
  }

  return { ready: true };
}
export async function createSubscriptionCheckout(input:CheckoutInput):Promise<{url:string;sessionId:string;replayed:boolean}>{
  if(!input.tenantId||!input.userId)throw new SubscriptionServiceError("BILLING_IDENTITY_REQUIRED",401);
  if(!input.idempotencyKey||input.idempotencyKey.trim().length<8||input.idempotencyKey.length>128)throw new SubscriptionServiceError("IDEMPOTENCY_KEY_REQUIRED",400);
  if(!input.acceptAutoRenewal)throw new SubscriptionServiceError("AUTO_RENEWAL_CONSENT_REQUIRED",400);
  if(input.termsVersion!==SUBSCRIPTION_TERMS_VERSION||input.privacyVersion!==BILLING_PRIVACY_VERSION)throw new SubscriptionServiceError("TERMS_VERSION_MISMATCH",409);
  if(!isBillingInterval(input.interval))throw new SubscriptionServiceError("INVALID_BILLING_INTERVAL",400);
  const planId=normalizePlanId(input.planId);
  const plan=getSubscriptionPlan(planId);
  if(!plan.checkoutEnabled||!isPaidPlan(planId))throw new SubscriptionServiceError("PLAN_REQUIRES_COMMERCIAL_ACTIVATION",409);
  const price=getIntervalPrice(planId,input.interval);
  if(!price)throw new SubscriptionServiceError("PLAN_INTERVAL_UNAVAILABLE",400);
  const readiness=subscriptionCheckoutReadiness(planId,input.interval);
  if(!readiness.ready)throw new SubscriptionServiceError(readiness.code??"BILLING_NOT_READY",503);
  if(productionLike() && !(await verifyBillingWorkerAuthority())) {
    throw new SubscriptionServiceError("BILLING_WORKER_DATABASE_UNAVAILABLE",503);
  }
  const stripe=getStripe();
  if(!stripe)throw new SubscriptionServiceError("STRIPE_UNAVAILABLE",503);
  const quantity=1;
  const requestHash=billingRequestHash({tenantId:input.tenantId,userId:input.userId,planId,interval:input.interval,quantity,amountMinor:price.amountMinor,termsVersion:input.termsVersion,privacyVersion:input.privacyVersion,autoRenewal:true});
  let reservation:{created:boolean;sessionId:string|null;checkoutUrl:string|null};
  try{
    reservation=await reserveCheckoutIdempotency({tenantId:input.tenantId,userId:input.userId,operation:"subscription-checkout",idempotencyKey:input.idempotencyKey,requestHash});
  }catch(error){
    if(error instanceof Error&&error.message==="IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST")throw new SubscriptionServiceError("IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST",409);
    throw new SubscriptionServiceError("BILLING_IDEMPOTENCY_UNAVAILABLE",503);
  }
  if(!reservation.created){
    if(reservation.sessionId&&reservation.checkoutUrl)return {url:reservation.checkoutUrl,sessionId:reservation.sessionId,replayed:true};
    throw new SubscriptionServiceError("CHECKOUT_IN_PROGRESS",409);
  }
  let leaseClaimed=false;
  let stripeSessionCreated=false;
  try{
    try {
      leaseClaimed=await claimUserCheckoutLease({
        tenantId:input.tenantId,userId:input.userId,idempotencyKey:input.idempotencyKey,leaseSeconds:2160,
      });
    } catch {
      throw new SubscriptionServiceError("BILLING_CHECKOUT_LEASE_UNAVAILABLE",503);
    }
    if(!leaseClaimed)throw new SubscriptionServiceError(
      "SUBSCRIPTION_CHECKOUT_IN_PROGRESS",409,
      "Ya existe una contratación en curso para esta cuenta. Reutiliza el intento actual o vuelve a intentar cuando expire.",
    );
    if(await hasOpenSubscription(input.tenantId,input.userId))throw new SubscriptionServiceError("ACTIVE_SUBSCRIPTION_EXISTS",409,"Ya existe una suscripción no finalizada. Cancélala o espera a su cierre antes de contratar otro plan.");
    await recordSubscriptionConsent({
      tenantId:input.tenantId,userId:input.userId,planId,interval:input.interval,amountMinor:price.amountMinor,currency:"usd",quantity,
      termsVersion:input.termsVersion,privacyVersion:input.privacyVersion,consentIpHash:hashNullable(input.ip),
      consentUserAgentHash:hashNullable(input.userAgent),idempotencyKey:input.idempotencyKey,
    });
    const session=await createStripeSubscriptionCheckout({
      tenantId:input.tenantId,userId:input.userId,planId,interval:input.interval,quantity,
      idempotencyKey:"subscription:"+input.tenantId+":"+input.userId+":"+input.idempotencyKey,
      checkoutLeaseKey:input.idempotencyKey,
      termsVersion:input.termsVersion,privacyVersion:input.privacyVersion,
    });
    if(!session)throw new SubscriptionServiceError("STRIPE_PRICE_MISMATCH_OR_CHECKOUT_UNAVAILABLE",503);
    stripeSessionCreated=true;
    await completeCheckoutIdempotency({tenantId:input.tenantId,operation:"subscription-checkout",idempotencyKey:input.idempotencyKey,sessionId:session.id,checkoutUrl:session.url});
    return {url:session.url,sessionId:session.id,replayed:false};
  }catch(error){
    // Keep the account lease if Stripe may already have created a session: the
    // same Stripe idempotency key is the only safe recovery path for that attempt.
    if(leaseClaimed&&!stripeSessionCreated){
      await releaseUserCheckoutLease({tenantId:input.tenantId,userId:input.userId,idempotencyKey:input.idempotencyKey}).catch(()=>undefined);
    }
    await releaseCheckoutIdempotency({tenantId:input.tenantId,operation:"subscription-checkout",idempotencyKey:input.idempotencyKey}).catch(()=>undefined);
    if(error instanceof SubscriptionServiceError)throw error;
    throw new SubscriptionServiceError("SUBSCRIPTION_CHECKOUT_FAILED",503);
  }
}
export async function cancelMySubscription(input:{tenantId:string;userId:string}):Promise<{cancelAt:string|null;alreadyCanceled:boolean}>{
  const existing=await getSubscriptionForUser(input.tenantId,input.userId);
  if(!existing||!["active","trialing","past_due"].includes(existing.status))throw new SubscriptionServiceError("ACTIVE_SUBSCRIPTION_NOT_FOUND",404);
  if(existing.cancelAtPeriodEnd)return {cancelAt:existing.currentPeriodEnd,alreadyCanceled:true};
  const stripe=getStripe();if(!stripe)throw new SubscriptionServiceError("STRIPE_UNAVAILABLE",503);
  try{
    const updated=await stripe.subscriptions.update(existing.stripeSubscriptionId,{cancel_at_period_end:true});
    await setSubscriptionCancellation({tenantId:input.tenantId,userId:input.userId,stripeSubscriptionId:existing.stripeSubscriptionId,cancelAtPeriodEnd:true});
    const updatedShape=updated as unknown as {
      current_period_end?:number;
      items?:{data?:Array<{current_period_end?:number}>};
    };
    const period=updatedShape.items?.data?.[0]?.current_period_end ?? updatedShape.current_period_end;
    return {cancelAt:typeof period==="number"?new Date(period*1000).toISOString():existing.currentPeriodEnd,alreadyCanceled:false};
  }catch(error){
    if(error instanceof SubscriptionServiceError)throw error;
    throw new SubscriptionServiceError("SUBSCRIPTION_CANCELLATION_FAILED",503);
  }
}
