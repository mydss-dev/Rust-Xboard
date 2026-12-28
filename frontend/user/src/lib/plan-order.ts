export function planOrderPayload(planId: number, period: string, couponCode: string) {
  const coupon = couponCode.trim()
  return {
    plan_id: planId,
    period,
    ...(coupon ? { coupon_code: coupon } : {}),
  }
}

import type { Plan } from '@/lib/api/types'
const recurringKeys = ['month_price', 'quarter_price', 'half_year_price', 'year_price', 'two_year_price', 'three_year_price'] as const
export function hasPlanPrice(price?: number | null) {
  return price != null && Number.isSafeInteger(price) && price >= 0
}
export function splitPlanOffers(plans: Plan[]) {
  return {
    recurring: plans.filter(plan => recurringKeys.some(key => hasPlanPrice(plan[key]))),
    oneTime: plans.filter(plan => hasPlanPrice(plan.onetime_price)),
  }
}
