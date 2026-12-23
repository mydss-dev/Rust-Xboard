export function planOrderPayload(planId: number, period: string, couponCode: string) {
  const coupon = couponCode.trim()
  return {
    plan_id: planId,
    period,
    ...(coupon ? { coupon_code: coupon } : {}),
  }
}
