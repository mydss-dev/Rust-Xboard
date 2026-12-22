import { ApiError, isRecord, records, type XboardApi } from '@/api/client'
import {
  metric,
  dayRange,
  calendarDay,
  positiveId,
  queryString,
  validatePage,
} from '@/domain/statistics'
import { date } from '@/domain/format'
export const resetTypes: [string, string][] = [
  ['monthly', '按月'],
  ['first_day_month', '每月1日'],
  ['yearly', '按年'],
  ['first_day_year', '每年1月1日'],
  ['manual', '手动'],
  ['purchase', '购买'],
]
export const resetSources: [string, string][] = [
  ['auto', '自动'],
  ['manual', '手动'],
  ['api', 'API'],
  ['cron', '定时任务'],
  ['user_access', '用户访问'],
  ['order', '订单'],
  ['gift_card', '礼品卡'],
]
export function resetSourceLabel(source: string) {
  return resetSources.find(([key]) => key === source)?.[1] ?? source
}
export interface ResetFilters {
  page: number
  size: number
  userId: string
  email: string
  type: string
  source: string
  start: string
  end: string
}
export function resetQuery(f: ResetFilters) {
  validatePage(f.page, f.size)
  if (f.userId) positiveId(f.userId)
  if (f.type && !resetTypes.some(([k]) => k === f.type)) throw Error('重置类型无效')
  if (f.source && !resetSources.some(([k]) => k === f.source)) throw Error('来源筛选不受后端支持')
  if (f.start) calendarDay(f.start)
  if (f.end) calendarDay(f.end)
  if (f.start && f.end) dayRange(f.start, f.end)
  return queryString({
    page: f.page,
    per_page: f.size,
    user_id: f.userId || undefined,
    user_email: f.email.trim() || undefined,
    reset_type: f.type || undefined,
    trigger_source: f.source || undefined,
    start_date: f.start || undefined,
    end_date: f.end || undefined,
  })
}
const groupTraffic = (v: unknown) => {
  const d = isRecord(v) ? v : {}
  return {
    upload: metric(d.upload, true),
    download: metric(d.download, true),
    total: metric(d.total, true),
  }
}
function logSummary(r: Record<string, unknown>) {
  return {
    id: metric(r.id, true),
    userId: metric(r.user_id, true),
    user:
      r.user_email === 'N/A'
        ? '用户已删除 / 无邮箱'
        : typeof r.user_email === 'string'
          ? r.user_email
          : '—',
    type: typeof r.reset_type === 'string' ? r.reset_type : '—',
    source: typeof r.trigger_source === 'string' ? r.trigger_source : '—',
    time: typeof r.reset_time === 'string' ? r.reset_time : null,
    createdAt: typeof r.created_at === 'string' ? r.created_at : null,
    old: groupTraffic(r.old_traffic),
    next: groupTraffic(r.new_traffic),
  }
}
export async function resetLogs(api: XboardApi, f: ResetFilters, signal?: AbortSignal) {
  const body = await api.admin('traffic-reset/logs?' + resetQuery(f), undefined, {
    signal,
  })
  return parseResetLogs(body)
}
function parseResetLogs(body: unknown) {
  if (!isRecord(body) || !isRecord(body.pagination)) throw Error('重置日志分页格式不匹配')
  const p = body.pagination
  for (const key of ['current_page', 'last_page', 'per_page', 'total'])
    if (!Number.isSafeInteger(p[key]) || Number(p[key]) < (key === 'total' ? 0 : 1))
      throw Error('日志分页字段无效')
  return {
    rows: records(body.data).map(logSummary),
    page: Number(p.current_page),
    lastPage: Number(p.last_page),
    size: Number(p.per_page),
    total: Number(p.total),
  }
}
export async function exportResetLogs(api: XboardApi, filters: ResetFilters) {
  const query = new URLSearchParams(resetQuery({ ...filters, page: 1 }))
  query.set('per_page', '10000')
  const result = parseResetLogs(
    await api.admin('traffic-reset/logs?' + query.toString()),
  )
  if (result.total > 10000) throw Error('日志超过 10000 条，请缩小筛选范围后导出')
  if (!result.total) throw Error('没有可导出的日志')
  if (
    result.rows.length !== result.total ||
    new Set(result.rows.map((r) => r.id)).size !== result.rows.length
  )
    throw Error('日志返回不完整或存在重复，请重新查询后导出')
  const cell = (value: unknown) => {
    let text = String(value ?? '')
    if (/^[\s\uFEFF]*[=+\-@]|^[\t\r]/.test(text)) text = "'" + text
    return '"' + text.replaceAll('"', '""') + '"'
  }
  const rows = [
    [
      '记录 ID',
      '用户 ID',
      '用户邮箱',
      '重置类型',
      '触发来源',
      '重置时间',
      '上传流量（字节）',
      '下载流量（字节）',
      '重置前流量（字节）',
      '重置后流量（字节）',
      '记录时间',
    ],
    ...result.rows.map((r) => [
      r.id,
      r.userId,
      r.user,
      resetTypes.find(([key]) => key === r.type)?.[1] ?? r.type,
      resetSourceLabel(r.source),
      date(r.time),
      r.old.upload,
      r.old.download,
      r.old.total,
      r.next.total,
      date(r.createdAt),
    ]),
  ]
  return {
    count: result.total,
    blob: new Blob(['\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    }),
  }
}
export async function resetStatistics(api: XboardApi, days: number, signal?: AbortSignal) {
  if (!Number.isInteger(days) || days < 1 || days > 365) throw Error('统计天数须为1–365')
  const d = await api.admin('traffic-reset/stats?days=' + days, undefined, { signal })
  if (!isRecord(d)) throw Error('重置统计格式不匹配')
  return {
    total: metric(d.total_resets, true),
    auto: metric(d.auto_resets, true),
    manual: metric(d.manual_resets, true),
    cron: metric(d.cron_resets, true),
  }
}
export async function resetHistory(
  api: XboardApi,
  id: string,
  limit: number,
  signal?: AbortSignal,
) {
  positiveId(id)
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw Error('历史条数须为1–50')
  let d: unknown
  try {
    d = await api.admin(`traffic-reset/user/${id}/history?limit=${limit}`, undefined, { signal })
  } catch (error) {
    if (error instanceof ApiError && error.status === 404)
      throw Error('用户不存在或已删除，无法查询其当前重置历史；原有事件仍可在重置日志中查看。')
    throw error
  }
  const result = parseResetHistory(d)
  if (result.user.id !== Number(id)) throw Error('返回的用户历史与查询用户不一致，请重新查询')
  return result
}
export function parseResetHistory(d: unknown) {
  if (!isRecord(d) || !isRecord(d.user)) throw Error('用户历史格式不匹配')
  return {
    user: {
      id: metric(d.user.id, true),
      email: typeof d.user.email === 'string' ? d.user.email : '—',
      count: metric(d.user.reset_count, true),
      last:
        typeof d.user.last_reset_at === 'string' || typeof d.user.last_reset_at === 'number'
          ? d.user.last_reset_at
          : null,
      next:
        typeof d.user.next_reset_at === 'string' || typeof d.user.next_reset_at === 'number'
          ? d.user.next_reset_at
          : null,
    },
    rows: records(d.history).map(logSummary),
  }
}
