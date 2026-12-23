import { isRecord, records, type RecordData, type XboardApi } from '@/api/client'
export function metric(v: unknown, integer = false): number | null {
  if (v === null || v === undefined) return null
  if (
    (typeof v !== 'number' && typeof v !== 'string') ||
    v === '' ||
    (typeof v === 'string' && !/^-?\d+(?:\.\d+)?$/.test(v))
  )
    throw Error('统计数值格式不匹配')
  const n = Number(v)
  if (
    !Number.isFinite(n) ||
    Math.abs(n) > Number.MAX_SAFE_INTEGER ||
    (integer && !Number.isSafeInteger(n))
  )
    throw Error('统计数值超出可准确显示范围')
  return n
}
export function calendarDay(v: string) {
  const parsed = new Date(v + 'T00:00:00Z')
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== v
  )
    throw Error('日期格式无效')
  return v
}
export function dayRange(start: string, end: string) {
  calendarDay(start)
  calendarDay(end)
  if (start > end) throw Error('开始日期不能晚于结束日期')
  return { start_date: start, end_date: end }
}
export function localDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export function recentDays(days: number, now = new Date()) {
  if (!Number.isSafeInteger(days) || days < 1) throw Error('统计天数无效')
  const start = new Date(now)
  start.setDate(now.getDate() - days + 1)
  return { start: localDay(start), end: localDay(now) }
}
export const defaultDays = () => recentDays(30)
export function positiveId(value: string) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw Error('用户 ID 必须是正整数')
  return Number(value)
}
export function maskedUser(v: unknown) {
  if (typeof v !== 'string') return '—'
  const parts = v.split('@')
  return parts.length === 2
    ? `${parts[0]?.[0] ?? '*'}***@${parts[1]?.split('.')[0]?.[0] ?? '*'}***`
    : '—'
}
export function queryString(values: Record<string, string | number | undefined>) {
  return new URLSearchParams(
    Object.entries(values)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)]),
  ).toString()
}
export async function statisticsOverview(api: XboardApi, signal?: AbortSignal) {
  const d = await api.admin('stat/getStats', undefined, { signal })
  if (!isRecord(d)) throw Error('统计概况响应格式不匹配')
  const out: RecordData = {}
  for (const k of [
    'todayIncome',
    'currentMonthIncome',
    'lastMonthIncome',
    'currentMonthCommissionPayout',
    'lastMonthCommissionPayout',
    'commissionPendingTotal',
    'currentMonthNewUsers',
    'totalUsers',
    'activeUsers',
    'onlineUsers',
    'onlineDevices',
    'ticketPendingTotal',
    'onlineNodes',
  ])
    out[k] = metric(d[k], true)
  for (const k of [
    'dayIncomeGrowth',
    'monthIncomeGrowth',
    'lastMonthIncomeGrowth',
    'commissionGrowth',
    'userGrowth',
  ])
    out[k] = metric(d[k])
  for (const k of ['todayTraffic', 'monthTraffic', 'totalTraffic']) {
    const v = isRecord(d[k]) ? d[k] : {}
    out[k] = {
      upload: metric(v.upload, true),
      download: metric(v.download, true),
      total: metric(v.total, true),
    }
  }
  return out
}
const orderKeys = ['paid_total', 'paid_count', 'commission_total', 'commission_count'] as const
export type OrderMetric = (typeof orderKeys)[number]
export async function orderStatistics(
  api: XboardApi,
  range: { start: string; end: string },
  signal?: AbortSignal,
) {
  const d = await api.admin(
    'stat/getOrder?' + queryString(dayRange(range.start, range.end)),
    undefined,
    { signal },
  )
  if (!isRecord(d) || !isRecord(d.summary)) throw Error('每日统计响应格式不匹配')
  const rows = records(d.list).map((row) => {
    if (typeof row.date !== 'string') throw Error('统计日期缺失')
    const item = { date: calendarDay(row.date) } as { date: string } & Record<OrderMetric, number>
    for (const key of orderKeys) {
      const value = metric(row[key], true)
      if (value === null || value < 0) throw Error('每日统计值缺失或无效')
      item[key] = value
    }
    return {
      ...item,
      avg_order_amount: metric(row.avg_order_amount),
      avg_commission_amount: metric(row.avg_commission_amount),
    }
  })
  if (
    new Set(rows.map((r) => r.date)).size !== rows.length ||
    rows.some((r) => r.date < range.start || r.date > range.end)
  )
    throw Error('统计日期重复或超出请求范围')
  rows.sort((a, b) => a.date.localeCompare(b.date))
  const summary: RecordData = {}
  for (const k of orderKeys) summary[k] = metric(d.summary[k], true)
  for (const k of ['avg_paid_amount', 'avg_commission_amount', 'commission_rate'])
    summary[k] = metric(d.summary[k])
  return { rows, summary }
}
export function rankQuery(type: 'user' | 'node', start: string, end: string) {
  if (!['user', 'node'].includes(type)) throw Error('排行类型无效')
  dayRange(start, end)
  return queryString({
    type,
    // Rust stores daily buckets at Shanghai midnight and computes the previous
    // span as end - start. Bound both by 23:59:59 to include both first days.
    start_time: Date.parse(start + 'T00:00:00+08:00') / 1000 - 1,
    end_time: Date.parse(end + 'T23:59:59+08:00') / 1000,
  })
}
export async function trafficRanking(
  api: XboardApi,
  type: 'user' | 'node',
  start: string,
  end: string,
  signal?: AbortSignal,
) {
  const data = await api.admin('stat/getTrafficRank?' + rankQuery(type, start, end), undefined, {
    signal,
  })
  if (!isRecord(data)) throw Error('流量排行响应格式不匹配')
  return records(data.data).map((r) => {
    const id = positiveId(String(r.id)),
      value = metric(r.value, true),
      previousValue = metric(r.previousValue, true)
    if (value === null || previousValue === null || value < 0 || previousValue < 0)
      throw Error('排行流量无效')
    return {
      id,
      name: typeof r.name === 'string' ? r.name : `${type === 'user' ? '用户' : '节点'} ${id}`,
      value,
      previousValue,
      change: previousValue === 0 ? null : metric(r.change),
      timestamp: typeof r.timestamp === 'string' ? r.timestamp : null,
    }
  })
}
export async function userTraffic(
  api: XboardApi,
  id: string,
  page: number,
  size: number,
  signal?: AbortSignal,
) {
  positiveId(id)
  validatePage(page, size)
  const body = await api.admin(
    'stat/getStatUser?' + queryString({ user_id: id, current: page, pageSize: size }),
    undefined,
    { signal },
  )
  if (!isRecord(body) || !Number.isSafeInteger(body.total) || Number(body.total) < 0)
    throw Error('用户流量分页格式不匹配')
  const rows = records(body.data).map((r) => ({
    id: metric(r.id, true),
    userId: metric(r.user_id, true),
    upload: metric(r.u, true),
    download: metric(r.d, true),
    rate: metric(r.server_rate),
    recordType: typeof r.record_type === 'string' ? r.record_type : '—',
    recordAt: metric(r.record_at, true),
  }))
  return {
    rows,
    total: Number(body.total),
    lastPage: Math.max(1, Math.ceil(Number(body.total) / size)),
  }
}
export function validatePage(page: number, size: number) {
  if (!Number.isSafeInteger(page) || page < 1 || ![10, 20, 50, 100].includes(size))
    throw Error('分页参数无效')
}
