import { ApiError, isRecord, type XboardApi } from '@/api/client'
import { monitorName } from '@/domain/monitor-name'

// The locked Horizon repository returns at most 50 references. The controller
// slices that window again, so fetch it once and paginate only returned rows.
export const FAILED_WINDOW = 50
function jobId(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value)
  if (
    typeof value === 'string' &&
    (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ||
      (/^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value))))
  )
    return value.toLowerCase()
  throw Error('失败任务ID格式不匹配，已停止显示')
}
function symbol(value: unknown, qualified = false) {
  if (!qualified) return monitorName(value, '[未提供或已隐藏]')
  if (typeof value !== 'string' || value.length > 200) return '[未提供或已隐藏]'
  const pattern = /^[A-Za-z_][A-Za-z0-9_]*(?:\\[A-Za-z_][A-Za-z0-9_]*)*$/
  return pattern.test(value) ? value : '[未提供或已隐藏]'
}
function timestamp(value: unknown): number | null {
  const number = typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : value
  return typeof number === 'number' &&
    Number.isFinite(number) &&
    number > 0 &&
    number <= 253402300799
    ? number
    : null
}
export function failedDiagnostic(value: unknown) {
  if (typeof value !== 'string' || !value.trim())
    return {
      exceptionClass: '未提供异常',
      category: '无可用异常信息',
      sqlState: null as string | null,
      hasException: false,
    }
  // PHP exception text can contain SQL, URL credentials, serialized commands,
  // message bodies and stack arguments. Never cache/render the original text.
  const head = value.slice(0, 8192),
    match = /^([A-Za-z_][A-Za-z0-9_]*(?:\\[A-Za-z_][A-Za-z0-9_]*)*):/.exec(head),
    exceptionClass =
      match && match[1].length <= 200 && /(?:Exception|Error)$/.test(match[1])
        ? match[1]
        : '[未知异常类型]',
    sqlState = /\bSQLSTATE\[([A-Z0-9]{5})\]/.exec(head)?.[1] ?? null
  const category =
    sqlState || /(?:QueryException|PDOException)$/.test(exceptionClass)
      ? '数据库异常'
      : /(?:TimeoutExceededException|TimeoutException)$/.test(exceptionClass)
        ? '执行或连接超时'
        : /MaxAttemptsExceededException$/.test(exceptionClass)
          ? '超过最大尝试次数'
          : /(?:TransportException|ConnectException|ConnectionException)$/.test(exceptionClass)
            ? '连接或传输异常'
            : /(?:ModelNotFoundException|NotFoundHttpException)$/.test(exceptionClass)
              ? '关联记录或资源不存在'
              : '任务执行异常'
  return { exceptionClass, category, sqlState, hasException: true }
}
export function failedJobSummary(value: unknown) {
  if (!isRecord(value)) throw Error('失败任务记录格式不匹配')
  return {
    id: jobId(value.id),
    name: symbol(value.name, true),
    queue: symbol(value.queue),
    connection: symbol(value.connection),
    status: ['failed', 'pending', 'reserved', 'completed', 'released'].includes(
      String(value.status),
    )
      ? String(value.status)
      : 'unknown',
    failedAt: timestamp(value.failed_at),
    ...failedDiagnostic(value.exception),
  }
}
export type FailedJob = ReturnType<typeof failedJobSummary>
export function parseFailedJobs(value: unknown) {
  if (
    !isRecord(value) ||
    !Array.isArray(value.data) ||
    value.data.length > FAILED_WINDOW ||
    !Number.isSafeInteger(value.total) ||
    Number(value.total) < 0 ||
    value.current !== 1 ||
    value.page_size !== FAILED_WINDOW
  )
    throw Error('失败任务窗口响应格式不匹配')
  const rows = value.data.map(failedJobSummary)
  if (new Set(rows.map((r) => r.id)).size !== rows.length)
    throw Error('失败任务ID重复，无法可靠分页')
  const total = Number(value.total)
  return {
    rows,
    total,
    returned: rows.length,
    coverage:
      rows.length === total
        ? ('complete' as const)
        : rows.length < total
          ? ('partial' as const)
          : ('inconsistent' as const),
  }
}
export async function failedJobs(api: XboardApi, signal?: AbortSignal) {
  let body: unknown
  try {
    body = await api.admin('system/getHorizonFailedJobs?current=1&page_size=50', undefined, {
      signal,
    })
  } catch (e) {
    if (signal?.aborted) throw e
    // Do not let backend exception messages / field errors bypass the log boundary.
    const status = e instanceof ApiError ? e.status : 0
    throw new ApiError(
      status
        ? `失败任务读取失败（HTTP ${status}），请重新查询`
        : '无法读取失败任务，请检查连接后重新查询',
      status,
    )
  }
  return parseFailedJobs(body)
}
export function failedPage(rows: FailedJob[], page: number, size: number) {
  if (!Number.isSafeInteger(page) || page < 1 || ![10, 20, 50, 100].includes(size))
    throw Error('失败任务分页参数无效')
  const lastPage = Math.max(1, Math.ceil(rows.length / size)),
    current = Math.min(page, lastPage)
  return { rows: rows.slice((current - 1) * size, current * size), page: current, lastPage }
}
