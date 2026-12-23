import { it, expect, vi } from 'vitest'
import { XboardApi, type RecordData } from '../src/api/client'
import {
  newPlan,
  planList,
  priceDraft,
  planPayload,
  changedPrices,
  resetMethods,
  savePlan,
  updatePlanState,
  sortPlans,
  planUsers,
  previewPlanSync,
  syncPlanUsers,
  removePlan,
} from '../src/domain/plan'
import { removeGroup } from '../src/domain/group'
const json = (data: unknown) => new Response(JSON.stringify({ data }))
const page = (data: RecordData[], total = data.length, current_page = 1) =>
  new Response(
    JSON.stringify({ data: {
      data,
      total,
      current_page,
      per_page: 100,
      last_page: Math.max(1, Math.ceil(total / 100)),
    } }),
  )
const api = (f: typeof fetch) =>
  new XboardApi({ apiOrigin: 'https://backend.invalid', securePath: 'test' }, '', f)
const plan = {
  ...newPlan(),
  id: 91,
  name: 'fixture',
  sort: 5,
  show: false,
  sell: 0,
  renew: true,
  transfer_enable: 20,
  group_id: 3,
  speed_limit: 10,
  device_limit: 2,
  users_count: 1,
  prices: { monthly: 12.34, yearly: 0, onetime: null },
}
const fetched = { ...plan, prices: { monthly: 1234, yearly: 0, onetime: null } }
const user = {
  id: 72,
  plan_id: 91,
  group_id: 1,
  transfer_enable: 1024,
  speed_limit: null,
  device_limit: null,
  expired_at: 123,
}
it.each([10000, 10001])(
  'plan scope reads up to the 10000-user boundary and never silently truncates %s',
  async (total) => {
    const f = vi.fn<typeof fetch>(async (_url, init) => {
      const current = JSON.parse(String(init?.body)).current
      return page(
        Array.from({ length: 100 }, (_, i) => ({ ...user, id: (current - 1) * 100 + i + 1 })),
        total,
        current,
      )
    })
    if (total === 10000) expect(await planUsers(api(f), 91)).toHaveLength(10000)
    else await expect(planUsers(api(f), 91)).rejects.toThrow('未完整读取')
    expect(f).toHaveBeenCalledTimes(100)
    expect(f.mock.calls.every(([url]) => String(url).endsWith('user/fetch'))).toBe(true)
  },
)
it('matches backend reset enums with null as system and zero as monthly first day', () => {
  expect(resetMethods).toEqual([
    ['', '跟随系统'],
    ['0', '每月 1 日'],
    ['1', '按月'],
    ['2', '不重置'],
    ['3', '每年 1 月 1 日'],
    ['4', '按年'],
  ])
})
it.each([1280, 2280, 3680, 1, 100, 0])('reads %i cents once before display and save', async (monthly) => {
  const raw = { ...fetched, prices: { monthly, quarterly: 3580, reset_traffic: 880 } }
  const f = vi.fn()
    .mockResolvedValueOnce(json([raw]))
    .mockResolvedValueOnce(json([raw]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...raw, prices: { ...raw.prices, quarterly: 3599 } }]))
  const client = api(f)
  const [row] = await planList(client)
  const draft = priceDraft(row)
  expect(draft.monthly).toBe(String(monthly / 100))
  expect(draft.reset_traffic).toBe('8.8')
  const prices = changedPrices(row, { ...draft, quarterly: '35.99' })
  const saved = await savePlan(client, row, { prices })
  expect(JSON.parse(f.mock.calls[2][1].body).prices).toEqual({
    monthly: monthly / 100, quarterly: 35.99, reset_traffic: 8.8,
  })
  expect(priceDraft(saved).quarterly).toBe('35.99')
})
it('rejects loss of a free period during readback', async () => {
  const f = vi.fn()
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...fetched, prices: { monthly: 1234 } }]))
  await expect(savePlan(api(f), plan, {})).rejects.toThrow('回读')
})
it.each([12.8, -1, '1280', Number.MAX_SAFE_INTEGER + 1])('rejects invalid cents %s', async (monthly) => {
  const f = vi.fn().mockResolvedValueOnce(json([{ prices: { monthly } }]))
  await expect(planList(api(f))).rejects.toThrow('整数分')
})
it('preserves decimal yuan in the new prices map and rejects sub-cent precision', () => {
  expect(planPayload(plan, {}).prices).toEqual({ monthly: 12.34, yearly: 0, onetime: null })
  expect(() => planPayload(plan, { prices: { monthly: 12.345 } })).toThrow('两位小数')
})
it('changes only touched yuan prices and retains original null and zero', () => {
  expect(changedPrices(plan, { monthly: '12.35', yearly: '0', onetime: '' })).toEqual({
    monthly: 12.35,
    yearly: 0,
    onetime: null,
  })
  expect(changedPrices(plan, { monthly: '', yearly: '0', onetime: '' })).toEqual({
    yearly: 0,
    onetime: null,
  })
  expect(changedPrices(plan, { monthly: '0', yearly: '0', onetime: '' })).toEqual({
    monthly: 0,
    yearly: 0,
    onetime: null,
  })
  expect(() => changedPrices(plan, { monthly: '-1', yearly: '0', onetime: '' })).toThrow(
    '不能为负数',
  )
})
it('rejects fractional quotas, unsafe byte amounts, wrong tag shapes and unsupported periods', () => {
  for (const changes of [
    { transfer_enable: 1.2 },
    { transfer_enable: 999999999999 },
    { group_id: 0 },
    { tags: {} },
    { prices: { weekly: 100 } },
  ])
    expect(() => planPayload(plan, changes)).toThrow()
  expect(planPayload(plan, { reset_traffic_method: 0 })).toMatchObject({ reset_traffic_method: 0 })
})
it('normal edit save sends the original force_update checkbox without mixing in sales state', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(page([user]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...fetched, name: 'changed' }]))
    .mockResolvedValueOnce(
      page([
        { ...user, group_id: 3, transfer_enable: 21474836480, speed_limit: 10, device_limit: 2 },
      ]),
    )
  await savePlan(api(f), plan, { name: 'changed', force_update: true, show: true })
  const payload = JSON.parse(f.mock.calls[2][1].body)
  expect(payload.force_update).toBe(true)
  expect(payload).not.toHaveProperty('show')
  expect(payload.prices).toEqual(plan.prices)
})
it.each(['quota-not-synced', 'expiry-changed', 'cohort-changed'])(
  'ordinary save with sync cannot claim success for %s',
  async (mode) => {
    const savedUser = {
      ...user,
      group_id: 3,
      transfer_enable: 21474836480,
      speed_limit: 10,
      device_limit: 2,
      ...(mode === 'quota-not-synced'
        ? { transfer_enable: user.transfer_enable }
        : mode === 'expiry-changed'
          ? { expired_at: 456 }
          : { id: 73 }),
    }
    const f = vi
      .fn()
      .mockResolvedValueOnce(json([fetched]))
      .mockResolvedValueOnce(page([user]))
      .mockResolvedValueOnce(json(true))
      .mockResolvedValueOnce(json([fetched]))
      .mockResolvedValueOnce(page([savedUser]))
    await expect(savePlan(api(f), plan, { force_update: true })).rejects.toThrow('回读')
    expect(f.mock.calls.filter(([url]) => String(url).endsWith('/plan/save'))).toHaveLength(1)
  },
)
it('blocks stale plan data before writing', async () => {
  const f = vi.fn().mockResolvedValue(json([{ ...fetched, transfer_enable: 30 }]))
  await expect(savePlan(api(f), plan, { name: 'changed' })).rejects.toThrow('配置已变化')
  expect(f).toHaveBeenCalledOnce()
})
it('accepts server-owned initial sale defaults without inventing a frontend requirement', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...fetched, show: true }]))
  await expect(savePlan(api(f), { ...plan, id: undefined }, {})).resolves.toMatchObject({
    show: true,
  })
  const payload = JSON.parse(f.mock.calls[1][1].body)
  expect(payload).not.toHaveProperty('show')
  expect(payload).not.toHaveProperty('sell')
})
it('checks both free and paid periods on readback', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...fetched, prices: { monthly: 0, quarterly: 3580 } }]))
  await expect(
    savePlan(api(f), plan, { prices: { monthly: 0, quarterly: 35.8 } }),
  ).resolves.toMatchObject({ prices: { quarterly: 35.8 } })
  expect(JSON.parse(f.mock.calls[1][1].body).prices.monthly).toBe(0)
})
it('updates dedicated boolean states using update instead of save', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([{ ...fetched, sell: 1, renew: false }]))
  await updatePlanState(api(f), plan, { sell: true, renew: false })
  expect(f.mock.calls[1][0]).toContain('/plan/update')
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ id: 91, sell: true, renew: false })
})
it('sorts only a complete fresh set using the ids object contract', async () => {
  const rows = [fetched, { ...fetched, id: 92, sort: 6 }]
  const f = vi
    .fn()
    .mockResolvedValueOnce(json(rows))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([...rows].reverse()))
  await sortPlans(api(f), rows, [92, 91])
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ ids: [92, 91] })
  await expect(sortPlans(api(vi.fn()), rows, [91])).rejects.toThrow('完整套餐集合')
})
it('reads every user page and never treats a partial list as complete', async () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ ...user, id: i + 1 }))
  const f = vi
    .fn()
    .mockResolvedValueOnce(page(rows, 101))
    .mockResolvedValueOnce(page([{ ...user, id: 101 }], 101, 2))
  expect(await planUsers(api(f), 91)).toHaveLength(101)
  expect(JSON.parse(f.mock.calls[1][1].body).current).toBe(2)
  const incomplete = vi
    .fn()
    .mockResolvedValueOnce(page([user], 2))
    .mockResolvedValueOnce(page([], 2, 2))
  await expect(planUsers(api(incomplete), 91)).rejects.toThrow('未完整读取')
})
it('refuses preview when query results do not match the actual plan user count', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([{ ...fetched, users_count: 2 }]))
    .mockResolvedValueOnce(page([user]))
  await expect(previewPlanSync(api(f), plan)).rejects.toThrow('总人数不一致')
})
it('rechecks affected membership before force update', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(page([{ ...user, id: 73 }]))
  await expect(syncPlanUsers(api(f), { plan, users: [user] })).rejects.toThrow(
    '用户范围或配置已变化',
  )
  expect(f).toHaveBeenCalledTimes(2)
})
it('syncs exactly the four backend fields and preserves user expiration in readback', async () => {
  const after = {
    ...user,
    group_id: 3,
    transfer_enable: 20 * 1073741824,
    speed_limit: 10,
    device_limit: 2,
  }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(page([user]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(page([after]))
  const result = await syncPlanUsers(api(f), { plan, users: [user] })
  expect(result.users[0]).toEqual(after)
  const payload = JSON.parse(f.mock.calls[2][1].body)
  expect(payload.force_update).toBe(true)
  expect(payload.transfer_enable).toBe(20)
  expect(payload).not.toHaveProperty('expired_at')
})
it('blocks deletion if a node references a permission group as a string', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([{ id: 3, name: 'group' }]))
    .mockResolvedValueOnce(json([{ id: 10, group_ids: ['3'] }]))
  await expect(removeGroup(api(f), { id: 3, name: 'group' })).rejects.toThrow('节点引用')
  expect(f).toHaveBeenCalledTimes(2)
})
it('accepts an empty Rust price map', async () => {
  const source = { ...plan, prices: {} }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([source]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([source]))
  await expect(savePlan(api(f), source, {})).resolves.toMatchObject({ id: 91 })
})
it('refuses incomplete user snapshots before any sync write', async () => {
  const f = vi.fn().mockResolvedValueOnce(page([{ id: 72, plan_id: 91 }]))
  await expect(planUsers(api(f), 91)).rejects.toThrow('资料不完整')
})
it('reports expiry loss after sync even when all four updated fields match', async () => {
  const after = {
    ...user,
    group_id: 3,
    transfer_enable: 20 * 1073741824,
    speed_limit: 10,
    device_limit: 2,
    expired_at: null,
  }
  const f = vi
    .fn()
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(page([user]))
    .mockResolvedValueOnce(json(true))
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(page([after]))
  await expect(syncPlanUsers(api(f), { plan, users: [user] })).rejects.toThrow('expired_at')
})
it('refuses deleting a plan referenced by either users or orders before a write', async () => {
  const users = vi
    .fn()
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(page([user]))
  await expect(removePlan(api(users), plan)).rejects.toThrow('存在用户')
  expect(users).toHaveBeenCalledTimes(2)
  const orders = vi
    .fn()
    .mockResolvedValueOnce(json([fetched]))
    .mockResolvedValueOnce(page([]))
    .mockResolvedValueOnce(page([{ id: 5 }], 1))
  await expect(removePlan(api(orders), plan)).rejects.toThrow('存在订单')
  expect(orders).toHaveBeenCalledTimes(3)
})
