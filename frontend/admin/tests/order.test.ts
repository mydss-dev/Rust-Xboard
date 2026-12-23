import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  changeOrderState,
  updateCommission,
  assignOrder,
  defaultOrderAmount,
} from '../src/domain/order'
const order = {
  id: 9,
  trade_no: 'fixture-trade',
  status: 0,
  commission_status: 0,
  total_amount: 1234,
  plan_id: 3,
  period: 'month_price',
}
const json = (data: unknown) => new Response(JSON.stringify({ data }))
const api = (fetcher: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://backend.example', securePath: 'x' }, '', fetcher)
it('uses modern plan prices as yuan and clears an unavailable period instead of retaining the old amount', () => {
  const plan = { prices: { monthly: 12.34, yearly: null } }
  expect(defaultOrderAmount(plan, 'month_price')).toBe(12.34)
  expect(defaultOrderAmount(plan, 'year_price')).toBeNull()
  expect(defaultOrderAmount(undefined, 'month_price')).toBeNull()
})
it('converts the yuan default to cents only when creating the order', async () => {
  const fetchPlans = vi.fn().mockResolvedValueOnce(json([{ prices: { monthly: 1234 } }]))
  const [plan] = await api(fetchPlans).list('plan/fetch')
  const amount = defaultOrderAmount(plan, 'month_price')
  expect(amount).toBe(12.34)
  const f = vi
    .fn()
    .mockResolvedValueOnce(json('new-trade'))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ data: {
          data: [{ id: 9, trade_no: 'new-trade' }],
          total: 1,
          current_page: 1,
          per_page: 10,
          last_page: 1,
        } }),
      ),
    )
    .mockResolvedValueOnce(
      json({ ...order, trade_no: 'new-trade', user: { email: 'fixture@preview.invalid' } }),
    )
  await assignOrder(api(f), {
    email: 'fixture@preview.invalid',
    plan_id: 3,
    period: 'month_price',
    amount,
  })
  expect(JSON.parse(f.mock.calls[0][1].body).total_amount).toBe(1234)
})
it('rechecks pending status before a cancel, then verifies actual canceled state', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(order))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json({ ...order, status: 2 }))
  expect((await changeOrderState(api(f), order, 'cancel')).status).toBe(2)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ trade_no: order.trade_no })
})
it('rejects a status race before changing an order', async () => {
  const f = vi.fn(async () => json({ ...order, status: 3 }))
  await expect(changeOrderState(api(f), order, 'cancel')).rejects.toThrow('状态已变化')
  expect(f).toHaveBeenCalledOnce()
})
it('distinguishes paid-but-provisioning from a completed order', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(order))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json({ ...order, status: 1 }))
  expect((await changeOrderState(api(f), order, 'paid')).status).toBe(1)
})
it('does not allow a settled commission to be sent for payout again', async () => {
  const settled = { ...order, status: 3, commission_status: 2 }
  const f = vi.fn(async () => json(settled))
  await expect(updateCommission(api(f), settled, 1)).rejects.toThrow('待确认')
  expect(f).toHaveBeenCalledOnce()
})
it('rejects commission approval on unpaid or zero-commission orders', async () => {
  const f = vi.fn(async () => json(order))
  await expect(updateCommission(api(f), order, 1)).rejects.toThrow('有效佣金')
  expect(f).toHaveBeenCalledOnce()
})
it('creates an unpaid order in cents and never calls paid automatically', async () => {
  const full = { ...order, user: { email: 'child@example.test' } }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(order.trade_no))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ data: { total: 1, current_page: 1, per_page: 10, last_page: 1, data: [order] } }),
      ),
    )
    .mockResolvedValueOnce(json(full))
  await assignOrder(api(f), {
    email: 'child@example.test',
    plan_id: 3,
    period: 'month_price',
    amount: '12.34',
  })
  expect(JSON.parse(f.mock.calls[0][1].body).total_amount).toBe(1234)
  expect(f.mock.calls.every((c) => !String(c[0]).endsWith('/paid'))).toBe(true)
})
