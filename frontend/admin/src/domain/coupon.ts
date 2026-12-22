import { couponCopy } from '@/domain/business-copy'
import { isRecord, pagination, type RecordData, type PageData, XboardApi } from '@/api/client'
import { equivalent, pick, canonical, ReadbackError } from '@/domain/records'
import { verifiedMutation } from '@/domain/mutation'
import { toCents } from '@/domain/user'
import { planPeriods } from '@/domain/plan'
export const couponKeys = [
  'name',
  'code',
  'type',
  'value',
  'started_at',
  'ended_at',
  'limit_use',
  'limit_use_with_user',
  'limit_plan_ids',
  'limit_period',
]
export interface CouponFilters {
  current: number
  pageSize: number
  search: string
  state: 'all' | '0' | '1'
  type?: 'all' | '1' | '2'
}
export const couponEnabled = (r: RecordData) => r.show === true || r.show === 1 || r.show === '1'
export function couponQuery(f: CouponFilters) {
  if (
    !Number.isSafeInteger(f.current) ||
    f.current < 1 ||
    ![10, 20, 50, 100].includes(f.pageSize) ||
    !['all', '0', '1'].includes(f.state) ||
    (f.type != null && !['all', '1', '2'].includes(f.type))
  )
    throw Error('优惠券查询参数无效')
  const keyword = f.search.trim()
  if (keyword.length > 254) throw Error('搜索关键词最多 254 个字符')
  return {
    current: f.current,
    pageSize: f.pageSize,
    ...(keyword ? { keyword } : {}),
    filter: [
      ...(f.state !== 'all' ? [{ id: 'show', value: [Number(f.state)] }] : []),
      ...(f.type && f.type !== 'all' ? [{ id: 'type', value: [Number(f.type)] }] : []),
    ],
  }
}
export function couponRecord(v: unknown): RecordData {
  if (
    !isRecord(v) ||
    !Number.isSafeInteger(v.id) ||
    Number(v.id) < 1 ||
    typeof v.code !== 'string' ||
    typeof v.name !== 'string' ||
    ![1, 2, '1', '2'].includes(v.type as never) ||
    ![true, false, 0, 1, '0', '1'].includes(v.show as never)
  )
    throw Error('优惠券记录格式不匹配')
  return {
    ...pick(v, ['id', ...couponKeys, 'show', 'created_at', 'updated_at']),
    type: Number(v.type),
    show: couponEnabled(v),
  }
}
async function page(api: XboardApi, query: RecordData, signal?: AbortSignal): Promise<PageData> {
  const result = pagination(
    await api.admin('coupon/fetch', query, { mutating: false, signal }),
  )
  return { ...result, data: result.data.map(couponRecord) }
}
export const couponList = (api: XboardApi, f: CouponFilters, signal?: AbortSignal) =>
  page(api, couponQuery(f), signal)
async function byCode(api: XboardApi, code: string) {
  return page(api, { current: 1, pageSize: 100, filter: [{ id: 'code', value: [code] }] })
}
export async function couponDetail(api: XboardApi, id: unknown, signal?: AbortSignal) {
  if (!Number.isSafeInteger(id) || Number(id) < 1) throw Error('优惠券 ID 无效')
  const result = await page(
    api,
    { current: 1, pageSize: 10, filter: [{ id: 'id', value: [id] }] },
    signal,
  )
  if (result.total !== 1 || result.data.length !== 1 || result.data[0].id !== id)
    throw Error('优惠券已不存在或身份不匹配')
  return result.data[0]
}
export function newCoupon(): RecordData {
  const start = Math.floor(Date.now() / 60000) * 60
  return {
    name: '',
    code: 'CPN_' + crypto.randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase(),
    type: 1,
    value: 0,
    started_at: start,
    ended_at: start + 7 * 86400,
    limit_use: null,
    limit_use_with_user: null,
    limit_plan_ids: null,
    limit_period: [],
  }
}
export function couponView(r: RecordData): RecordData {
  return { ...r, discount_input: Number(r.type) === 1 ? Number(r.value) / 100 : r.value }
}
export function couponPayload(original: RecordData, changes: RecordData) {
  const p = pick({ ...original, ...changes }, couponKeys)
  p.type = Number(p.type)
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 255)
    throw Error('名称需要 1 至 255 个字符')
  p.name = p.name.trim()
  if (typeof p.code !== 'string' || !p.code.trim() || p.code.length > 255)
    throw Error('优惠码需要 1 至 255 个字符')
  if (p.code !== original.code || original.id == null) p.code = p.code.trim()
  if (![1, 2].includes(p.type as number)) throw Error('优惠类型无效')
  if (Number(original.type) !== p.type && !Object.hasOwn(changes, 'discount_input'))
    throw Error('切换优惠类型后请重新填写减免数值')
  if (Object.hasOwn(changes, 'discount_input'))
    p.value = p.type === 1 ? toCents(changes.discount_input) : Number(changes.discount_input)
  if (
    !Number.isSafeInteger(p.value) ||
    Number(p.value) < 0 ||
    Number(p.value) > 2147483647 ||
    (p.type === 2 && Number(p.value) > 100)
  )
    throw Error('金额须在整数分范围内，减免比例须为 0 至 100 的整数')
  for (const k of ['started_at', 'ended_at'])
    if (!Number.isSafeInteger(p[k]) || Number(p[k]) <= 0 || Number(p[k]) > 2147483647)
      throw Error('有效期需要完整有效时间，且不能超过 2038 年时间字段范围')
  if (Number(p.ended_at) <= Number(p.started_at)) throw Error('结束时间必须晚于开始时间')
  for (const k of ['limit_use', 'limit_use_with_user'])
    if (
      p[k] != null &&
      (!Number.isSafeInteger(p[k]) || Number(p[k]) < 0 || Number(p[k]) > 2147483647)
    )
      throw Error('次数必须为字段范围内的非负整数或留空不限')
  if (
    p.limit_plan_ids != null &&
    (!Array.isArray(p.limit_plan_ids) ||
      p.limit_plan_ids.some((v) => !Number.isSafeInteger(Number(v)) || Number(v) <= 0))
  )
    throw Error('套餐限制需要有效 ID 数组或 null')
  if (
    p.limit_period != null &&
    (!Array.isArray(p.limit_period) ||
      p.limit_period.some(
        (v) =>
          typeof v !== 'string' ||
          (!planPeriods.some(([key]) => key === v) &&
            !(Array.isArray(original.limit_period) && original.limit_period.includes(v))),
      ))
  )
    throw Error('周期限制包含无效周期')
  return p
}
const snapshot = (r: RecordData) => pick(r, [...couponKeys, 'id', 'show', 'updated_at'])
async function freshCoupon(api: XboardApi, original: RecordData) {
  const fresh = await couponDetail(api, original.id)
  if (equivalent(snapshot(original), fresh).length)
    throw Error('优惠规则、剩余次数或状态已变化，请重新加载')
  return fresh
}
function verify(p: RecordData, row: RecordData) {
  const expected = { ...p }
  if (expected.limit_period == null) expected.limit_period = []
  const diff = equivalent(expected, row)
  if (diff.length) throw new ReadbackError(diff)
}
export async function saveCoupon(api: XboardApi, original: RecordData, changes: RecordData) {
  const p = couponPayload(original, changes)
  if (original.id != null) await freshCoupon(api, original)
  else if ((await byCode(api, String(p.code))).total)
    throw Error('优惠码已存在，请重新填写；不要重复创建')
  const newRefs = (Array.isArray(p.limit_plan_ids) ? p.limit_plan_ids : []).filter(
    (id) =>
      !(
        Array.isArray(original.limit_plan_ids) &&
        original.limit_plan_ids.some((old) => Number(old) === Number(id))
      ),
  )
  if (newRefs.length) {
    const plans = await api.list('plan/fetch')
    if (newRefs.some((id) => !plans.some((plan) => plan.id === Number(id))))
      throw Error('所选套餐已不存在，请重新加载')
  }
  return verifiedMutation({
    write: () =>
      api.admin('coupon/generate', { ...p, ...(original.id != null ? { id: original.id } : {}) }),
    read: async () => {
      if (original.id != null) return couponDetail(api, original.id)
      const result = await byCode(api, String(p.code))
      if (result.total !== 1 || result.data.length !== 1)
        throw new ReadbackError(['无法唯一确认新优惠券，请按优惠码查询，勿重复创建'])
      return result.data[0]
    },
    verify: (row) => {
      verify(p, row)
      if (original.id != null && couponEnabled(row) !== couponEnabled(original))
        throw new ReadbackError(['优惠券状态意外改变'])
    },
  })
}
export async function toggleCoupon(api: XboardApi, original: RecordData) {
  const fresh = await couponDetail(api, original.id)
  if (equivalent(snapshot(original), fresh).length)
    throw Error('优惠券状态或剩余次数已变化，请刷新')
  return verifiedMutation({
    write: () => api.admin('coupon/show', { id: original.id }),
    read: () => couponDetail(api, original.id),
    verify: (r) => {
      if (
        couponEnabled(r) === couponEnabled(original) ||
        r.code !== original.code ||
        canonical(pick(r, couponKeys)) !== canonical(pick(fresh, couponKeys))
      )
        throw new ReadbackError(['启停状态或规则'])
    },
  })
}
export async function removeCoupon(api: XboardApi, original: RecordData) {
  await freshCoupon(api, original)
  return verifiedMutation({
    write: () => api.admin('coupon/drop', { id: original.id }),
    read: () =>
      page(api, { current: 1, pageSize: 10, filter: [{ id: 'id', value: [original.id] }] }),
    verify: (r) => {
      if (r.total !== 0 || r.data.length) throw new ReadbackError(['优惠券仍存在'])
    },
  })
}
function couponUsageCondition(r: RecordData, now: number) {
  if (now < Number(r.started_at)) return '尚未开始'
  if (now > Number(r.ended_at)) return '已过期'
  if (r.limit_use != null && Number(r.limit_use) <= 0) return '剩余次数为 0'
  if (r.limit_use_with_user != null && Number(r.limit_use_with_user) <= 0) return '每用户次数为 0'
  return '可用（仍需符合限制）'
}
export function couponAvailability(r: RecordData, now = Math.floor(Date.now() / 1000)) {
  return couponEnabled(r) ? couponUsageCondition(r, now) : couponCopy.inactive
}
export function couponUsageStatus(r: RecordData, now = Math.floor(Date.now() / 1000)) {
  switch (couponUsageCondition(r, now)) {
    case '可用（仍需符合限制）':
      return '有效期内'
    case '尚未开始':
      return '未开始'
    case '剩余次数为 0':
      return '已用完'
    case '每用户次数为 0':
      return '每人上限为 0'
    default:
      return '已过期'
  }
}
