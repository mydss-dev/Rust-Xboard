import { it, expect, vi } from 'vitest'
import { XboardApi } from '../src/api/client'
import {
  couponQuery,
  couponPayload,
  couponList,
  couponDetail,
  saveCoupon,
  toggleCoupon,
  removeCoupon,
  couponAvailability,
  couponView,
  newCoupon,
} from '../src/domain/coupon'
import { requiresReview } from '../src/domain/mutation'
const api = (f: typeof fetch) =>
    new XboardApi({ apiOrigin: 'https://backend.invalid', securePath: 'test' }, '', f),
  row = {
    id: 7,
    name: 'fixture',
    code: 'FIXTURE_2026',
    type: 1,
    value: 123,
    show: false,
    started_at: 1796200000,
    ended_at: 1796300000,
    limit_use: 0,
    limit_use_with_user: null,
    limit_plan_ids: null,
    limit_period: [],
    created_at: 100,
    updated_at: 100,
  },
  page = (rows: unknown[], total = rows.length) =>
    new Response(
      JSON.stringify({ data: {
        data: rows,
        total,
        current_page: 1,
        per_page: 20,
        last_page: Math.max(1, Math.ceil(total / 20)),
      } }),
    ),
  json = (data: unknown) => new Response(JSON.stringify({ data }))
it('matches original unrestricted initial use counters', () => {
  expect(newCoupon()).toMatchObject({ value: 0, limit_use: null, limit_use_with_user: null })
})
it('sends one coupon keyword and exact disabled-state arrays', () => {
  expect(couponQuery({ current: 2, pageSize: 20, search: ' TEST ', state: '0' })).toEqual({
    current: 2,
    pageSize: 20,
    keyword: 'TEST',
    filter: [{ id: 'show', value: [0] }],
  })
})
it('fetches full records using an exact id array instead of a nonexistent detail route', async () => {
  const f = vi.fn().mockResolvedValue(page([row]))
  expect((await couponDetail(api(f), 7)).code).toBe(row.code)
  expect(JSON.parse(f.mock.calls[0][1].body).filter).toEqual([{ id: 'id', value: [7] }])
  await expect(couponDetail(api(vi.fn().mockResolvedValue(page([]))), 7)).rejects.toThrow('不存在')
})
it('combines a shared name-or-code keyword with exact type and enabled filters', () => {
  expect(
    couponQuery({ current: 1, pageSize: 20, search: '活动', state: '1', type: '2' }).filter,
  ).toEqual([
    { id: 'show', value: [1] },
    { id: 'type', value: [2] },
  ])
  expect(
    couponQuery({ current: 1, pageSize: 20, search: '', state: 'all', type: 'all' }).filter,
  ).toEqual([])
  expect(() =>
    couponQuery({
      current: 1,
      pageSize: 20,
      search: '',
      state: 'all',
      type: '3' as '1',
    }),
  ).toThrow('查询参数')
})
it('marks list POST queries as read-only and retains pagination metadata', async () => {
  const f = vi.fn().mockResolvedValue(page([row], 21))
  const result = await couponList(api(f), {
    current: 1,
    pageSize: 20,
    search: '',
    state: 'all',
  })
  expect(result.total).toBe(21)
  expect(result.last_page).toBe(2)
  try {
    await couponList(api(vi.fn().mockRejectedValue(Error('offline'))), {
      current: 1,
      pageSize: 20,
      search: '',
      state: 'all',
    })
    expect.fail()
  } catch (e) {
    expect(requiresReview(e)).toBe(false)
  }
})
it('converts fixed yuan to cents but treats percentage as an integer discount amount, preserving 0 and null', () => {
  expect(couponView(row).discount_input).toBe(1.23)
  const p = couponPayload(row, { discount_input: '0.29' })
  expect(p.value).toBe(29)
  expect(p.limit_use).toBe(0)
  expect(p.limit_use_with_user).toBeNull()
  expect(couponPayload(row, { type: 2, discount_input: 20 }).value).toBe(20)
  expect(() => couponPayload(row, { discount_input: '1.001' })).toThrow('两位小数')
  expect(() => couponPayload(row, { type: 2, discount_input: 2.5 })).toThrow('整数')
})
it('whitelists rules and never sends ignored show or CSV generate_count flags', () => {
  const p = couponPayload(row, { show: true, generate_count: 500 })
  expect(p).not.toHaveProperty('show')
  expect(p).not.toHaveProperty('generate_count')
  expect(p).not.toHaveProperty('created_at')
  expect(couponPayload(row, { code: 'OTHER' }).code).toBe('OTHER')
})
it('requires a fresh numeric value after type switching and validates range and validity order', () => {
  expect(() => couponPayload(row, { type: 2 })).toThrow('重新填写')
  for (const discount_input of [-1, 101])
    expect(() => couponPayload(row, { type: 2, discount_input })).toThrow('比例')
  expect(() => couponPayload(row, { ended_at: row.started_at })).toThrow('晚于')
  expect(() => couponPayload(row, { ended_at: 2200000000 })).toThrow('2038')
  expect(() => couponPayload(row, { limit_use: -1 })).toThrow('非负整数')
})
it('preserves untouched unknown periods and string plan IDs but refuses adding unknown periods', () => {
  const old = { ...row, limit_plan_ids: ['5'], limit_period: ['plugin_period'] }
  expect(couponPayload(old, { name: 'renamed' }).limit_plan_ids).toEqual(['5'])
  expect(couponPayload(old, {}).limit_period).toEqual(['plugin_period'])
  expect(() => couponPayload(row, { limit_period: ['plugin_period'] })).toThrow('无效周期')
})
it('creates exactly one disabled coupon without invoking bulk CSV generation', async () => {
  const input = { ...row, id: undefined },
    f = vi
      .fn()
      .mockResolvedValueOnce(page([]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(page([row]))
  expect((await saveCoupon(api(f), input, {})).show).toBe(false)
  expect(f.mock.calls[1][0]).toContain('/coupon/generate')
  expect(JSON.parse(f.mock.calls[1][1].body)).not.toHaveProperty('generate_count')
  expect(JSON.parse(f.mock.calls[1][1].body)).not.toHaveProperty('show')
})
it('refuses code collisions before creation and flags ambiguous post-create duplicates', async () => {
  const input = { ...row, id: undefined },
    collision = vi.fn().mockResolvedValue(page([row]))
  await expect(saveCoupon(api(collision), input, {})).rejects.toThrow('已存在')
  expect(collision).toHaveBeenCalledOnce()
  const duplicate = vi
    .fn()
    .mockResolvedValueOnce(page([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(page([row, { ...row, id: 8 }]))
  await expect(saveCoupon(api(duplicate), input, {})).rejects.toThrow('唯一确认')
})
it('accepts the backend initial enabled state instead of imposing a frontend default', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(page([{ ...row, show: true }]))
  expect((await saveCoupon(api(f), { ...row, id: undefined }, {})).show).toBe(true)
})

it('edits an enabled coupon directly and preserves its state while still rejecting stale records', async () => {
  const enabled = { ...row, show: true },
    f = vi
      .fn()
      .mockResolvedValueOnce(page([enabled]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(page([{ ...enabled, name: 'new', code: 'NEW_CODE' }]))
  expect((await saveCoupon(api(f), enabled, { name: 'new', code: 'NEW_CODE' })).show).toBe(true)
  expect(f.mock.calls[1][0]).toContain('/coupon/generate')
  expect(JSON.parse(f.mock.calls[1][1].body)).toMatchObject({
    id: 7,
    name: 'new',
    code: 'NEW_CODE',
  })
  expect(f.mock.calls.every(([url]) => !String(url).endsWith('/coupon/show'))).toBe(true)
  const stale = vi.fn().mockResolvedValue(page([{ ...row, limit_use: 1 }]))
  await expect(saveCoupon(api(stale), row, { name: 'new' })).rejects.toThrow('剩余次数')
  expect(stale).toHaveBeenCalledOnce()
})

it('rejects newly selected plans that vanished and retains exact advanced limits on ordinary edits', async () => {
  const gone = vi
    .fn()
    .mockResolvedValueOnce(page([row]))
    .mockResolvedValueOnce(json([]))
  await expect(saveCoupon(api(gone), row, { limit_plan_ids: [99] })).rejects.toThrow('套餐已不存在')
  expect(gone).toHaveBeenCalledTimes(2)
  const old = { ...row, limit_plan_ids: ['5'], limit_period: ['monthly', 'plugin_period'] },
    f = vi
      .fn()
      .mockResolvedValueOnce(page([old]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(page([{ ...old, name: 'new' }]))
  expect((await saveCoupon(api(f), old, { name: 'new' })).limit_period).toEqual(old.limit_period)
})
it('normalizes the model null-to-empty period accessor only for readback', async () => {
  const original = { ...row, id: undefined, limit_period: null },
    f = vi
      .fn()
      .mockResolvedValueOnce(page([]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(page([row]))
  expect((await saveCoupon(api(f), original, {})).limit_period).toEqual([])
  expect(JSON.parse(f.mock.calls[1][1].body).limit_period).toBeNull()
})
it('uses the real toggle endpoint and refuses silent changes to rules during state readback', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([row]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(page([{ ...row, show: true }]))
  expect((await toggleCoupon(api(f), row)).show).toBe(true)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 7 })
  const g = vi
    .fn()
    .mockResolvedValueOnce(page([row]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(page([{ ...row, show: true, value: 5 }]))
  await expect(toggleCoupon(api(g), row)).rejects.toThrow('启停状态或规则')
})
it('deletes enabled coupons with the original drop API without querying unrelated orders', async () => {
  const enabled = { ...row, show: true },
    f = vi
      .fn()
      .mockResolvedValueOnce(page([enabled]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(page([]))
  expect((await removeCoupon(api(f), enabled)).total).toBe(0)
  expect(f.mock.calls.map(([url]) => String(url).split('/').at(-1))).toEqual([
    'fetch',
    'drop',
    'fetch',
  ])
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 7 })
})

it('reports availability using both enable state and actual time/counter semantics', () => {
  expect(couponAvailability(row, row.started_at)).toBe('已关闭')
  expect(couponAvailability({ ...row, show: true }, row.started_at - 1)).toBe('尚未开始')
  expect(couponAvailability({ ...row, show: true }, row.ended_at + 1)).toBe('已过期')
  expect(couponAvailability({ ...row, show: true }, row.started_at)).toBe('剩余次数为 0')
  expect(
    couponAvailability(
      { ...row, show: true, limit_use: null, limit_use_with_user: 0 },
      row.started_at,
    ),
  ).toBe('每用户次数为 0')
  expect(couponAvailability({ ...row, show: true, limit_use: null }, row.ended_at)).toContain(
    '可用',
  )
})
