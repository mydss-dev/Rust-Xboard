import { expect, it, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import { selectedCoupons, previewCouponBulk, applyCouponBulk } from '../src/domain/coupon-selection'
import { exportSelectedCoupons } from '../src/domain/coupon-export'
import { ReviewRequiredError } from '../src/domain/mutation'

const row = (id: number, show = false): RecordData => ({
  id,
  name: '优惠券 ' + id,
  code: 'FIXTURE_' + id,
  type: 1,
  value: 123,
  show,
  started_at: 1796200000,
  ended_at: 1797200000,
  limit_use: 0,
  limit_use_with_user: null,
  limit_plan_ids: null,
  limit_period: [],
  updated_at: 1,
})
function fixture(input: RecordData[]) {
  let rows = input.map((r) => ({ ...r }))
  const writes: { path: string; id: number }[] = [],
    reads: RecordData[] = [],
    linked = new Set<number>()
  let failAt = 0
  const fetcher = vi.fn<typeof fetch>(async (url, options) => {
    const path = new URL(String(url)).pathname.split('/').pop()!,
      body = JSON.parse(String(options?.body))
    if (String(url).endsWith('/coupon/fetch')) {
      reads.push(body)
      const ids = body.filter?.find((f: RecordData) => f.id === 'id')?.value as number[] | undefined
      const found = ids ? rows.filter((r) => ids.includes(Number(r.id))) : rows
      return new Response(
        JSON.stringify({ data: {
          data: found,
          total: found.length,
          current_page: 1,
          per_page: body.pageSize,
          last_page: 1,
        } }),
      )
    }
    if (String(url).endsWith('/order/fetch')) {
      const id = Number(String(body.filter[0].value).replace('eq:', ''))
      return new Response(
        JSON.stringify({ data: {
          data: linked.has(id) ? [{ id: 1 }] : [],
          total: linked.has(id) ? 1 : 0,
          current_page: 1,
          per_page: 1,
          last_page: 1,
        } }),
      )
    }
    writes.push({ path, id: body.id })
    if (failAt && writes.length === failAt)
      return new Response(JSON.stringify({ message: 'fixture write failed' }), { status: 500 })
    if (path === 'show') rows = rows.map((r) => (r.id === body.id ? { ...r, show: !r.show } : r))
    else if (path === 'drop') rows = rows.filter((r) => r.id !== body.id)
    else throw Error('Unexpected mutation')
    return new Response(JSON.stringify({ data: true }))
  })
  return {
    api: new XboardApi(
      { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' },
      '',
      fetcher,
    ),
    writes,
    reads,
    linked,
    fetcher,
    get rows() {
      return rows
    },
    change(id: number, changes: RecordData) {
      rows = rows.map((r) => (r.id === id ? { ...r, ...changes } : r))
    },
    fail(at: number) {
      failAt = at
    },
  }
}
it('selected export reads exact IDs in chunks, excludes unselected rows and orders deterministically', async () => {
  const f = fixture(Array.from({ length: 103 }, (_, i) => row(i + 1)))
  const ids = Array.from({ length: 102 }, (_, i) => 102 - i),
    result = await selectedCoupons(f.api, ids)
  expect(result.map((r) => r.id)).toEqual([...ids].reverse())
  expect(f.reads.map((r) => (r.filter as RecordData[])[0].value)).toEqual([
    Array.from({ length: 100 }, (_, i) => i + 1),
    [101, 102],
  ])
  expect(f.writes).toEqual([])
})
it.each(
  [[], [0], [-1], [1.5], [1, 1], Array.from({ length: 501 }, (_, i) => i + 1)].map((ids) => ({
    ids,
  })),
)('rejects invalid selection before requests: %j', async ({ ids }) => {
  const f = fixture([])
  await expect(selectedCoupons(f.api, ids)).rejects.toThrow('请选择')
  expect(f.fetcher).not.toHaveBeenCalled()
})
it('missing selected coupons stop export rather than producing an incomplete file', async () => {
  const f = fixture([row(1)])
  await expect(exportSelectedCoupons(f.api, [1, 2])).rejects.toThrow('读取不完整')
  expect(f.writes).toEqual([])
})
it.each(['duplicate', 'wrong-id', 'wrong-total'])(
  'rejects malformed selected responses: %s',
  async (mode) => {
    const data =
      mode === 'duplicate'
        ? [row(1), row(1)]
        : mode === 'wrong-id'
          ? [row(1), row(3)]
          : [row(1), row(2)]
    const api = new XboardApi(
      { apiOrigin: 'https://fixture.invalid', securePath: 'fixture' },
      '',
      async () =>
        new Response(
          JSON.stringify({ data: {
            data,
            total: mode === 'wrong-total' ? 3 : 2,
            current_page: 1,
            per_page: 100,
            last_page: 1,
          } }),
        ),
    )
    await expect(selectedCoupons(api, [1, 2])).rejects.toThrow('读取不完整')
  },
)
it('CSV preserves actual enabled state, cents, percentages, zero, null and escapes formula cells', async () => {
  const a = {
      ...row(1, true),
      name: ' =formula,"quoted"\nline',
      limit_plan_ids: [1, 9],
      limit_period: ['monthly', 'plugin_period'],
    },
    b = { ...row(2), type: 2, value: 25 }
  const f = fixture([a, b]),
    exported = await exportSelectedCoupons(f.api, [2, 1]),
    csv = await exported.blob.text()
  expect(exported.count).toBe(2)
  expect(csv).toContain(
    '"1","\' =formula,""quoted""\nline","FIXTURE_1","固定金额","1.23","","已开启"',
  )
  expect(csv).toContain('"FIXTURE_2","按比例减免","","25","已关闭"')
  expect(csv).toContain('"0","不限"')
  expect(csv).toContain('"1; 9","月付; plugin_period"')
  expect(f.writes).toEqual([])
})
it('bulk enable skips already enabled coupons and bulk disable skips already disabled coupons', async () => {
  const f = fixture([row(1), row(2, true), row(3)])
  const preview = await previewCouponBulk(f.api, [3, 2, 1], 'enable'),
    confirmed: number[] = []
  expect(preview.skipped.unchanged).toBe(1)
  await applyCouponBulk(f.api, preview, (id) => confirmed.push(id))
  expect(confirmed).toEqual([1, 3])
  expect(f.rows.every((r) => r.show)).toBe(true)
  const disable = await previewCouponBulk(f.api, [1, 2], 'disable')
  await applyCouponBulk(f.api, disable, () => {})
  const skip = await previewCouponBulk(f.api, [1, 2, 3], 'disable')
  expect(skip.eligible.map((r) => r.id)).toEqual([3])
  expect(skip.skipped.unchanged).toBe(2)
})
it('delete preview includes enabled and order-linked coupons as supported by the original API', async () => {
  const f = fixture([row(1), row(2, true), row(3)])
  f.linked.add(3)
  const preview = await previewCouponBulk(f.api, [1, 2, 3], 'delete')
  expect(preview.skipped).toEqual({ unchanged: 0 })
  expect(preview.eligible.map((r) => r.id)).toEqual([1, 2, 3])
  await applyCouponBulk(f.api, preview, () => {})
  expect(f.rows).toEqual([])
  expect(f.writes).toEqual([
    { path: 'drop', id: 1 },
    { path: 'drop', id: 2 },
    { path: 'drop', id: 3 },
  ])
})

it('does not add an order-reference gate after deletion preview', async () => {
  const f = fixture([row(1)]),
    preview = await previewCouponBulk(f.api, [1], 'delete')
  f.linked.add(1)
  await applyCouponBulk(f.api, preview, () => {})
  expect(f.writes).toEqual([{ path: 'drop', id: 1 }])
})
it.each([{ show: true }, { limit_use: 10 }, { code: 'CHANGED_CODE' }])(
  'state or rule changes after confirmation stop the batch before writes: %j',
  async (changes) => {
    const f = fixture([row(1), row(2)]),
      preview = await previewCouponBulk(f.api, [1, 2], 'enable')
    f.change(2, changes)
    await expect(applyCouponBulk(f.api, preview, () => {})).rejects.toThrow('已变化')
    expect(f.writes).toEqual([])
  },
)

it('a failed second mutation stops subsequent writes and reports only confirmed records', async () => {
  const f = fixture([row(1), row(2), row(3)]),
    preview = await previewCouponBulk(f.api, [1, 2, 3], 'enable'),
    confirmed: number[] = []
  f.fail(2)
  await expect(applyCouponBulk(f.api, preview, (id) => confirmed.push(id))).rejects.toBeInstanceOf(
    ReviewRequiredError,
  )
  expect(confirmed).toEqual([1])
  expect(f.writes.map((w) => w.id)).toEqual([1, 2])
  expect(f.rows.map((r) => r.show)).toEqual([true, false, false])
})
