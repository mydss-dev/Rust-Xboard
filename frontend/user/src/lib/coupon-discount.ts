export function couponDiscount(coupon: { type: number; value: number }, amount: number) {
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isFinite(coupon.value) || coupon.value < 0) throw new Error('优惠券金额无效')
  const discount = coupon.type === 1 ? coupon.value : coupon.type === 2 ? Math.round(amount * coupon.value / 100) : NaN
  if (!Number.isSafeInteger(discount) || discount < 0) throw new Error('优惠券类型或金额无效')
  return Math.min(amount, discount)
}
