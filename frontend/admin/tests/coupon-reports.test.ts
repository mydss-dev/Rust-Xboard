import { expect, it, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import {
  couponOrderQuery,
  couponReportRange,
  couponUsagePage,
  couponLabels,
  couponUsageUsers,
  recentCouponDays,
  resolveCouponOrderSearch,
  type CouponReportFilters,
} from '../src/domain/coupon-reports'

const filters: CouponReportFilters = {
  start: '2026-12-01',
  end: '2026-12-03',
  couponId: '',
  userId: '',
  status: 'all',
}
const timestamp = (day = '2026-12-02') => new Date(day + 'T12:00:00').getTime() / 1000
const row = (id: number, extra: RecordData = {}) => ({
  id,
  coupon_id: 7,
  user_id: 9,
  trade_no: `ORDER-${id}`,
  status: 3,
  created_at: timestamp(),
  total_amount: 12345,
  balance_amount: 55,
  discount_amount: 789,
  ...extra,
})
const api = (f: typeof fetch) =>
  new XboardApi(
    { apiOrigin: 'https://fixture.invalid', securePath: 'test' },
    'Bearer fixture-only',
    f,
  )
const response = (rows: unknown[], total = rows.length, current = 1, size = 100) =>
  new Response(
    JSON.stringify({ data: {
      data: rows,
      total,
      current_page: current,
      per_page: size,
      last_page: Math.max(1, Math.ceil(total / size)),
    } }),
  )

it('uses an exclusive next local midnight, exact IDs, real status arrays and deterministic ordering', () => {
  const q = couponOrderQuery({ ...filters, couponId: '7', userId: '9', status: '0' }, 2, 20)
  expect(q).toEqual({
    current: 2,
    pageSize: 20,
    filter: [
      { id: 'coupon_id', value: 'eq:7' },
      { id: 'created_at', value: 'gte:' + new Date('2026-12-01T00:00:00').getTime() / 1000 },
      { id: 'created_at', value: 'lt:' + new Date('2026-12-04T00:00:00').getTime() / 1000 },
      { id: 'user_id', value: 'eq:9' },
      { id: 'status', value: [0] },
    ],
    sort: [{ id: 'id', desc: true }],
  })
  expect(couponOrderQuery(filters, 1, 20).filter[0]).toEqual({ id: 'coupon_id', value: 'gt:0' })
  expect(recentCouponDays(7, new Date('2026-12-03T12:00:00'))).toEqual({
    start: '2026-11-27',
    end: '2026-12-03',
  })
})
it('rejects invalid dates, reversed or overlong ranges, invalid IDs and status before requesting', () => {
  for (const change of [
    { start: '2026-02-30' },
    { start: '2026-12-04' },
    { start: '2024-01-01' },
    { couponId: '0' },
    { couponId: '7 or 1=1' },
    { userId: '9007199254740993' },
    { status: '5' },
  ])
    expect(() => couponOrderQuery({ ...filters, ...change }, 1, 20)).toThrow()
})
it('keeps the inclusive end day and validates returned filter scope and identity', async () => {
  const { until } = couponReportRange(filters)
  const r = await couponUsagePage(
    api(vi.fn().mockResolvedValue(response([row(1, { created_at: until - 1 })], 1, 1, 20))),
    filters,
    1,
    20,
  )
  expect(r.rows[0].createdAt).toBe(until - 1)
  for (const change of [
    { created_at: until },
    { created_at: until - 86400000 * 10 },
    { coupon_id: null },
    { status: 8 },
    { id: 0 },
    { trade_no: '' },
  ])
    await expect(
      couponUsagePage(
        api(vi.fn().mockResolvedValue(response([row(1, change)], 1, 1, 20))),
        filters,
        1,
        20,
      ),
    ).rejects.toThrow()
  for (const [change, request] of [
    [{ coupon_id: 8 }, { couponId: '7' }],
    [{ user_id: 10 }, { userId: '9' }],
    [{ status: 2 }, { status: '3' }],
  ] as [RecordData, Partial<CouponReportFilters>][])
    await expect(
      couponUsagePage(
        api(vi.fn().mockResolvedValue(response([row(1, change)], 1, 1, 20))),
        { ...filters, ...request },
        1,
        20,
      ),
    ).rejects.toThrow('不匹配')
})
it('looks up only visible coupon IDs, keeps missing identities as IDs, and strips unrelated fields', async () => {
  const f = vi
    .fn()
    .mockResolvedValue(response([{ id: 7, name: 'Welcome', code: 'WELCOME', secret: 'not-in-ui' }]))
  expect(await couponLabels(api(f), [7, 8])).toEqual({ 7: { name: 'Welcome', code: 'WELCOME' } })
  expect(JSON.parse(f.mock.calls[0][1].body).filter).toEqual([{ id: 'id', value: [7, 8] }])
  await expect(
    couponLabels(
      api(vi.fn().mockResolvedValue(response([{ id: 9, name: 'Other', code: 'OTHER' }]))),
      [7],
    ),
  ).rejects.toThrow('不匹配')
})

it('resolves exact coupon codes and email addresses into the existing numeric order filters', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(response([{ id: 7, code: 'SAVE20' }]))
    .mockResolvedValueOnce(response([{ id: 9, email: 'user@fixture.invalid' }]))
    .mockResolvedValueOnce(response([{ id: 5, code: '12345' }]))
  const a = api(f)
  expect(await resolveCouponOrderSearch(a, ' SAVE20 ')).toEqual({ couponId: '7' })
  expect(await resolveCouponOrderSearch(a, ' USER@fixture.invalid ')).toEqual({ userId: '9' })
  expect(await resolveCouponOrderSearch(a, '码:12345')).toEqual({ couponId: '5' })
  expect(await resolveCouponOrderSearch(a, '9')).toEqual({ userId: '9' })
  expect(await resolveCouponOrderSearch(a, '券#7')).toEqual({ couponId: '7' })
  expect(f).toHaveBeenCalledTimes(3)
  expect(f.mock.calls.every(([url]) => !new URL(url).search)).toBe(true)
  expect(JSON.parse(f.mock.calls[0][1].body).filter).toEqual([{ id: 'code', value: ['SAVE20'] }])
  expect(JSON.parse(f.mock.calls[1][1].body).filter).toEqual([
    { id: 'email', value: 'eq:user@fixture.invalid' },
  ])
})

it('does not widen a missing or mismatched coupon lookup to all orders', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(response([]))
    .mockResolvedValueOnce(response([{ id: 13, code: 'UNRELATED' }]))
    .mockResolvedValueOnce(response([]))
  const a = api(f)
  await expect(resolveCouponOrderSearch(a, 'MISSING')).rejects.toThrow('没找到这个优惠码')
  await expect(resolveCouponOrderSearch(a, 'MISMATCH')).rejects.toThrow('查询结果不匹配')
  await expect(resolveCouponOrderSearch(a, 'missing@fixture.invalid')).rejects.toThrow(
    '没找到这个邮箱',
  )
  expect(f).toHaveBeenCalledTimes(3)
})

it('reads only record fields and no longer depends on payment or discount amounts', async () => {
  const f = vi.fn().mockResolvedValueOnce(
    response(
      [
        row(1, {
          total_amount: undefined,
          balance_amount: undefined,
          discount_amount: undefined,
        }),
      ],
      1,
      1,
      20,
    ),
  )
  const result = await couponUsagePage(api(f), filters, 1, 20)
  expect(result.rows[0]).toEqual({
    id: 1,
    couponId: 7,
    userId: 9,
    tradeNo: 'ORDER-1',
    status: 3,
    createdAt: timestamp(),
  })
})

it('enriches only visible user IDs with email and rejects unrelated results', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(
      response([{ id: 9, email: 'user@fixture.invalid', sensitive: 'discard' }]),
    )
  expect(await couponUsageUsers(api(f), [9, 10, 9])).toEqual({ 9: 'user@fixture.invalid' })
  expect(JSON.parse(f.mock.calls[0][1].body).filter).toEqual([{ id: 'id', value: [9, 10] }])
  const g = vi.fn().mockResolvedValueOnce(response([{ id: 11, email: 'other@fixture.invalid' }]))
  await expect(couponUsageUsers(api(g), [9])).rejects.toThrow('条件不匹配')
})
