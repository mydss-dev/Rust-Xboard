import { ApiError, records, type XboardApi } from '@/api/client'
import { metric } from '@/domain/statistics'
export const recordMetrics = ['paid_total', 'commission_total', 'register_count'] as const
export type RecordMetric = (typeof recordMetrics)[number]
export function parseStatRecords(value: unknown, type: RecordMetric) {
  if (!recordMetrics.includes(type)) throw Error('统计记录类型无效')
  const seen = new Set<string>()
  return records(value)
    .map((row) => {
      const at = metric(row.record_at, true),
        amount = metric(row[type], type === 'register_count')
      if (
        at === null ||
        at < 1 ||
        at > 9999999999 ||
        amount === null ||
        amount < 0 ||
        !['d', 'm'].includes(String(row.record_type))
      )
        throw Error('统计记录时间、周期或数值格式不匹配')
      const key = `${at}:${row.record_type}`
      if (seen.has(key)) throw Error('统计记录时间和周期重复')
      seen.add(key)
      // The service divides only the requested monetary column by 100 already.
      return { at, period: row.record_type as 'd' | 'm', value: amount }
    })
    .sort((a, b) => a.at - b.at)
}
// Adapter only. The reference controller never sets service startAt/endAt;
// do not activate this request in the UI until the backend range contract is repaired.
export async function statRecords(api: XboardApi, type: RecordMetric, signal?: AbortSignal) {
  if (!recordMetrics.includes(type)) throw Error('统计记录类型无效')
  try {
    return parseStatRecords(
      await api.admin('stat/getStatRecord?type=' + type, undefined, { signal }),
      type,
    )
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError(
      '统计记录读取失败或返回格式不匹配',
      error instanceof ApiError ? error.status : 0,
    )
  }
}
