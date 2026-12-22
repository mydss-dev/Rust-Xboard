import { isRecord, type RecordData, XboardApi } from '@/api/client'
import { canonical, equivalent, pick, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { toCents } from '@/domain/user'
import { requestValue } from '@/domain/request-text'
export const planKeys = [
  'name',
  'content',
  'transfer_enable',
  'group_id',
  'speed_limit',
  'device_limit',
  'capacity_limit',
  'tags',
  'reset_traffic_method',
  'prices',
] as const
export const planPeriods: [string, string][] = [
  ['monthly', '月付'],
  ['quarterly', '季付'],
  ['half_yearly', '半年付'],
  ['yearly', '年付'],
  ['two_yearly', '两年付'],
  ['three_yearly', '三年付'],
  ['onetime', '一次性'],
  ['reset_traffic', '重置流量'],
]
export const resetMethods: [string, string][] = [
  ['', '跟随系统'],
  ['0', '每月 1 日'],
  ['1', '按月'],
  ['2', '不重置'],
  ['3', '每年 1 月 1 日'],
  ['4', '按年'],
]
export const syncKeys = ['group_id', 'transfer_enable', 'speed_limit', 'device_limit'] as const
const snapshotKeys = ['id', 'plan_id', ...syncKeys, 'expired_at']
export function newPlan(): RecordData {
  return {
    name: '',
    content: null,
    transfer_enable: null,
    group_id: null,
    speed_limit: null,
    device_limit: null,
    capacity_limit: null,
    tags: [],
    reset_traffic_method: null,
    prices: {},
  }
}
export function planPayload(original: RecordData, changes: RecordData): RecordData {
  const payload = pick({ ...original, ...changes }, planKeys)
  if (typeof payload.name !== 'string' || !payload.name.trim() || payload.name.length > 255)
    throw Error('套餐名称需要 1 至 255 个字符')
  payload.name = payload.name.trim()
  for (const key of [
    'transfer_enable',
    'speed_limit',
    'device_limit',
    'capacity_limit',
    'group_id',
  ]) {
    const value = payload[key]
    if (value == null && key !== 'transfer_enable') continue
    if (
      !Number.isSafeInteger(value) ||
      Number(value) < (key === 'transfer_enable' || key === 'group_id' ? 1 : 0)
    )
      throw Error(key + ' 需要有效整数')
  }
  if (
    payload.reset_traffic_method != null &&
    !resetMethods.some(([key]) => key === String(payload.reset_traffic_method))
  )
    throw Error('请选择有效的流量重置方式')
  if (
    payload.tags != null &&
    (!Array.isArray(payload.tags) || !payload.tags.every((v) => typeof v === 'string'))
  )
    throw Error('标签需要字符串数组')
  if (payload.prices == null) payload.prices = {}
  if (!isRecord(payload.prices) && !(Array.isArray(payload.prices) && !payload.prices.length))
    throw Error('周期价格需要 JSON 对象')
  if (Array.isArray(payload.prices)) payload.prices = {}
  for (const [key, value] of Object.entries(payload.prices as RecordData)) {
    if (!planPeriods.some(([period]) => period === key)) throw Error('不支持的订阅周期：' + key)
    if (value != null) {
      if (toCents(value) < 0) throw Error('周期价格不能为负数')
    }
  }
  if (!Number.isSafeInteger(Number(payload.transfer_enable) * 1073741824))
    throw Error('流量额度超出安全整数范围')
  return payload
}
export function priceDraft(plan: RecordData): RecordData {
  const prices = isRecord(plan.prices) ? plan.prices : {}
  return Object.fromEntries(
    planPeriods.map(([key]) => [key, prices[key] == null ? '' : String(prices[key])]),
  )
}
export function changedPrices(plan: RecordData, draft: RecordData): RecordData {
  const original = isRecord(plan.prices) ? plan.prices : {},
    before = priceDraft(plan),
    result = { ...original }
  for (const [key] of planPeriods)
    if (String(draft[key] ?? '') !== before[key]) {
      const value = String(draft[key] ?? '').trim()
      if (!value) delete result[key]
      else {
        const cents = toCents(value)
        if (cents < 0) throw Error('周期价格不能为负数')
        result[key] = cents / 100
      }
    }
  return result
}
export const planList = (api: XboardApi) => api.list('plan/fetch')
export async function planFresh(
  api: XboardApi,
  original: RecordData,
  keys: readonly string[] = planKeys,
) {
  const fresh = (await planList(api)).find((p) => p.id === original.id)
  if (!fresh) throw Error('套餐已不存在')
  if (equivalent(pick(original, keys), fresh).length) throw Error('套餐配置已变化，请重新加载')
  return fresh
}
function verifyPlan(expected: RecordData, saved: RecordData) {
  const normalize = (record: RecordData) => ({
    ...record,
    ...(record.prices != null
      ? {
          prices: Object.fromEntries(
            Object.entries(record.prices).filter(
              ([, value]) => value != null && value !== '' && Number(value) !== 0,
            ),
          ),
        }
      : {}),
  })
  const diff = equivalent(normalize(expected), normalize(saved)).filter(
    (key) =>
      !['name', 'content', 'tags'].includes(key) ||
      canonical(requestValue(expected[key])) !== canonical(saved[key]),
  )
  if (diff.length) throw new ReadbackError(diff)
}
export async function savePlan(api: XboardApi, original: RecordData, changes: RecordData) {
  const payload = planPayload(original, changes),
    before = await planList(api)
  if (original.id != null) {
    const latest = before.find((p) => p.id === original.id)
    if (!latest || equivalent(pick(original, planKeys), latest).length)
      throw Error('套餐配置已变化，请重新加载')
  }
  const affected =
    original.id != null && changes.force_update === true ? await planUsers(api, original.id) : null
  if (affected && affected.length !== Number(before.find((p) => p.id === original.id)?.users_count))
    throw Error('套餐用户范围已变化，请重新读取后保存')
  const syncFields = affected ? syncExpected(payload) : null
  let synced: RecordData[] = []
  return verifiedMutation({
    write: () =>
      api.admin('plan/save', {
        ...payload,
        ...(original.id != null
          ? { id: original.id, force_update: changes.force_update === true }
          : {}),
      }),
    read: async () => {
      const rows = await planList(api),
        found =
          original.id != null
            ? rows.filter((p) => p.id === original.id)
            : rows.filter((p) => !before.some((b) => b.id === p.id))
      if (found.length !== 1) throw new ReadbackError(['无法唯一确认套餐'])
      if (affected) synced = await planUsers(api, original.id)
      return found[0]
    },
    verify: (saved) => {
      verifyPlan(payload, saved)
      if (affected && syncFields) {
        const members = new Map(affected.map((user) => [user.id, user]))
        if (synced.length !== affected.length || synced.some((user) => !members.has(user.id)))
          throw new ReadbackError(['同步用户范围已变化，请核对实际用户资料'])
        for (const user of synced) {
          const diff = equivalent(
            { ...syncFields, plan_id: original.id, expired_at: members.get(user.id)!.expired_at },
            user,
          )
          if (diff.length) throw new ReadbackError(['用户 ' + user.id + ': ' + diff.join('、')])
        }
      }
    },
  })
}
export async function updatePlanState(api: XboardApi, original: RecordData, changes: RecordData) {
  const payload = pick(changes, ['show', 'sell', 'renew'])
  if (!Object.keys(payload).length || Object.values(payload).some((v) => typeof v !== 'boolean'))
    throw Error('状态参数无效')
  await planFresh(api, original, Object.keys(payload))
  return verifiedMutation({
    write: () => api.admin('plan/update', { id: original.id, ...payload }),
    read: async () => {
      const p = (await planList(api)).find((p) => p.id === original.id)
      if (!p) throw new ReadbackError(['套餐不存在'])
      return p
    },
    verify: (saved) => verifyPlan(payload, saved),
  })
}
export async function sortPlans(api: XboardApi, original: RecordData[], ids: unknown[]) {
  if (
    ids.length !== original.length ||
    new Set(ids).size !== original.length ||
    ids.some((id) => !original.some((p) => p.id === id))
  )
    throw Error('排序需要完整套餐集合')
  const fresh = await planList(api)
  if (
    canonical(fresh.map((p) => [p.id, p.sort])) !== canonical(original.map((p) => [p.id, p.sort]))
  )
    throw Error('套餐顺序已变化，请刷新')
  return verifiedMutation({
    write: () => api.admin('plan/sort', { ids }),
    read: () => planList(api),
    verify: (rows) => {
      if (canonical(rows.map((p) => p.id)) !== canonical(ids)) throw new ReadbackError(['套餐顺序'])
    },
  })
}
export async function planUsers(api: XboardApi, id: unknown): Promise<RecordData[]> {
  const result: RecordData[] = [],
    seen = new Set()
  let total: number | undefined
  for (let current = 1; current <= 100; current++) {
    const page = await api.paged('user', {
      current,
      pageSize: 100,
      filter: [{ id: 'plan_id', value: 'eq:' + id }],
      sort: [{ id: 'id', desc: false }],
    })
    if (total == null) total = page.total
    if (page.total !== total) throw Error('套餐用户数量已变化，请重新预览')
    for (const row of page.data) {
      if (snapshotKeys.some((key) => !Object.hasOwn(row, key)))
        throw Error('套餐用户资料不完整，已停止同步')
      if (Number(row.plan_id) !== Number(id) || seen.has(row.id)) throw Error('套餐用户范围不匹配')
      seen.add(row.id)
      result.push(pick(row, snapshotKeys))
    }
    if (result.length === total) return result
    if (!page.data.length) break
  }
  throw Error('套餐用户未完整读取，已停止同步')
}
export interface SyncPreview {
  plan: RecordData
  users: RecordData[]
}
export async function previewPlanSync(api: XboardApi, original: RecordData): Promise<SyncPreview> {
  const plan = await planFresh(api, original),
    users = await planUsers(api, original.id)
  syncExpected(plan)
  if (!Number.isSafeInteger(Number(plan.users_count)) || users.length !== Number(plan.users_count))
    throw Error('用户列表与套餐总人数不一致，已停止同步')
  return { plan, users }
}
export function syncExpected(plan: RecordData): RecordData {
  const fields = pick(planPayload(plan, {}), syncKeys)
  if (syncKeys.some((key) => !Object.hasOwn(fields, key)))
    throw Error('套餐缺少同步字段，已停止同步')
  fields.transfer_enable = Number(fields.transfer_enable) * 1073741824
  return fields
}
export async function syncPlanUsers(api: XboardApi, preview: SyncPreview) {
  const { plan, users } = preview
  const latestPlan = await planFresh(api, plan)
  const freshUsers = await planUsers(api, plan.id)
  if (Number(latestPlan.users_count) !== users.length) throw Error('套餐人数已变化，请重新预览')
  if (canonical(freshUsers) !== canonical(users))
    throw Error('套餐用户范围或配置已变化，请重新预览')
  const expected = syncExpected(plan)
  return verifiedMutation({
    write: () =>
      api.admin('plan/save', { id: plan.id, ...planPayload(plan, {}), force_update: true }),
    read: async () => ({
      plan: (await planList(api)).find((p) => p.id === plan.id),
      users: await planUsers(api, plan.id),
    }),
    verify: (saved) => {
      if (!saved.plan) throw new ReadbackError(['套餐不存在'])
      verifyPlan(pick(plan, planKeys), saved.plan)
      if (canonical(saved.users.map((u) => u.id)) !== canonical(users.map((u) => u.id)))
        throw new ReadbackError(['同步用户范围'])
      for (const user of saved.users) {
        const before = users.find((u) => u.id === user.id)!
        const mismatch = equivalent({ ...expected, expired_at: before.expired_at }, user)
        if (mismatch.length)
          throw new ReadbackError(['用户 ' + user.id + ': ' + mismatch.join('、')])
      }
    },
  })
}
export async function removePlan(api: XboardApi, original: RecordData) {
  await planFresh(api, original)
  if ((await planUsers(api, original.id)).length) throw Error('套餐下存在用户，无法删除')
  const orders = await api.paged('order', {
    current: 1,
    pageSize: 1,
    filter: [{ id: 'plan_id', value: 'eq:' + original.id }],
  })
  if (orders.total) throw Error('套餐下存在订单，无法删除')
  return verifiedMutation({
    write: () => api.admin('plan/drop', { id: original.id }),
    read: () => planList(api),
    verify: (rows) => {
      if (rows.some((p) => p.id === original.id)) throw new ReadbackError(['套餐仍然存在'])
    },
  })
}
