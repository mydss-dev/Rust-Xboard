import { it, expect, vi } from 'vitest'
import { orderPeriodFilter, orderPeriodLabel, assignOrder } from '../src/domain/order'
import { userView, userPayload } from '../src/domain/user'
import { XboardApi } from '../src/api/client'
import { fieldsToDraft, changedFields, type FieldSpec } from '../src/domain/forms'

it('queries both stored modern and legacy order periods while displaying the same Chinese label', () => {
  expect(orderPeriodFilter('month_price')).toEqual(['monthly', 'month_price'])
  expect(orderPeriodFilter('reset_price')).toEqual(['reset_traffic', 'reset_price'])
  expect(orderPeriodLabel('monthly')).toBe('月付')
  expect(orderPeriodLabel('month_price')).toBe('月付')
  expect(() => orderPeriodFilter('unknown')).toThrow()
})
it('edits used upload/download in GiB and keeps the API payload in bytes', () => {
  const original = {
    id: 1,
    invite_user_id: null,
    u: 1073741825,
    d: 2048,
    transfer_enable: 4294967296,
  }
  expect(userView(original).upload_gib).toBe(1)
  expect(userView(original).download_gib).toBe(0.000002)
  const fields: FieldSpec[] = [
    { key: 'upload_gib', label: '上行', kind: 'number' },
    { key: 'download_gib', label: '下行', kind: 'number' },
    { key: 'remarks', label: '备注' },
  ]
  const changes = changedFields(
    userView(original),
    { ...fieldsToDraft(userView(original), fields), remarks: '改备注' },
    fields,
  )
  expect(userPayload(original, changes)).not.toHaveProperty('u')
  expect(userPayload(original, changes)).not.toHaveProperty('d')
  expect(userPayload(original, { upload_gib: 1.5, download_gib: 0.5 })).toEqual({
    id: 1,
    u: 1610612736,
    d: 536870912,
    invite_user_email: null,
  })
  expect(userPayload(original, { remarks: '改备注' })).not.toHaveProperty('u')
  expect(() => userPayload(original, { upload_gib: -1 })).toThrow()
})
it('rejects a created order returned with a different period instead of reporting success', async () => {
  const json = (data: unknown) => new Response(JSON.stringify({ data }))
  const f = vi
    .fn()
    .mockResolvedValueOnce(json('new-trade'))
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ data: {
          data: [{ id: 1, trade_no: 'new-trade' }],
          total: 1,
          current_page: 1,
          per_page: 10,
          last_page: 1,
        } }),
      ),
    )
    .mockResolvedValueOnce(
      json({
        id: 1,
        trade_no: 'new-trade',
        total_amount: 100,
        plan_id: 1,
        status: 0,
        user: { email: 'qa@example.test' },
        period: 'year_price',
      }),
    )
  const api = new XboardApi({ apiOrigin: 'https://preview.invalid', securePath: 'test' }, '', f)
  await expect(
    assignOrder(api, { email: 'qa@example.test', plan_id: 1, amount: 1, period: 'month_price' }),
  ).rejects.toThrow('回读')
  expect(f).toHaveBeenCalledTimes(3)
})
