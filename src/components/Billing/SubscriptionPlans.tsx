import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Crown, Loader2, RefreshCw, ShieldCheck, Sparkles, X } from "lucide-react";
import { authFetch } from "../../lib/auth-client";

const PLAN_IDS = ["free", "plus", "devs", "vip", "enterprise", "custom"] as const;
type PlanId = (typeof PLAN_IDS)[number];
type BillingInterval = "monthly" | "quarterly" | "annual";
type IntervalPrice = {
  amountMinor: number;
  currency: string;
  display: string;
  billEvery: string;
  checkoutAvailable: boolean;
  unavailableReason: string | null;
};
type PriceMap = Partial<Record<BillingInterval, IntervalPrice | null>>;
type Usage = { messages: number; images: number; voiceSeconds: number; agentSessions: number };

interface PlanDto {
  id: PlanId;
  name: string;
  description?: string;
  unit?: "account" | "seat" | "contract";
  checkoutEnabled?: boolean;
  monthlyUsd: number | null;
  dailyMessages: number;
  dailyImages: number;
  dailyVoiceSeconds: number;
  maxAgentSessions: number;
  features: string[];
  prices: PriceMap;
}
interface SubscriptionDto {
  status: string;
  billingInterval: BillingInterval;
  amountMinor: number;
  currency: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}
interface BillingDto {
  ok: boolean;
  currency: string;
  pricesIncludeTax: boolean;
  positioning: string;
  termsVersion: string;
  privacyVersion: string;
  policyVersion: string;
  plans: PlanDto[];
  current: {
    plan: PlanDto;
    usage: Usage;
    remaining: Usage;
    resetAt: string;
    subscription: SubscriptionDto | null;
    authoritySource: string;
  };
}
type LoadState =
  | { status: "idle" | "loading"; data: BillingDto | null; error: null }
  | { status: "success"; data: BillingDto; error: null }
  | { status: "error"; data: BillingDto | null; error: string };

interface SubscriptionPlansProps {
  locale?: string;
  currency?: string;
  allowedCheckoutOrigins?: readonly string[];
}
const INTERVALS: { id: BillingInterval; label: string; detail: string }[] = [
  { id: "monthly", label: "Mensual", detail: "Renovación mensual" },
  { id: "quarterly", label: "Trimestral", detail: "Cada 3 meses" },
  { id: "annual", label: "Anual", detail: "Cobro anual" },
];
const PLAN_PRIORITY: Record<PlanId, number> = { free: 0, plus: 1, devs: 2, vip: 3, enterprise: 4, custom: 5 };
const integerFormatter = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 0 });
const safeInteger = (value: unknown, fallback = 0): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback;
const safeText = (value: unknown, fallback = "") => typeof value === "string" ? value.trim().slice(0, 500) : fallback;
const safeInterval = (value: unknown): BillingInterval | null =>
  value === "monthly" || value === "quarterly" || value === "annual" ? value : null;

function normalizePrice(value: unknown): IntervalPrice | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<IntervalPrice>;
  if (!Number.isSafeInteger(raw.amountMinor) || (raw.amountMinor ?? -1) < 0) return null;
  const currency = safeText(raw.currency, "USD").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  return {
    amountMinor: safeInteger(raw.amountMinor),
    currency,
    display: safeText(raw.display),
    billEvery: safeText(raw.billEvery),
    checkoutAvailable: raw.checkoutAvailable === true,
    unavailableReason: typeof raw.unavailableReason === "string" ? raw.unavailableReason.slice(0, 160) : null,
  };
}
function normalizePlan(input: unknown): PlanDto | null {
  if (!input || typeof input !== "object") return null;
  const plan = input as Partial<PlanDto>;
  const id = safeText(plan.id) as PlanId;
  if (!PLAN_IDS.includes(id)) return null;
  const monthlyUsd = plan.monthlyUsd === null
    ? null
    : typeof plan.monthlyUsd === "number" && Number.isFinite(plan.monthlyUsd) && plan.monthlyUsd >= 0 && plan.monthlyUsd <= 1_000_000
      ? plan.monthlyUsd : null;
  const rawPrices = (plan.prices ?? {}) as Record<string, unknown>;
  const prices: PriceMap = {};
  for (const interval of ["monthly", "quarterly", "annual"] as const) prices[interval] = normalizePrice(rawPrices[interval]);
  return {
    id, name: safeText(plan.name, id), description: safeText(plan.description),
    unit: plan.unit === "seat" || plan.unit === "contract" ? plan.unit : "account",
    checkoutEnabled: plan.checkoutEnabled === true, monthlyUsd,
    dailyMessages: safeInteger(plan.dailyMessages), dailyImages: safeInteger(plan.dailyImages),
    dailyVoiceSeconds: safeInteger(plan.dailyVoiceSeconds), maxAgentSessions: safeInteger(plan.maxAgentSessions),
    features: Array.isArray(plan.features) ? plan.features.filter((x): x is string => typeof x === "string").map(x => x.trim().slice(0,160)).filter(Boolean).slice(0,12) : [],
    prices,
  };
}
function parseBilling(input: unknown): BillingDto | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Partial<BillingDto>;
  if (raw.ok !== true || !Array.isArray(raw.plans) || !raw.current) return null;
  const plans = raw.plans.map(normalizePlan).filter((p): p is PlanDto => Boolean(p));
  const currentPlan = normalizePlan(raw.current.plan);
  if (!currentPlan) return null;
  const normalizeUsage = (value: unknown): Usage => {
    const v = (value ?? {}) as Partial<Usage>;
    return { messages: safeInteger(v.messages), images: safeInteger(v.images), voiceSeconds: safeInteger(v.voiceSeconds), agentSessions: safeInteger(v.agentSessions) };
  };
  const subscriptionRaw = raw.current.subscription as Partial<SubscriptionDto> | null | undefined;
  let subscription: SubscriptionDto | null = null;
  if (subscriptionRaw && typeof subscriptionRaw.status === "string") {
    const interval = safeInterval(subscriptionRaw.billingInterval);
    if (interval) subscription = {
      status: safeText(subscriptionRaw.status), billingInterval: interval,
      amountMinor: safeInteger(subscriptionRaw.amountMinor), currency: safeText(subscriptionRaw.currency, "USD"),
      currentPeriodEnd: typeof subscriptionRaw.currentPeriodEnd === "string" ? subscriptionRaw.currentPeriodEnd : null,
      cancelAtPeriodEnd: subscriptionRaw.cancelAtPeriodEnd === true,
    };
  }
  return {
    ok: true, currency: safeText(raw.currency, "USD"), pricesIncludeTax: raw.pricesIncludeTax === true,
    positioning: safeText(raw.positioning), termsVersion: safeText(raw.termsVersion),
    privacyVersion: safeText(raw.privacyVersion), policyVersion: safeText(raw.policyVersion),
    plans: plans.sort((a,b) => PLAN_PRIORITY[a.id]-PLAN_PRIORITY[b.id]),
    current: { plan: currentPlan, usage: normalizeUsage(raw.current.usage), remaining: normalizeUsage(raw.current.remaining),
      resetAt: safeText(raw.current.resetAt), subscription, authoritySource: safeText(raw.current.authoritySource) },
  };
}
const formatCurrency = (amount: number | null, locale: string, currency: string) => {
  if (amount === null) return "Cotización";
  try { return new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount); }
  catch { return currency + " " + amount.toFixed(2); }
};
const formatPeriod = (value: string | null, locale: string) => {
  if (!value) return "fecha por confirmar";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "fecha por confirmar";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
};
const getPlanTone = (id: string) => {
  if (id === "plus") return "border-amber-300 bg-gradient-to-b from-white to-amber-50/80";
  if (id === "devs") return "border-slate-300 bg-gradient-to-b from-white to-[#eef2f7]";
  if (id === "vip") return "border-violet-200 bg-gradient-to-b from-white to-violet-50/60";
  if (id === "enterprise") return "border-emerald-200 bg-gradient-to-b from-white to-emerald-50/50";
  return "border-slate-200 bg-white/90";
};
const Metric = ({ label, value, tone }: { label: string; value: string; tone: string }) => (
  <div className="rounded-xl border border-slate-200 bg-white/90 px-3 py-2">
    <dt className="text-[10px] uppercase tracking-wide text-slate-500">{label}</dt>
    <dd className={"mt-0.5 font-mono text-sm font-bold " + tone}>{value}</dd>
  </div>
);

export const SubscriptionPlans: React.FC<SubscriptionPlansProps> = ({ locale = "es-MX", currency = "USD" }) => {
  const [load, setLoad] = useState<LoadState>({ status: "idle", data: null, error: null });
  const [retryNonce, setRetryNonce] = useState(0);
  const [interval, setInterval] = useState<BillingInterval>("monthly");
  const [pendingPlanId, setPendingPlanId] = useState<PlanId | null>(null);
  const [acceptedAutoRenewal, setAcceptedAutoRenewal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  const reload = useCallback(() => setRetryNonce(v => v + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;
    setLoad(previous => ({ status: "loading", data: previous.data, error: null }));
    const loadPlans = async () => {
      try {
        const response = await authFetch("/api/billing?action=subscription-plans", { signal: controller.signal, headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("billing_http_" + response.status);
        const parsed = parseBilling(await response.json() as unknown);
        if (!parsed) throw new Error("billing_invalid_payload");
        if (mounted) setLoad({ status: "success", data: parsed, error: null });
      } catch (error) {
        if (!mounted || controller.signal.aborted) return;
        setLoad({ status: "error", data: null, error: error instanceof Error ? error.message : "billing_unknown_error" });
      }
    };
    void loadPlans();
    return () => { mounted = false; controller.abort(); };
  }, [retryNonce]);

  const billing = load.data;
  const visiblePlans = useMemo(() => billing?.plans ?? [], [billing]);
  const pendingPlan = pendingPlanId ? visiblePlans.find(p => p.id === pendingPlanId) ?? null : null;
  const pendingPrice = pendingPlan?.prices[interval] ?? null;
  const currentSub = billing?.current.subscription ?? null;

  const startCheckout = async () => {
    if (!billing || !pendingPlan || !pendingPrice?.checkoutAvailable || !acceptedAutoRenewal || submitting) return;
    setSubmitting(true); setActionError(""); setActionMessage("");
    try {
      const idempotencyKey = window.crypto.randomUUID();
      const response = await authFetch("/api/billing?action=subscription-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({
          planId: pendingPlan.id,
          billingInterval: interval,
          autoRenewalConsent: true,
          termsVersion: billing.termsVersion,
          privacyVersion: billing.privacyVersion,
          idempotencyKey,
        }),
      });
      const payload = await response.json() as { ok?: boolean; checkoutUrl?: string; error?: { message?: string } };
      if (!response.ok || payload.ok !== true || typeof payload.checkoutUrl !== "string") {
        throw new Error(payload.error?.message ?? "No se pudo preparar el checkout. No se realizó ningún cobro.");
      }
      const url = new URL(payload.checkoutUrl);
      if (url.protocol !== "https:" || !(url.hostname === "checkout.stripe.com" || url.hostname.endsWith(".stripe.com"))) {
        throw new Error("El proveedor de checkout devuelto no es válido.");
      }
      window.location.assign(url.toString());
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "No se pudo iniciar el checkout.");
      setSubmitting(false);
    }
  };

  const cancelSubscription = async () => {
    if (canceling || !currentSub || currentSub.cancelAtPeriodEnd) return;
    setCanceling(true); setActionError(""); setActionMessage("");
    try {
      const response = await authFetch("/api/billing?action=subscription-cancel", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: "{}",
      });
      const payload = await response.json() as { ok?: boolean; cancelAt?: string | null; alreadyCanceled?: boolean; error?: { message?: string } };
      if (!response.ok || payload.ok !== true) throw new Error(payload.error?.message ?? "No se pudo confirmar la cancelación.");
      setActionMessage(payload.alreadyCanceled ? "La cancelación ya estaba programada." : "La renovación automática quedó desactivada.");
      setPendingPlanId(null);
      reload();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "No se pudo cancelar la suscripción.");
    } finally { setCanceling(false); }
  };

  if (load.status === "loading" && !billing) {
    return <section className="mb-4 rounded-3xl border border-slate-200 bg-white p-6" aria-busy="true">
      <div className="flex items-center justify-center gap-2 text-sm text-slate-600"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Cargando planes y autoridad de suscripción…</div>
    </section>;
  }
  if (load.status === "error" && !billing) {
    return <section className="mb-4 rounded-3xl border border-rose-200 bg-rose-50 p-5" role="alert">
      <div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" aria-hidden="true" />
        <div className="min-w-0 flex-1"><h2 className="text-sm font-bold text-rose-900">No se pudieron verificar los planes</h2>
          <p className="mt-1 text-xs text-rose-800/80">Por seguridad, no se mostrarán derechos de pago sin consultar la autoridad durable.</p>
          <button type="button" onClick={reload} className="mt-3 inline-flex items-center gap-2 rounded-xl border border-rose-300/30 px-3 py-2 text-xs font-bold text-rose-900"><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Reintentar</button>
        </div>
      </div>
    </section>;
  }
  if (!billing) return null;

  return <section className="mb-5 overflow-hidden rounded-[28px] border border-white/90 bg-gradient-to-br from-[#fbfcff] via-[#f2f5fa] to-[#e8edf4] p-5 text-slate-900 shadow-2xl shadow-slate-900/10 sm:p-7" aria-labelledby="subscription-plans-title">
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2"><Crown className="h-4 w-4 text-amber-700" aria-hidden="true" />
          <h2 id="subscription-plans-title" className="text-sm font-bold text-slate-900">Planes de Isabella Genesis</h2>
          <span className="rounded-full border border-slate-300 px-2 py-0.5 text-[10px] font-mono text-slate-700">{billing.policyVersion}</span>
        </div>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">{billing.positioning}</p>
        <p className="mt-1 text-[10px] text-slate-500">Importes en USD · impuestos no incluidos · límites sujetos a política.</p>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 lg:min-w-[540px]">
        <Metric label="Mensajes disponibles" value={integerFormatter.format(billing.current.remaining.messages)} tone="text-sky-700" />
        <Metric label="Imágenes disponibles" value={integerFormatter.format(billing.current.remaining.images)} tone="text-amber-700" />
        <Metric label="Voz · segundos" value={integerFormatter.format(billing.current.remaining.voiceSeconds)} tone="text-pink-700" />
        <Metric label="Plan actual" value={billing.current.plan.name} tone="text-emerald-700" />
      </dl>
    </div>

    {billing.current.authoritySource === "legacy_unverified" && <p className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3 text-xs text-amber-100" role="status">La asignación de pago anterior no está respaldada por una suscripción verificada. Se aplica Free hasta reconciliar el pago con Stripe.</p>}
    {actionError && <p className="mt-3 rounded-xl border border-rose-400/30 bg-rose-400/5 p-3 text-xs text-rose-900" role="alert">{actionError}</p>}
    {actionMessage && <p className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-400/5 p-3 text-xs text-emerald-100" role="status">{actionMessage}</p>}

    <div className="mt-5 flex flex-wrap items-center gap-2" aria-label="Periodicidad de facturación">
      {INTERVALS.map(item => <button key={item.id} type="button" aria-pressed={interval === item.id} onClick={() => setInterval(item.id)}
        className={"rounded-xl border px-4 py-2 text-xs font-bold transition " + (interval === item.id ? "border-amber-300 bg-amber-300 text-slate-950" : "border-slate-300 text-slate-700 hover:border-slate-500")}>
        {item.label}
      </button>)}
      <span className="ml-1 text-[11px] text-slate-500">{INTERVALS.find(i => i.id === interval)?.detail}</span>
    </div>

    <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {visiblePlans.map(plan => {
        const isCurrent = plan.id === billing.current.plan.id;
        const price = plan.prices[interval] ?? null;
        const selectable = plan.checkoutEnabled && price?.checkoutAvailable === true;
        return <article key={plan.id} className={"relative flex min-h-[270px] flex-col rounded-2xl border p-4 " + getPlanTone(plan.id) + (isCurrent ? " ring-1 ring-emerald-400/50" : "")}>
          {isCurrent && <span className="absolute right-3 top-3 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700">Actual</span>}
          <div className="flex items-center justify-between gap-2 pr-12">
            <h3 className="text-sm font-bold text-slate-900">{plan.name}</h3>
            {plan.id === "plus" && <Sparkles className="h-4 w-4 text-amber-700" aria-label="Plan destacado" />}
            {plan.id === "enterprise" && <ShieldCheck className="h-4 w-4 text-emerald-700" aria-label="Plan empresarial" />}
          </div>
          <p className="mt-1 text-xs text-slate-600">{plan.description}</p>
          <p className="mt-3 text-2xl font-black text-slate-900">
            {price ? formatCurrency(price.amountMinor / 100, locale, currency) : plan.id === "free" ? formatCurrency(0, locale, currency) : "Cotización"}
          </p>
          {price && <p className="mt-0.5 text-[11px] text-slate-600">{price.billEvery}{plan.unit === "seat" ? " · por asiento" : ""}</p>}
          {plan.unit === "contract" && <p className="mt-0.5 text-[11px] text-slate-600">Contrato y alcance definidos con el equipo comercial.</p>}
          <p className="mt-2 text-[11px] font-mono leading-relaxed text-slate-600">{integerFormatter.format(plan.dailyMessages)} mensajes · {integerFormatter.format(plan.dailyImages)} imágenes/día</p>
          <ul className="mt-3 flex-1 space-y-1.5 text-[11px] text-slate-700" aria-label={"Características de " + plan.name}>
            {plan.features.slice(0, 5).map((feature, index) => <li key={plan.id + "-" + index} className="flex gap-1.5 leading-relaxed"><Check className="mt-0.5 h-3 w-3 shrink-0 text-sky-700" aria-hidden="true" /><span>{feature}</span></li>)}
          </ul>
          {plan.id === "free" ? <span className="mt-4 block rounded-xl border border-slate-200 px-3 py-2 text-center text-xs text-slate-600">Acceso gratuito</span>
            : selectable ? <button type="button" onClick={() => { setPendingPlanId(plan.id); setAcceptedAutoRenewal(false); setActionError(""); }}
              className="mt-4 block w-full rounded-xl border border-amber-400/40 bg-amber-400 px-3 py-2 text-center text-xs font-black text-slate-950 transition hover:bg-amber-300">
              Elegir {plan.name}
            </button>
            : <span className="mt-4 block rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-[11px] text-slate-500">{plan.id === "enterprise" || plan.id === "custom" ? "Activación comercial / contrato" : price?.unavailableReason ?? "Activación no disponible"}</span>}
        </article>;
      })}
    </div>

    {currentSub && <div className="mt-5 flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white/80 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div><p className="text-sm font-semibold text-slate-900">Estado de suscripción: {currentSub.status}</p>
        <p className="mt-1 text-xs text-slate-600">{currentSub.cancelAtPeriodEnd ? "Renovación desactivada. El acceso pagado termina en " : "Próxima renovación o fin del período: "}{formatPeriod(currentSub.currentPeriodEnd, locale)}.</p>
      </div>
      {!currentSub.cancelAtPeriodEnd && <button type="button" onClick={cancelSubscription} disabled={canceling} className="inline-flex min-h-10 items-center justify-center rounded-xl border border-rose-400/40 px-4 py-2 text-xs font-bold text-rose-900 disabled:opacity-50">{canceling ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}Cancelar renovación</button>}
    </div>}

    {pendingPlan && pendingPrice && <div className="mt-5 rounded-2xl border border-amber-300/40 bg-white p-4" role="dialog" aria-modal="false" aria-labelledby="subscription-consent-title">
      <div className="flex items-start justify-between gap-3">
        <div><h3 id="subscription-consent-title" className="text-sm font-bold text-slate-900">Confirmar suscripción: {pendingPlan.name}</h3>
          <p className="mt-1 text-xs text-slate-700">Cobro de {formatCurrency(pendingPrice.amountMinor / 100, locale, currency)} {pendingPrice.billEvery}. Renovación automática hasta cancelar. Los impuestos aplicables se calcularán en checkout.</p>
          <p className="mt-1 text-[11px] text-slate-600">La periodicidad, el importe y la fecha del siguiente cobro se mostrarán antes de confirmar en Stripe.</p>
        </div>
        <button type="button" aria-label="Cerrar confirmación" onClick={() => { setPendingPlanId(null); setAcceptedAutoRenewal(false); }} className="rounded-lg p-1 text-slate-600 hover:text-slate-900"><X className="h-4 w-4" aria-hidden="true" /></button>
      </div>
      <label className="mt-4 flex cursor-pointer items-start gap-3 text-xs leading-5 text-slate-700">
        <input type="checkbox" checked={acceptedAutoRenewal} onChange={event => setAcceptedAutoRenewal(event.target.checked)} className="mt-1 h-4 w-4 accent-amber-300" />
        <span>Acepto las condiciones de suscripción y el aviso de privacidad, y doy mi consentimiento expreso e informado para el cobro recurrente de {formatCurrency(pendingPrice.amountMinor / 100, locale, currency)} {pendingPrice.billEvery} hasta que cancele.</span>
      </label>
      <div className="mt-3 flex flex-wrap gap-3 text-[11px]">
        <a className="underline text-sky-700" href="https://github.com/OsoPanda1/isabella-ai-tina/blob/feat/genesis-runtime-governance-2027-01-01/docs/legal/SUBSCRIPTION_TERMS_MX.md" target="_blank" rel="noreferrer">Condiciones (borrador)</a>
        <a className="underline text-sky-700" href="https://github.com/OsoPanda1/isabella-ai-tina/blob/feat/genesis-runtime-governance-2027-01-01/docs/legal/BILLING_PRIVACY_NOTICE.md" target="_blank" rel="noreferrer">Privacidad de facturación (borrador)</a>
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => { setPendingPlanId(null); setAcceptedAutoRenewal(false); }} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700">Volver</button>
        <button type="button" disabled={!acceptedAutoRenewal || submitting} onClick={() => void startCheckout()} className="inline-flex items-center justify-center rounded-xl bg-amber-300 px-4 py-2 text-xs font-black text-slate-950 disabled:cursor-not-allowed disabled:opacity-40">
          {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}Continuar a Stripe
        </button>
      </div>
    </div>}

    <p className="mt-4 text-[10px] leading-relaxed text-slate-500">Las condiciones y el aviso de privacidad están en revisión legal. No se efectuará un cobro si falta la configuración de pagos, fiscalidad, persistencia o notificaciones exigida por la política operativa.</p>
  </section>;
};
