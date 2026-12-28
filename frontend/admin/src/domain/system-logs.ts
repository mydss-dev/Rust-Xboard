import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { isRecord, type RecordData, type XboardApi } from '@/api/client'
import { ReviewRequiredError } from '@/domain/mutation'
export type LogKind = 'job' | 'login' | 'mail'
export const logTitles = { job: '任务运行记录', login: '用户登录日志', mail: '邮件日志' }
const listPaths = { job: 'getJobRunLog', login: 'getUserLoginLog', mail: 'getMailLog' }
const cleanupPaths = {
  job: 'cleanupJobRunLogs',
  login: 'cleanupLoginLogs',
  mail: 'cleanupMailLogs',
  audit: 'cleanupAuditLogs',
}
export type CleanupKind = keyof typeof cleanupPaths
export type CleanupRange = '7d' | '30d' | '90d' | 'all'
export type LogFilters = {
  current: number
  size: number
  keyword: string
  success: string
  template: string
  start: string
  end: string
}
export const initialLogFilters: LogFilters = {
  current: 1,
  size: 20,
  keyword: '',
  success: 'all',
  template: '',
  start: '',
  end: '',
}
export const templateNames = ['verify', 'notify', 'remindExpire', 'remindTraffic', 'mailLogin']
function integer(n: unknown, min = 0): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= min
}
function day(value: string, end = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error('日期无效')
  const d = new Date(value + 'T00:00:00')
  const local = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
  if (!Number.isFinite(d.getTime()) || local !== value) throw Error('日期无效')
  if (end) d.setDate(d.getDate() + 1)
  return d.toISOString()
}
export function logQuery(kind: LogKind, filters: LogFilters) {
  if (!integer(filters.current, 1) || ![10, 20, 50, 100].includes(filters.size))
    throw Error('分页参数无效')
  if (!['all', 'success', 'failure'].includes(filters.success)) throw Error('结果筛选无效')
  const params = new URLSearchParams({
    current: String(filters.current),
    page_size: String(filters.size),
  })
  if (filters.keyword.trim()) params.set('keyword', filters.keyword.trim())
  if (filters.success !== 'all') params.set('success', String(filters.success === 'success'))
  if (kind === 'mail') {
    if (filters.template) params.set('template_name', filters.template)
    if (filters.start && filters.end && filters.start > filters.end)
      throw Error('开始日期不能晚于结束日期')
    if (filters.start) params.set('start', day(filters.start))
    if (filters.end) params.set('end', day(filters.end, true))
  }
  return params.toString()
}
export type LogRow = RecordData & { id: number; success: boolean }
function logRow(kind: LogKind, row: unknown): LogRow {
  if (!isRecord(row) || !integer(row.id, 1) || typeof row.success !== 'boolean')
    throw Error('日志响应格式不匹配')
  const strings =
    kind === 'job'
      ? ['queue', 'job_name']
      : kind === 'login'
        ? ['email', 'ip', 'device']
        : ['email', 'subject', 'template_name']
  const times =
    kind === 'job' ? ['started_at', 'finished_at', 'attempts', 'duration_ms'] : ['created_at']
  const optional = kind === 'login' ? ['user_agent', 'failure_reason'] : ['error']
  if (
    strings.some((k) => typeof row[k] !== 'string') ||
    times.some((k) => !integer(row[k])) ||
    optional.some((k) => row[k] !== null && typeof row[k] !== 'string') ||
    (kind === 'login' && row.user_id !== null && !integer(row.user_id, 1))
  )
    throw Error('日志响应格式不匹配')
  return row as LogRow
}
export async function logList(
  api: XboardApi,
  kind: LogKind,
  filters: LogFilters,
  signal?: AbortSignal,
) {
  const body = await api.admin(
    'system/' + listPaths[kind] + '?' + logQuery(kind, filters),
    undefined,
    { signal },
  )
  if (
    !isRecord(body) ||
    !Array.isArray(body.data) ||
    !integer(body.total) ||
    body.data.length > filters.size ||
    body.data.length > body.total
  )
    throw Error('日志分页响应格式不匹配')
  const data = body.data.map((row) => logRow(kind, row))
  if (new Set(data.map((row) => row.id)).size !== data.length) throw Error('日志记录重复')
  return { data, total: body.total, lastPage: Math.max(1, Math.ceil(body.total / filters.size)) }
}
export function cleanupPayload(
  kind: CleanupKind,
  range: CleanupRange,
  dryRun: boolean,
  before: string,
) {
  if (!['7d', '30d', '90d', 'all'].includes(range)) throw Error('清理范围无效')
  const payload: RecordData = { range, dry_run: dryRun }
  if (before) {
    if (kind !== 'mail') throw Error('该日志不支持自定义截止时间')
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(before)) throw Error('截止时间无效')
    const d = new Date(before)
    if (!Number.isFinite(d.getTime()) || d.getTime() > Date.now()) throw Error('截止时间不能在未来')
    payload.before = d.toISOString()
  }
  return payload
}
export async function cleanupLogs(
  api: XboardApi,
  kind: CleanupKind,
  range: CleanupRange,
  dryRun: boolean,
  before = '',
) {
  const result = await api.admin(
    'system/' + cleanupPaths[kind],
    cleanupPayload(kind, range, dryRun, before),
    { mutating: !dryRun },
  )
  if (
    !isRecord(result) ||
    !integer(result.matched) ||
    !integer(result.deleted) ||
    (dryRun && result.deleted !== 0)
  ) {
    const error = Error('日志清理响应格式错误，请重新核对')
    if (!dryRun) throw new ReviewRequiredError(error)
    throw error
  }
  return { matched: result.matched, deleted: result.deleted }
}

// Cleanup affects the entire log table, not just the selected page or filters.
// Cancel pre-cleanup reads, discard every cached page and re-read active observers.
export async function refreshLogPages(cache: QueryClient, key: QueryKey) {
  await cache.cancelQueries({ queryKey: key })
  await cache.resetQueries({ queryKey: key })
}
