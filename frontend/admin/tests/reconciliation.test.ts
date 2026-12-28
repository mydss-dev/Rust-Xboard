import { describe, expect, it, vi } from 'vitest'
import { XboardApi, ApiError } from '../src/api/client'
import {
  fetchReconciliation,
  updateReconciliation,
  type ReconciliationRow,
} from '../src/domain/reconciliation'
import { navigation, navigationLabel } from '../src/app/navigation'

const row: ReconciliationRow = {
  id: 12,
  order_id: 47,
  trade_no: 'fixture-order',
  user_id: 8,
  payment_id: 2,
  callback_no: 'fixture-callback',
  paid_amount: 1299,
  order_status: 2,
  reason: 'late_payment',
  status: 'pending_refund',
  notes: null,
  created_at: 1735459200,
  updated_at: 1735459200,
}
const config = { apiOrigin: 'https://backend.example', securePath: 'fixture' }
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const page = (data: unknown[]) => ({
  data: { data, total: 21, current_page: 2, per_page: 20, last_page: 2 },
})

describe('payment reconciliation Rust contract', () => {
  it('exposes the payment reconciliation entry under subscription management', () => {
    expect(
      navigation
        .find((section) => section.id === 'subscriptions')
        ?.items.some(([route]) => route === '/reconciliation'),
    ).toBe(true)
    expect(navigationLabel('/reconciliation')).toBe('支付对账')
  })
  it('reads the actual PaymentReconciliationDto and pagination with a filtered POST', async () => {
    const fetcher = vi.fn(async () => json(page([row])))
    const api = new XboardApi(config, 'Bearer fixture', fetcher)
    const result = await fetchReconciliation(api, 2, 20, 'pending_refund')
    expect(result.data).toEqual([row])
    expect(result.total).toBe(21)
    expect(result.last_page).toBe(2)
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://backend.example/api/v2/fixture/order/reconciliation/fetch')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({
      current: 2,
      page_size: 20,
      status: 'pending_refund',
    })
    expect(init.headers).toMatchObject({ Authorization: 'Bearer fixture' })
  })
  it('uses null for an unfiltered list and surfaces malformed rows', async () => {
    const fetcher = vi.fn(async () => json(page([{ ...row, paid_amount: '1299' }])))
    await expect(
      fetchReconciliation(new XboardApi(config, '', fetcher), 1, 20, ''),
    ).rejects.toBeInstanceOf(ApiError)
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toEqual({ current: 1, page_size: 20, status: null })
  })
  it.each(['refunded', 'confirmed'] as const)(
    'marks %s with only id and status, never a payment or refund request',
    async (status) => {
      const fetcher = vi.fn(async () => json({ data: true }))
      await updateReconciliation(new XboardApi(config, '', fetcher), row, status)
      expect(fetcher).toHaveBeenCalledOnce()
      const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
      expect(url).toBe('https://backend.example/api/v2/fixture/order/reconciliation/update')
      expect(JSON.parse(String(init.body))).toEqual({ id: 12, status })
    },
  )
  it('does not submit a terminal row or treat false response as success', async () => {
    const fetcher = vi.fn(async () => json({ data: false }))
    const api = new XboardApi(config, '', fetcher)
    await expect(
      updateReconciliation(api, { ...row, status: 'confirmed' }, 'refunded'),
    ).rejects.toBeInstanceOf(ApiError)
    expect(fetcher).not.toHaveBeenCalled()
    await expect(updateReconciliation(api, row, 'refunded')).rejects.toMatchObject({
      uncertain: true,
    })
    expect(fetcher).toHaveBeenCalledOnce()
  })
  it('surfaces the backend already-handled failure without retrying', async () => {
    const fetcher = vi.fn(async () =>
      json({ status: 'fail', message: '对账记录不存在或已处理' }, 400),
    )
    await expect(
      updateReconciliation(new XboardApi(config, '', fetcher), row, 'confirmed'),
    ).rejects.toThrow('对账记录不存在或已处理')
    expect(fetcher).toHaveBeenCalledOnce()
  })
})
