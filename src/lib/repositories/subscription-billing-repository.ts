import type { PoolClient } from "pg";
import { getPgPool, getBillingWorkerPool } from "../persistence/postgres";
import { normalizePlanId, type BillingInterval, type CanonicalPlanId, type DurableSubscriptionStatus } from "../billing/subscription-catalog";

export interface SubscriptionRecord {
  id:string;tenantId:string;userId:string;planId:CanonicalPlanId;billingInterval:BillingInterval;status:DurableSubscriptionStatus;
  currency:string;amountMinor:number;quantity:number;stripeCustomerId:string|null;stripeSubscriptionId:string;stripePriceId:string;
  currentPeriodStart:string|null;currentPeriodEnd:string|null;cancelAtPeriodEnd:boolean;pastDueSince:string|null;
}
export interface StripeSubscriptionUpsert {
  tenantId:string;userId:string;planId:CanonicalPlanId;billingInterval:BillingInterval;status:DurableSubscriptionStatus;
  currency:string;amountMinor:number;quantity:number;stripeCustomerId:string|null;stripeSubscriptionId:string;stripePriceId:string;
  currentPeriodStart:Date|null;currentPeriodEnd:Date|null;cancelAtPeriodEnd:boolean;canceledAt:Date|null;endedAt:Date|null;pastDueSince:Date|null;
}
async function withTenant<T>(tenantId:string,work:(client:PoolClient)=>Promise<T>):Promise<T>{
  const pool=getPgPool();if(!pool)throw new Error("SUBSCRIPTION_DATABASE_UNAVAILABLE");
  if(!tenantId.trim())throw new Error("SUBSCRIPTION_TENANT_REQUIRED");
  const client=await pool.connect();
  try{await client.query("BEGIN");await client.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);const value=await work(client);await client.query("COMMIT");return value}
  catch(error){await client.query("ROLLBACK").catch(()=>undefined);throw error}finally{client.release()}
}
function mapSubscription(row:Record<string,unknown>):SubscriptionRecord{
  return {id:String(row.id),tenantId:String(row.tenant_id),userId:String(row.user_id),planId:normalizePlanId(row.plan_id),
    billingInterval:row.billing_interval as BillingInterval,status:row.status as DurableSubscriptionStatus,currency:String(row.currency),
    amountMinor:Number(row.amount_minor),quantity:Number(row.quantity),stripeCustomerId:row.stripe_customer_id?String(row.stripe_customer_id):null,
    stripeSubscriptionId:String(row.stripe_subscription_id),stripePriceId:String(row.stripe_price_id),
    currentPeriodStart:row.current_period_start?new Date(String(row.current_period_start)).toISOString():null,
    currentPeriodEnd:row.current_period_end?new Date(String(row.current_period_end)).toISOString():null,cancelAtPeriodEnd:row.cancel_at_period_end===true,
    pastDueSince:row.past_due_since?new Date(String(row.past_due_since)).toISOString():null};
}
export async function getEffectiveSubscriptionPlan(tenantId:string,userId:string):Promise<{
  planId:CanonicalPlanId;source:"active_subscription"|"free_default"|"legacy_unverified";subscription:SubscriptionRecord|null;
}>{
 return withTenant(tenantId,async(client)=>{
  // One round trip resolves the active subscription and the legacy diagnostic.
  // The legacy table never grants paid entitlement; it only explains why Free is active.
  const result=await client.query(
   `SELECT active_subscription.*, legacy_plan.plan_id AS legacy_plan_id
      FROM (SELECT $1::text AS tenant_id,$2::text AS user_id) identity
      LEFT JOIN LATERAL (
        SELECT s.* FROM isabella_subscriptions s
         WHERE s.tenant_id=identity.tenant_id AND s.user_id=identity.user_id
           AND ((s.status IN ('active','trialing') AND s.current_period_end>NOW())
             OR (s.status='past_due' AND s.past_due_since>NOW()-INTERVAL '3 days'))
         ORDER BY s.updated_at DESC LIMIT 1
      ) active_subscription ON TRUE
      LEFT JOIN subscription_plans legacy_plan ON legacy_plan.user_id=identity.user_id`,
   [tenantId,userId],
  );
  const row=result.rows[0] as (Record<string,unknown>&{legacy_plan_id?:unknown})|undefined;
  if(row?.id){
   const subscription=mapSubscription(row);
   return {planId:subscription.planId,source:"active_subscription" as const,subscription};
  }
  if(row?.legacy_plan_id&&normalizePlanId(row.legacy_plan_id)!=="free"){
   return {planId:"free" as const,source:"legacy_unverified" as const,subscription:null};
  }
  return {planId:"free" as const,source:"free_default" as const,subscription:null};
 });
}
export async function getSubscriptionForUser(tenantId:string,userId:string):Promise<SubscriptionRecord|null>{
 return withTenant(tenantId,async(client)=>{const result=await client.query("SELECT * FROM isabella_subscriptions WHERE tenant_id=$1 AND user_id=$2 ORDER BY updated_at DESC LIMIT 1",[tenantId,userId]);return result.rows[0]?mapSubscription(result.rows[0]):null});
}
export async function claimUserCheckoutLease(input:{
 tenantId:string;userId:string;idempotencyKey:string;leaseSeconds?:number;
}):Promise<boolean>{
 return withTenant(input.tenantId,async(client)=>{
  const leaseSeconds=Math.max(60,Math.min(input.leaseSeconds??1800,3600));
  const result=await client.query(
   "INSERT INTO isabella_checkout_leases(tenant_id,user_id,idempotency_key,expires_at,created_at,updated_at) " +
   "VALUES($1,$2,$3,NOW()+($4::text||' seconds')::interval,NOW(),NOW()) " +
   "ON CONFLICT(tenant_id,user_id) DO UPDATE SET idempotency_key=EXCLUDED.idempotency_key," +
   "expires_at=EXCLUDED.expires_at,updated_at=NOW() " +
   "WHERE isabella_checkout_leases.expires_at<=NOW() OR isabella_checkout_leases.idempotency_key=EXCLUDED.idempotency_key " +
   "RETURNING idempotency_key",
   [input.tenantId,input.userId,input.idempotencyKey,String(leaseSeconds)],
  );
  return result.rowCount===1;
 });
}
export async function releaseUserCheckoutLease(input:{
 tenantId:string;userId:string;idempotencyKey:string;
}):Promise<void>{
 await withTenant(input.tenantId,async(client)=>{
  await client.query(
   "DELETE FROM isabella_checkout_leases WHERE tenant_id=$1 AND user_id=$2 AND idempotency_key=$3",
   [input.tenantId,input.userId,input.idempotencyKey],
  );
 });
}

export async function hasOpenSubscription(tenantId:string,userId:string):Promise<boolean>{
 return withTenant(tenantId,async(client)=>{
  // Expire abandoned checkout attempts to release the partial unique index.
  await client.query(
   "UPDATE isabella_subscriptions SET status='incomplete_expired',ended_at=COALESCE(ended_at,NOW()),updated_at=NOW() " +
   "WHERE tenant_id=$1 AND user_id=$2 AND status='incomplete' AND created_at<NOW()-INTERVAL '1 day'",
   [tenantId,userId],
  );
  const result=await client.query(
   "SELECT 1 FROM isabella_subscriptions WHERE tenant_id=$1 AND user_id=$2 AND " +
   "((status IN ('active','trialing') AND current_period_end>NOW()) " +
   "OR (status='incomplete' AND (current_period_end IS NULL OR current_period_end>NOW())) " +
   "OR (status='past_due' AND past_due_since>NOW()-INTERVAL '3 days')) LIMIT 1",
   [tenantId,userId],
  );
  return result.rowCount===1;
 });
}
export async function recordSubscriptionConsent(input:{
 tenantId:string;userId:string;planId:CanonicalPlanId;interval:BillingInterval;amountMinor:number;currency:string;quantity:number;
 termsVersion:string;privacyVersion:string;consentIpHash:string|null;consentUserAgentHash:string|null;idempotencyKey:string;
}):Promise<void>{
 await withTenant(input.tenantId,async(client)=>{await client.query("INSERT INTO isabella_subscription_consents(tenant_id,user_id,plan_id,billing_interval,amount_minor,currency,quantity,terms_version,privacy_version,consent_ip_hash,consent_user_agent_hash,consent_type,idempotency_key,accepted_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'checkout_auto_renewal',$12,NOW()) ON CONFLICT(tenant_id,user_id,idempotency_key) DO NOTHING",
 [input.tenantId,input.userId,input.planId,input.interval,input.amountMinor,input.currency,input.quantity,input.termsVersion,input.privacyVersion,input.consentIpHash,input.consentUserAgentHash,input.idempotencyKey])});
}
export async function upsertStripeSubscription(input:StripeSubscriptionUpsert):Promise<void>{
 await withTenant(input.tenantId,async(client)=>{
  const result=await client.query("INSERT INTO isabella_subscriptions(tenant_id,user_id,plan_id,billing_interval,status,currency,amount_minor,quantity,stripe_customer_id,stripe_subscription_id,stripe_price_id,current_period_start,current_period_end,cancel_at_period_end,canceled_at,ended_at,past_due_since,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,NOW()) ON CONFLICT(stripe_subscription_id) DO UPDATE SET plan_id=EXCLUDED.plan_id,billing_interval=EXCLUDED.billing_interval,status=EXCLUDED.status,currency=EXCLUDED.currency,amount_minor=EXCLUDED.amount_minor,quantity=EXCLUDED.quantity,stripe_customer_id=EXCLUDED.stripe_customer_id,stripe_price_id=EXCLUDED.stripe_price_id,current_period_start=EXCLUDED.current_period_start,current_period_end=EXCLUDED.current_period_end,cancel_at_period_end=EXCLUDED.cancel_at_period_end,canceled_at=EXCLUDED.canceled_at,ended_at=EXCLUDED.ended_at,past_due_since=CASE WHEN EXCLUDED.status='past_due' THEN COALESCE(isabella_subscriptions.past_due_since,EXCLUDED.past_due_since,NOW()) ELSE NULL END,updated_at=NOW() WHERE isabella_subscriptions.tenant_id=EXCLUDED.tenant_id AND isabella_subscriptions.user_id=EXCLUDED.user_id RETURNING id",
  [input.tenantId,input.userId,input.planId,input.billingInterval,input.status,input.currency,input.amountMinor,input.quantity,input.stripeCustomerId,input.stripeSubscriptionId,input.stripePriceId,input.currentPeriodStart,input.currentPeriodEnd,input.cancelAtPeriodEnd,input.canceledAt,input.endedAt,input.pastDueSince]);
  if(result.rowCount!==1)throw new Error("SUBSCRIPTION_IDENTITY_BINDING_MISMATCH");
  const effective=((input.status==="active"||input.status==="trialing")&&input.currentPeriodEnd!==null&&input.currentPeriodEnd.getTime()>Date.now())||(input.status==="past_due"&&input.pastDueSince!==null&&input.pastDueSince.getTime()>Date.now()-3*24*60*60*1000);
  await client.query("INSERT INTO subscription_plans(user_id,plan_id,updated_at) VALUES($1,$2,NOW()) ON CONFLICT(user_id) DO UPDATE SET plan_id=EXCLUDED.plan_id,updated_at=NOW()",[input.userId,effective?input.planId:"free"]);
 });
}
export async function setSubscriptionCancellation(input:{tenantId:string;userId:string;stripeSubscriptionId:string;cancelAtPeriodEnd:boolean}):Promise<void>{
 await withTenant(input.tenantId,async(client)=>{
  const result=await client.query("UPDATE isabella_subscriptions SET cancel_at_period_end=$1,updated_at=NOW() WHERE tenant_id=$2 AND user_id=$3 AND stripe_subscription_id=$4 AND status IN ('active','trialing','past_due') RETURNING id",[input.cancelAtPeriodEnd,input.tenantId,input.userId,input.stripeSubscriptionId]);
  if(result.rowCount!==1)throw new Error("ACTIVE_SUBSCRIPTION_NOT_FOUND");
  const cancellationKey="cancel:"+input.stripeSubscriptionId+":"+(input.cancelAtPeriodEnd?"period_end":"resume");
  await client.query("INSERT INTO isabella_subscription_consents(tenant_id,user_id,plan_id,billing_interval,amount_minor,currency,quantity,terms_version,privacy_version,consent_type,idempotency_key,accepted_at) SELECT tenant_id,user_id,plan_id,billing_interval,amount_minor,currency,quantity,'cancellation-v1','billing-privacy-v1','cancel_requested',$1,NOW() FROM isabella_subscriptions WHERE tenant_id=$2 AND user_id=$3 AND stripe_subscription_id=$4 ON CONFLICT(tenant_id,user_id,idempotency_key) DO NOTHING",[cancellationKey,input.tenantId,input.userId,input.stripeSubscriptionId]);
 });
}
export interface DueRenewalNotice {
 noticeId:string;tenantId:string;userId:string;planId:CanonicalPlanId;billingInterval:BillingInterval;amountMinor:number;currency:string;
 quantity:number;stripeCustomerId:string;stripeSubscriptionId:string;currentPeriodEnd:string;
}
export async function claimDueRenewalNotices(): Promise<DueRenewalNotice[]> {
  const pool = getBillingWorkerPool();
  if (!pool) throw new Error("BILLING_WORKER_DATABASE_URL_NOT_CONFIGURED");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE isabella_billing_worker");
    const due = await client.query(
      "SELECT s.* FROM isabella_subscriptions s " +
      "WHERE s.status IN ('active','trialing') AND s.cancel_at_period_end=false " +
      "AND s.stripe_customer_id IS NOT NULL " +
      "AND s.current_period_end >= NOW()+INTERVAL '5 days' " +
      "AND s.current_period_end < NOW()+INTERVAL '9 days' " +
      "AND NOT EXISTS (SELECT 1 FROM isabella_billing_renewal_notices n " +
      "WHERE n.stripe_subscription_id=s.stripe_subscription_id " +
      "AND n.period_end=s.current_period_end AND n.status IN ('sent','cancel_pending','cancelled')) " +
      "ORDER BY s.current_period_end ASC LIMIT 500",
    );
    const claimed: DueRenewalNotice[] = [];
    for (const row of due.rows) {
      const notice = await client.query(
        "INSERT INTO isabella_billing_renewal_notices " +
        "(tenant_id,user_id,stripe_subscription_id,period_end,status,attempts,created_at,updated_at) " +
        "VALUES ($1,$2,$3,$4,'pending',0,NOW(),NOW()) " +
        "ON CONFLICT (stripe_subscription_id,period_end) DO UPDATE " +
        "SET status='pending',attempts=isabella_billing_renewal_notices.attempts+1,updated_at=NOW() " +
        "WHERE isabella_billing_renewal_notices.status='failed' " +
        "OR (isabella_billing_renewal_notices.status='pending' AND isabella_billing_renewal_notices.updated_at<NOW()-INTERVAL '10 minutes') " +
        "RETURNING id",
        [row.tenant_id,row.user_id,row.stripe_subscription_id,row.current_period_end],
      );
      if (!notice.rows[0]) continue;
      claimed.push({
        noticeId: String(notice.rows[0].id),
        tenantId: String(row.tenant_id),
        userId: String(row.user_id),
        planId: normalizePlanId(row.plan_id),
        billingInterval: row.billing_interval as BillingInterval,
        amountMinor: Number(row.amount_minor),
        currency: String(row.currency),
        quantity: Number(row.quantity),
        stripeCustomerId: String(row.stripe_customer_id),
        stripeSubscriptionId: String(row.stripe_subscription_id),
        currentPeriodEnd: new Date(String(row.current_period_end)).toISOString(),
      });
    }
    await client.query("COMMIT");
    return claimed;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
/**
 * Claims renewals inside the five-day legal notice deadline for fail-safe cancellation.
 * If no successful notice exists, automatic renewal must be disabled before the next charge.
 * The unique (subscription, period_end) row is the idempotency key for this operation.
 */
export async function claimOverdueRenewalCancellations():Promise<DueRenewalNotice[]>{
 const pool=getBillingWorkerPool();
 if(!pool)throw new Error("BILLING_WORKER_DATABASE_URL_NOT_CONFIGURED");
 const client=await pool.connect();
 try{
  await client.query("BEGIN");
  await client.query("SET LOCAL ROLE isabella_billing_worker");
  const due=await client.query(
   "SELECT s.* FROM isabella_subscriptions s " +
   "WHERE s.status IN ('active','trialing') AND s.cancel_at_period_end=false " +
   "AND s.stripe_customer_id IS NOT NULL AND s.current_period_end>NOW() " +
   "AND s.current_period_end<NOW()+INTERVAL '5 days' " +
   "AND NOT EXISTS (SELECT 1 FROM isabella_billing_renewal_notices n " +
   "WHERE n.stripe_subscription_id=s.stripe_subscription_id AND n.period_end=s.current_period_end " +
   "AND n.status IN ('sent','cancelled')) " +
   "ORDER BY s.current_period_end ASC LIMIT 500",
  );
  const claimed:DueRenewalNotice[]=[];
  for(const row of due.rows){
   const notice=await client.query(
    "INSERT INTO isabella_billing_renewal_notices " +
    "(tenant_id,user_id,stripe_subscription_id,period_end,status,attempts,last_error,created_at,updated_at) " +
    "VALUES($1,$2,$3,$4,'cancel_pending',0,'RENEWAL_NOTICE_NOT_CONFIRMED_BEFORE_FIVE_DAY_DEADLINE',NOW(),NOW()) " +
    "ON CONFLICT(stripe_subscription_id,period_end) DO UPDATE SET " +
    "status='cancel_pending',attempts=isabella_billing_renewal_notices.attempts+1," +
    "last_error='RENEWAL_NOTICE_NOT_CONFIRMED_BEFORE_FIVE_DAY_DEADLINE',updated_at=NOW() " +
    "WHERE isabella_billing_renewal_notices.status='failed' " +
    "OR (isabella_billing_renewal_notices.status='pending' AND isabella_billing_renewal_notices.updated_at<NOW()-INTERVAL '10 minutes') " +
    "OR (isabella_billing_renewal_notices.status='cancel_pending' AND isabella_billing_renewal_notices.updated_at<NOW()-INTERVAL '10 minutes') " +
    "RETURNING id",
    [row.tenant_id,row.user_id,row.stripe_subscription_id,row.current_period_end],
   );
   if(!notice.rows[0])continue;
   claimed.push({
    noticeId:String(notice.rows[0].id),tenantId:String(row.tenant_id),userId:String(row.user_id),
    planId:normalizePlanId(row.plan_id),billingInterval:row.billing_interval as BillingInterval,
    amountMinor:Number(row.amount_minor),currency:String(row.currency),quantity:Number(row.quantity),
    stripeCustomerId:String(row.stripe_customer_id),stripeSubscriptionId:String(row.stripe_subscription_id),
    currentPeriodEnd:new Date(String(row.current_period_end)).toISOString(),
   });
  }
  await client.query("COMMIT");
  return claimed;
 }catch(error){
  await client.query("ROLLBACK").catch(()=>undefined);
  throw error;
 }finally{
  client.release();
 }
}
export async function markRenewalNotice(input:{noticeId:string;tenantId:string;status:"sent"|"failed"|"cancelled";error?:string}):Promise<void>{
 await withTenant(input.tenantId,async(client)=>{await client.query("UPDATE isabella_billing_renewal_notices SET status=$1,sent_at=CASE WHEN $1='sent' THEN NOW() ELSE sent_at END,last_error=$2,updated_at=NOW() WHERE id=$3 AND tenant_id=$4",[input.status,input.error?.slice(0,500)??null,input.noticeId,input.tenantId])});
}
