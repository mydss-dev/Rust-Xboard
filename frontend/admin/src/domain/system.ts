import { isRecord, type XboardApi } from '@/api/client'
import { monitorName as queueName } from '@/domain/monitor-name'

const number = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? v : null
const count = (v: unknown): number | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null
const boolean = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null)
function object(value: unknown) {
  if (!isRecord(value)) throw Error('运行状态响应格式不匹配')
  return value
}
export function periodLabel(minutes: number | null) {
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return '—'
  if (minutes > 0 && minutes % 1440 === 0) return minutes / 1440 + '天'
  if (minutes > 0 && minutes % 60 === 0) return minutes / 60 + '小时'
  return minutes + '分钟'
}
export async function systemStatus(api: XboardApi, signal?: AbortSignal) {
  const d = object(await api.admin('system/getSystemStatus', undefined, { signal }))
  const runtime =
    typeof d.schedule_last_runtime === 'string' && /^\d+$/.test(d.schedule_last_runtime)
      ? Number(d.schedule_last_runtime)
      : d.schedule_last_runtime
  return {
    schedule: boolean(d.schedule),
    horizon: boolean(d.horizon),
    lastRuntime: number(runtime),
  }
}
export async function queueStats(api: XboardApi, signal?: AbortSignal) {
  const d = object(await api.admin('system/getQueueStats', undefined, { signal })),
    periods = isRecord(d.periods) ? d.periods : {}
  return {
    failedJobs: count(d.failedJobs),
    jobsPerMinute: number(d.jobsPerMinute),
    pausedMasters: count(d.pausedMasters),
    processes: count(d.processes),
    recentJobs: count(d.recentJobs),
    status: boolean(d.status),
    failedPeriod: count(periods.failedJobs),
    recentPeriod: count(periods.recentJobs),
    maxRuntime: queueName(d.queueWithMaxRuntime),
    maxThroughput: queueName(d.queueWithMaxThroughput),
    waits: isRecord(d.wait)
      ? Object.entries(d.wait).map(([name, seconds]) => ({
          name: queueName(name),
          seconds: number(seconds),
        }))
      : [],
  }
}
export async function queueWorkload(api: XboardApi, signal?: AbortSignal) {
  const rows = await api.admin('system/getQueueWorkload', undefined, { signal })
  if (!Array.isArray(rows) || rows.some((v) => !isRecord(v))) throw Error('队列负载响应格式不匹配')
  return rows.map((v) => {
    const d = object(v)
    return {
      name: queueName(d.name),
      length: count(d.length),
      wait: number(d.wait),
      processes: count(d.processes),
    }
  })
}
