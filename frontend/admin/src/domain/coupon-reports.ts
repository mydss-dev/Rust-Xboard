import { pagination, type PageData, type RecordData, type XboardApi } from '@/api/client'
import { dayRange, localDay, metric, validatePage } from '@/domain/statistics'
import { findUser } from '@/domain/user'

export interface CouponReportFilters {
  start: string
  end: string
  couponId: string
  userId: string
  status: string
}
export interface CouponOrder {
  id: number
  couponId: number
  userId: number
  tradeNo: string
  status: number
  createdAt: number
}
export function recentCouponDays(days: number, now = new Date()) {
  const start = new Date(now)
  start.setDate(start.getDate() - days + 1)
  return { start: localDay(start), end: localDay(now) }
}
function integer(v: unknown, label: string, minimum = 0): number {
  const n = metric(v, true)
  if (n === null || n < minimum) throw Error(label + '缺失或无效')
  return n
}
function idFilter(v: string, label: string) {
  if (!/^[1-9]\d*$/.test(v)) throw Error(label + '必须是正整数')
  return integer(v, label, 1)
}
export async function resolveCouponOrderSearch(api: XboardApi, input: string) {
  const term = input.trim()
  const couponId = /^券#(\d+)$/.exec(term)
  if (couponId) return { couponId: String(idFilter(couponId[1], '优惠券 ID')) }
  const forcedCode = /^码[:：]\s*(.+)$/.exec(term)
  if (!forcedCode && term.includes('@')) {
    const row = await findUser(api, term)
    if (!row) throw Error('没找到这个邮箱对应的用户')
    return { userId: String(integer(row.id, '用户 ID', 1)) }
  }
  if (!forcedCode && /^#?\d+$/.test(term)) {
    return { userId: String(idFilter(term.replace(/^#/, ''), '用户 ID')) }
  }
  const code = forcedCode?.[1].trim() ?? term
  if (!code || code.length > 255) throw Error('优惠码格式无效')
  const result = pagination(
    await api.admin(
      'coupon/fetch',
      { current: 1, pageSize: 10, filter: [{ id: 'code', value: [code] }] },
      { mutating: false },
    ),
  )
  if (result.total === 0 && result.data.length === 0) throw Error('没找到这个优惠码')
  if (
    result.total !== 1 ||
    result.data.length !== 1 ||
    String(result.data[0].code).toLowerCase() !== code.toLowerCase()
  )
    throw Error('优惠码查询结果不匹配')
  return { couponId: String(integer(result.data[0].id, '优惠券 ID', 1)) }
}
export function couponReportRange(f: CouponReportFilters) {
  dayRange(f.start, f.end)
  const start = new Date(f.start + 'T00:00:00'),
    end = new Date(f.end + 'T00:00:00')
  end.setDate(end.getDate() + 1)
  if ((Date.parse(f.end) - Date.parse(f.start)) / 86400000 + 1 > 366)
    throw Error('单次查询最多一年，请缩小日期范围')
  const from = start.getTime() / 1000,
    until = end.getTime() / 1000
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(until) || from < 0)
    throw Error('请选择1970年以后的日期')
  return { from, until }
}
export function couponOrderQuery(f: CouponReportFilters, current: number, pageSize: number) {
  validatePage(current, pageSize)
  const { from, until } = couponReportRange(f)
  const filter: { id: string; value: string | number[] }[] = [
    { id: 'coupon_id', value: f.couponId ? 'eq:' + idFilter(f.couponId, '优惠券 ID') : 'gt:0' },
    { id: 'created_at', value: 'gte:' + from },
    { id: 'created_at', value: 'lt:' + until },
  ]
  if (f.userId) filter.push({ id: 'user_id', value: 'eq:' + idFilter(f.userId, '用户 ID') })
  if (f.status !== 'all') {
    if (!/^[0-4]$/.test(f.status)) throw Error('订单状态无效')
    filter.push({ id: 'status', value: [Number(f.status)] })
  }
  return { current, pageSize, filter, sort: [{ id: 'id', desc: true }] }
}
function couponOrder(row: RecordData, f: CouponReportFilters): CouponOrder {
  const result = {
    id: integer(row.id, '订单 ID', 1),
    couponId: integer(row.coupon_id, '优惠券 ID', 1),
    userId: integer(row.user_id, '用户 ID', 1),
    tradeNo: typeof row.trade_no === 'string' ? row.trade_no : '',
    status: integer(row.status, '订单状态'),
    createdAt: integer(row.created_at, '下单时间', 1),
  }
  const { from, until } = couponReportRange(f)
  if (
    !result.tradeNo ||
    result.status > 4 ||
    result.createdAt < from ||
    result.createdAt >= until ||
    (f.couponId && result.couponId !== Number(f.couponId)) ||
    (f.userId && result.userId !== Number(f.userId)) ||
    (f.status !== 'all' && result.status !== Number(f.status))
  )
    throw Error('返回订单与查询条件不匹配，请刷新重试')
  return result
}
function checkPage(p: PageData, page: number, size: number) {
  if (
    p.current_page !== page ||
    p.per_page !== size ||
    p.last_page !== Math.max(1, Math.ceil(p.total / size)) ||
    p.data.length !== Math.max(0, Math.min(size, p.total - (page - 1) * size))
  )
    throw Error('订单分页不完整，请刷新重试')
}
export async function couponUsagePage(
  api: XboardApi,
  f: CouponReportFilters,
  page: number,
  size: number,
  signal?: AbortSignal,
) {
  const result = await api.paged('order', couponOrderQuery(f, page, size), signal)
  checkPage(result, page, size)
  const rows = result.data.map((r) => couponOrder(r, f))
  if (new Set(rows.map((r) => r.id)).size !== rows.length) throw Error('订单记录重复，请刷新重试')
  return { rows, total: result.total, lastPage: result.last_page }
}
export async function couponLabels(api: XboardApi, ids: number[], signal?: AbortSignal) {
  const requested = [...new Set(ids)]
  if (!requested.length) return {}
  if (requested.length > 100) throw Error('单页优惠券数量超出限制')
  const labels: Record<number, { name: string; code: string }> = {}
  let pages = 1,
    total = 0
  for (let page = 1; page <= pages; page++) {
    signal?.throwIfAborted()
    const result = pagination(
      await api.admin(
        'coupon/fetch',
        { current: page, pageSize: 100, filter: [{ id: 'id', value: requested }] },
        { mutating: false, signal },
      ),
    )
    checkPage(result, page, 100)
    if (page === 1) {
      total = result.total
      pages = result.last_page
    } else if (result.total !== total) throw Error('优惠券列表已变化，请刷新重试')
    if (total > requested.length) throw Error('优惠券名称查询返回了额外记录')
    for (const row of result.data) {
      const id = integer(row.id, '优惠券 ID', 1)
      if (
        !requested.includes(id) ||
        labels[id] ||
        typeof row.name !== 'string' ||
        typeof row.code !== 'string'
      )
        throw Error('优惠券名称查询不匹配')
      labels[id] = { name: row.name, code: row.code }
    }
  }
  return labels
}

export async function couponUsageUsers(api: XboardApi, ids: number[], signal?: AbortSignal) {
  const requested = [...new Set(ids)]
  if (!requested.length) return {}
  if (requested.length > 100) throw Error('单页用户数量超出限制')
  const result = await api.paged(
    'user',
    {
      current: 1,
      pageSize: 100,
      filter: [{ id: 'id', value: requested }],
    },
    signal,
  )
  checkPage(result, 1, 100)
  if (result.total > requested.length) throw Error('用户查询返回了额外记录')
  const users: Record<number, string> = {}
  for (const row of result.data) {
    const id = integer(row.id, '用户 ID', 1)
    if (!requested.includes(id) || Object.hasOwn(users, id) || typeof row.email !== 'string')
      throw Error('查询返回的用户与条件不匹配')
    users[id] = row.email
  }
  return users
}
