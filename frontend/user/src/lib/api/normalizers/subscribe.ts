import type { Plan, SubscribeInfo } from '@/lib/api/types'
export type RawSubscribeInfo = Omit<SubscribeInfo, 'plan' | 'currentPlan'> & {
  plan?: string | (Partial<Plan> & {reset_traffic_method?: number | null}) | null
}
export function normalizeSubscribeInfo(subscribe: RawSubscribeInfo): SubscribeInfo {
  const plan = typeof subscribe.plan === 'object' ? subscribe.plan : null
  return {
    ...subscribe,
    reset_traffic_method: plan ? plan.reset_traffic_method : subscribe.reset_traffic_method,
    plan: typeof subscribe.plan === 'string' ? subscribe.plan : plan?.name ?? null,
    currentPlan: plan && typeof plan.id === 'number' && plan.id === subscribe.plan_id && typeof plan.name === 'string'
      ? plan as Plan : null,
  }
}
