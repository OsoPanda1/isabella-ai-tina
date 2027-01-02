import { createHmac } from "node:crypto";
import { config } from "../config";
import { claimDueRenewalNotices, markRenewalNotice, type DueRenewalNotice } from "../repositories/subscription-billing-repository";
import { getStripe } from "./stripe";
import { getSubscriptionPlan } from "./subscription-catalog";

function signBody(secret:string,timestamp:string,body:string):string{
  return createHmac("sha256",secret).update(timestamp+"."+body,"utf8").digest("hex");
}
export interface RenewalDispatchResult { attempted:number;sent:number;failed:number;blocked?:string }
export async function dispatchDueRenewalNotices():Promise<RenewalDispatchResult>{
  const cfg=config();
  if(!cfg.BILLING_NOTIFICATION_WEBHOOK_URL||!cfg.BILLING_NOTIFICATION_WEBHOOK_SECRET||!cfg.BILLING_CRON_TOKEN)
    return {attempted:0,sent:0,failed:0,blocked:"RENEWAL_NOTIFICATION_SERVICE_NOT_CONFIGURED"};
  const stripe=getStripe();
  if(!stripe)return {attempted:0,sent:0,failed:0,blocked:"STRIPE_UNAVAILABLE"};
  let notices:DueRenewalNotice[];
  try{notices=await claimDueRenewalNotices()}catch{return {attempted:0,sent:0,failed:0,blocked:"RENEWAL_QUEUE_UNAVAILABLE"}}
  let sent=0,failed=0;
  for(const notice of notices){
    try{
      const customer=await stripe.customers.retrieve(notice.stripeCustomerId);
      const customerData=customer as {deleted?:boolean;email?:string|null};
      if(customerData.deleted||!customerData.email)throw new Error("STRIPE_CUSTOMER_EMAIL_UNAVAILABLE");
      const plan=getSubscriptionPlan(notice.planId);
      const timestamp=String(Math.floor(Date.now()/1000));
      const payload=JSON.stringify({
        event:"isabella.subscription.renewal_notice",
        noticeId:notice.noticeId,tenantId:notice.tenantId,userId:notice.userId,email:customerData.email,
        planId:notice.planId,planName:plan.name,billingInterval:notice.billingInterval,currency:notice.currency,
        amountMinor:notice.amountMinor*notice.quantity,quantity:notice.quantity,renewalAt:notice.currentPeriodEnd,
        cancellationPath:"/api/v1/billing/cancel",policyVersion:"ISABELLA-BILLING-POLICY-1.0.0",
      });
      const response=await fetch(cfg.BILLING_NOTIFICATION_WEBHOOK_URL,{
        method:"POST",headers:{
          "content-type":"application/json","x-isabella-billing-timestamp":timestamp,
          "x-isabella-billing-signature":signBody(cfg.BILLING_NOTIFICATION_WEBHOOK_SECRET,timestamp,payload),
          "idempotency-key":"renewal:"+notice.stripeSubscriptionId+":"+notice.currentPeriodEnd,
        },
        body:payload,signal:AbortSignal.timeout(8000),
      });
      if(!response.ok)throw new Error("NOTIFICATION_PROVIDER_HTTP_"+response.status);
      await markRenewalNotice({noticeId:notice.noticeId,tenantId:notice.tenantId,status:"sent"});
      sent++;
    }catch(error){
      await markRenewalNotice({noticeId:notice.noticeId,tenantId:notice.tenantId,status:"failed",error:error instanceof Error?error.message:"NOTIFICATION_FAILED"}).catch(()=>undefined);
      failed++;
    }
  }
  return {attempted:notices.length,sent,failed};
}
