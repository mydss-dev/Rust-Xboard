import test from 'node:test'
import assert from 'node:assert/strict'
import { getOrderAmounts, getStoredPayable, quotePayment } from '../src/lib/order-amounts.ts'

const method = (fixed, percent) => ({id: 1, name: 'Test', icon: null, handling_fee_fixed: fixed, handling_fee_percent: percent})
test('gateway quote follows integer cents and basis-point half-up rounding', () => {
  assert.deepEqual(quotePayment(1234, method(null, null)), {handling: 0, payable: 1234})
  assert.deepEqual(quotePayment(1234, method(50, null)), {handling: 50, payable: 1284})
  assert.deepEqual(quotePayment(101, method(null, 2.5)), {handling: 3, payable: 104})
  assert.deepEqual(quotePayment(100, method(2, 0.5)), {handling: 3, payable: 103})
  assert.deepEqual(quotePayment(0, method(50, 100)), {handling: 0, payable: 0})
  assert.deepEqual(quotePayment(3333333, method(0, 1.23)), {handling: 41000, payable: 3374333})
})

test('historical order uses stored amounts rather than the current plan price', () => {
  const order = {plan: {month_price: 99999}, total_amount: 700, handling_amount: 15, balance_amount: 100, discount_amount: 200, surplus_amount: 100, surplus_credit: null}
  assert.deepEqual(getOrderAmounts(order), {price: 1100, balance: 100, discount: 200, appliedSurplus: 100, credit: 0, handling: 15, payable: 715})
  assert.equal(getStoredPayable(order), 715)
  assert.deepEqual(getOrderAmounts({...order, total_amount: 0, handling_amount: null, balance_amount: null, surplus_amount: 1500, surplus_credit: 600}), {price: 1100, balance: 0, discount: 200, appliedSurplus: 900, credit: 600, handling: 0, payable: 0})
  assert.deepEqual(getOrderAmounts({total_amount: 300, handling_amount: null, balance_amount: null, discount_amount: null, surplus_amount: null, surplus_credit: null}), {price: 300, balance: 0, discount: 0, appliedSurplus: 0, credit: 0, handling: 0, payable: 300})
})

test('invalid or incomplete amounts cannot yield a misleading quote', () => {
  for (const bad of [method(undefined, 0), method(-1, 0), method(0, NaN), method(0, 100.01), method(0, 0.001), method(0, undefined), method(0, '2.5')]) {
    assert.equal(quotePayment(100, bad), null)
  }
  assert.equal(quotePayment(-1, method(0, 1)), null)
  assert.equal(quotePayment(Number.MAX_SAFE_INTEGER, method(100, 1)), null)
  assert.equal(getStoredPayable({total_amount: 100, handling_amount: undefined}), null)
  assert.equal(getOrderAmounts({total_amount: 100, handling_amount: null, balance_amount: null, discount_amount: null, surplus_amount: 1, surplus_credit: 2}), null)
})
