export type CanonicalPlanId = "free" | "plus" | "devs" | "vip" | "enterprise" | "custom";
export type BillingInterval = "monthly" | "quarterly" | "annual";
export type DurableSubscriptionStatus = "incomplete" | "incomplete_expired" | "trialing" | "active" | "past_due" | "canceled" | "unpaid" | "paused";

export const SUBSCRIPTION_TERMS_VERSION = "MX-SUBSCRIPTIONS-2027-01-v1";
export const BILLING_PRIVACY_VERSION = "BILLING-PRIVACY-2027-01-v1";
export const SUBSCRIPTION_POLICY_VERSION = "ISABELLA-BILLING-POLICY-1.0.0";
export const PAST_DUE_GRACE_DAYS = 3;

export interface IntervalPrice {
  amountMinor: number;
  currency: "usd";
  stripeInterval: "month" | "year";
  stripeIntervalCount: 1 | 3;
  envVar: string | null;
  display: string;
  billEvery: string;
}
export interface SubscriptionCatalogEntry {
  id: CanonicalPlanId; name: string; description: string;
  unit: "account" | "seat" | "contract"; checkoutEnabled: boolean;
  dailyMessages: number; dailyImages: number; dailyVoiceSeconds: number; maxAgentSessions: number;
  features: readonly string[]; prices: Partial<Record<BillingInterval, IntervalPrice>>;
}
const price = (amountMinor:number, interval:BillingInterval, envVar:string, display:string):IntervalPrice => ({
  amountMinor, currency:"usd", stripeInterval:interval==="annual"?"year":"month",
  stripeIntervalCount:interval==="quarterly"?3:1, envVar, display,
  billEvery:interval==="monthly"?"cada mes":interval==="quarterly"?"cada 3 meses":"cada año",
});

/** Comparator basis and legal launch gates: docs/commerce/SUBSCRIPTION_PRICING_AND_BASIS.md */
export const SUBSCRIPTION_CATALOG: readonly SubscriptionCatalogEntry[] = [
  { id:"free", name:"Isabella Free", description:"Acceso inicial con cuotas limitadas.", unit:"account", checkoutEnabled:false,
    dailyMessages:25,dailyImages:3,dailyVoiceSeconds:180,maxAgentSessions:1,
    features:["CROWN Gateway básico","Memoria inmediata","Voz del navegador","Trazabilidad básica"],prices:{} },
  { id:"plus", name:"Isabella Plus", description:"Uso personal ampliado y funciones de asistencia gobernada.",unit:"account",checkoutEnabled:true,
    dailyMessages:250,dailyImages:40,dailyVoiceSeconds:1800,maxAgentSessions:3,
    features:["Cuotas ampliadas","Historial de sesión","Funciones disponibles en la cuenta","Políticas y límites de uso explícitos"],
    prices:{monthly:price(2300,"monthly","STRIPE_PRICE_PLUS_MONTHLY","US$23.00"),quarterly:price(6900,"quarterly","STRIPE_PRICE_PLUS_QUARTERLY","US$69.00"),annual:price(23000,"annual","STRIPE_PRICE_PLUS_ANNUAL","US$230.00")} },
  { id:"devs", name:"Isabella Devs", description:"Para desarrollo, integración y experimentación controlada.",unit:"account",checkoutEnabled:true,
    dailyMessages:600,dailyImages:100,dailyVoiceSeconds:5400,maxAgentSessions:8,
    features:["Cuotas superiores a Plus","Gestión de API keys con scopes","Catálogo de herramientas registradas","Trazabilidad disponible en el runtime"],
    prices:{monthly:price(2875,"monthly","STRIPE_PRICE_DEVS_MONTHLY","US$28.75"),quarterly:price(8625,"quarterly","STRIPE_PRICE_DEVS_QUARTERLY","US$86.25"),annual:price(27600,"annual","STRIPE_PRICE_DEVS_ANNUAL","US$276.00")} },
  { id:"vip", name:"Isabella VIP", description:"Mayor capacidad para flujos intensivos individuales.",unit:"account",checkoutEnabled:true,
    dailyMessages:1500,dailyImages:250,dailyVoiceSeconds:14400,maxAgentSessions:20,
    features:["Cuotas altas","Más sesiones de agentes","Herramientas ORION según políticas activas","Soporte sujeto a cobertura publicada"],
    prices:{monthly:price(11500,"monthly","STRIPE_PRICE_VIP_MONTHLY","US$115.00"),quarterly:price(34500,"quarterly","STRIPE_PRICE_VIP_QUARTERLY","US$345.00"),annual:price(138000,"annual","STRIPE_PRICE_VIP_ANNUAL","US$1,380.00")} },
  { id:"enterprise", name:"Isabella Enterprise", description:"Precio comercial por asiento; servicios organizacionales se pactan por contrato.",unit:"seat",checkoutEnabled:false,
    dailyMessages:10000,dailyImages:1000,dailyVoiceSeconds:86400,maxAgentSessions:100,
    features:["Precio de referencia por asiento","Gobernanza según configuración contratada","Soporte por contrato","Multiusuario pendiente de integrar"],
    prices:{monthly:price(14375,"monthly","STRIPE_PRICE_ENTERPRISE_MONTHLY","US$143.75 por asiento"),quarterly:price(43125,"quarterly","STRIPE_PRICE_ENTERPRISE_QUARTERLY","US$431.25 por asiento"),annual:price(138000,"annual","STRIPE_PRICE_ENTERPRISE_ANNUAL","US$1,380.00 por asiento")} },
  { id:"custom", name:"Isabella Custom", description:"Propuesta a medida; requiere evaluación, alcance, contrato y límites.",unit:"contract",checkoutEnabled:false,
    dailyMessages:0,dailyImages:0,dailyVoiceSeconds:0,maxAgentSessions:0,
    features:["Alcance y cuotas definidos por contrato","Revisión de seguridad","Plan de despliegue acordado","Sin checkout automático"],prices:{} },
];

export function normalizePlanId(value:unknown):CanonicalPlanId {
  if(value==="premium") return "devs";
  if(typeof value==="string" && SUBSCRIPTION_CATALOG.some((plan)=>plan.id===value)) return value as CanonicalPlanId;
  return "free";
}
export function getSubscriptionPlan(planId:unknown):SubscriptionCatalogEntry {
  const normalized=normalizePlanId(planId);
  return SUBSCRIPTION_CATALOG.find((plan)=>plan.id===normalized)!;
}
export function getIntervalPrice(planId:unknown, interval:BillingInterval):IntervalPrice|null {
  return getSubscriptionPlan(planId).prices[interval]??null;
}
export function isBillingInterval(value:unknown):value is BillingInterval {
  return value==="monthly"||value==="quarterly"||value==="annual";
}
export function isPaidPlan(value:unknown):value is "plus"|"devs"|"vip" {
  return value==="plus"||value==="devs"||value==="vip";
}
export function amountFor(planId:unknown,interval:BillingInterval):number|null {
  return getIntervalPrice(planId,interval)?.amountMinor??null;
}
