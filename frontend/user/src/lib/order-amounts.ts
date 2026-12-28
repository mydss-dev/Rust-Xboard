import type { Order, OrderDetail, PaymentMethod } from '@/lib/api/types'

function nonnegativeCents(value: number | null): number | null {
  if (value === null) return 0
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

export function getStoredPayable(order: Pick<Order, 'total_amount' | 'handling_amount'>) {
  const handling = nonnegativeCents(order.handling_amount)
  const total = order.total_amount
  if (!Number.isSafeInteger(total) || total < 0 || handling === null || !Number.isSafeInteger(total + handling)) return null
  return total + handling
}

// Reconstruct the price from the order's own amounts, not the current plan.
export function getOrderAmounts(order: OrderDetail) {
  const total = nonnegativeCents(order.total_amount)
  const balance = nonnegativeCents(order.balance_amount)
  const discount = nonnegativeCents(order.discount_amount)
  const surplus = nonnegativeCents(order.surplus_amount)
  const credit = nonnegativeCents(order.surplus_credit)
  const handling = nonnegativeCents(order.handling_amount)
  if (total === null || balance === null || discount === null || surplus === null || credit === null || handling === null || credit > surplus) return null
  if (!Number.isSafeInteger(order.total_amount)) return null
  const appliedSurplus = surplus - credit
  const price = total + balance + discount + appliedSurplus
  const payable = getStoredPayable(order)
  if (!Number.isSafeInteger(price) || payable === null) return null
  return { price, balance, discount, appliedSurplus, credit, handling, payable }
}

// Rust compute_handling_amount uses basis points and integer half-up rounding.
// Free orders never reach gateway checkout and are explicitly fee-exempt.
export function quotePayment(total: number, method: PaymentMethod) {
  if (!Number.isSafeInteger(total) || total < 0) return null
  if (total === 0) return { handling: 0, payable: 0 }
  const fixed = nonnegativeCents(method.handling_fee_fixed)
  const percent = method.handling_fee_percent
  if (fixed === null || (percent !== null && (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0 || percent > 100))) return null
  const bps = Math.round((percent ?? 0) * 100)
  if (Math.abs((percent ?? 0) * 100 - bps) > 1e-8) return null
  const handling = Number((BigInt(total) * BigInt(bps) + 5000n) / 10000n) + fixed
  const payable = total + handling
  if (!Number.isSafeInteger(handling) || !Number.isSafeInteger(payable)) return null
  return { handling, payable }
}
