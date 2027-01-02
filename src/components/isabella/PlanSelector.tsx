import { SubscriptionPlans } from "../Billing/SubscriptionPlans";

/**
 * @deprecated Use SubscriptionPlans directly. This compatibility wrapper keeps
 * legacy callers on the canonical server-authoritative billing interface and
 * deliberately ignores caller-supplied plan IDs/prices/cycles.
 */
export interface SubscriptionTier {
  id: string;
  name: string;
  price: string;
  billing: string;
  description: string;
  badge?: string;
  icon: "free" | "personal" | "creator" | "enterprise";
  features: string[];
}
interface PlanSelectorProps {
  currentPlanId: string | null;
  onSelectPlan: (planId: string, billingCycle: "monthly" | "yearly") => void;
}

export function PlanSelector(_props: PlanSelectorProps) {
  return <SubscriptionPlans locale="es-MX" currency="USD" />;
}
