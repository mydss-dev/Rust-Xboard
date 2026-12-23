export function couponDiscount(coupon: { type: number; value: number }, amount: number) {
  if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isFinite(coupon.value) || coupon.value < 0) throw new Error('优惠券金额无效')
  const discount = coupon.type === 1 ? coupon.value : coupon.type === 2 ? Math.round(amount * coupon.value / 100) : NaN
  if (!Number.isSafeInteger(discount) || discount < 0) throw new Error('优惠券类型或金额无效')
  return Math.min(amount, discount)
}

export function orderDiscountBreakdown(amount: number, couponAmount = 0, memberPercent = 0) {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('订单金额无效')
  if (!Number.isSafeInteger(couponAmount) || couponAmount < 0) throw new Error('优惠券金额无效')
  if (!Number.isSafeInteger(memberPercent)) throw new Error('会员折扣无效')
  const coupon = Math.min(amount, couponAmount)
  const rawMember = memberPercent > 0
    ? Number((BigInt(amount) * BigInt(memberPercent) + 50n) / 100n)
    : 0
  const member = Math.min(rawMember, amount - coupon)
  return { coupon, member, total: coupon + member, payable: amount - coupon - member }
}
