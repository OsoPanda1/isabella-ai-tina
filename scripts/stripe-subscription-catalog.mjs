import Stripe from "stripe";

const priceSpecs = [
  ["plus","monthly",2300,"month",1],["plus","quarterly",6900,"month",3],["plus","annual",23000,"year",1],
  ["devs","monthly",2875,"month",1],["devs","quarterly",8625,"month",3],["devs","annual",27600,"year",1],
  ["vip","monthly",11500,"month",1],["vip","quarterly",34500,"month",3],["vip","annual",138000,"year",1],
  ["enterprise","monthly",14375,"month",1],["enterprise","quarterly",43125,"month",3],["enterprise","annual",138000,"year",1],
];
const labels={plus:"Isabella Plus",devs:"Isabella Devs",vip:"Isabella VIP",enterprise:"Isabella Enterprise"};
const envName=(plan,interval)=>"STRIPE_PRICE_"+plan.toUpperCase()+"_"+interval.toUpperCase();
const apply=process.argv.includes("--apply");
const secret=process.env.STRIPE_SECRET_KEY;
if(!secret){console.error("STRIPE_SECRET_KEY is required.");process.exit(2)}
if(apply&&process.env.STRIPE_LIVE_CATALOG_ACK!=="I_UNDERSTAND"){console.error("Set STRIPE_LIVE_CATALOG_ACK=I_UNDERSTAND before --apply. Use Stripe test mode first.");process.exit(2)}
const stripe=new Stripe(secret);
for(const [plan,interval,amount,cadence,count] of priceSpecs){
 let products=await stripe.products.search({query:"metadata['isabella_plan_id']:'"+plan+"'",limit:100});
 let product=products.data.find(p=>p.active&&p.metadata?.isabella_plan_id===plan);
 if(!product&&apply)product=await stripe.products.create({name:labels[plan],active:true,metadata:{isabella_plan_id:plan,managed_by:"isabella-genesis-subscription-catalog-v1"}});
 if(!product){console.log("MISSING_PRODUCT",plan,"run --apply to create product");continue}
 const prices=await stripe.prices.list({product:product.id,active:true,limit:100});
 let found=prices.data.find(p=>p.unit_amount===amount&&p.currency==="usd"&&p.recurring?.interval===cadence&&(p.recurring?.interval_count??1)===count&&p.metadata?.isabella_billing_interval===interval&&p.tax_behavior==="exclusive");
 if(!found&&apply)found=await stripe.prices.create({product:product.id,unit_amount:amount,currency:"usd",recurring:{interval:cadence,interval_count:count},tax_behavior:"exclusive",metadata:{isabella_plan_id:plan,isabella_billing_interval:interval,managed_by:"isabella-genesis-subscription-catalog-v1"}});
 if(found)console.log(envName(plan,interval)+"="+found.id);
 else console.log("MISSING_PRICE",envName(plan,interval),"expected",amount,"usd",cadence,count,"run --apply to create");
}
